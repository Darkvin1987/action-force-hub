
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

type StaffRecord = {
  id: string;
  full_name: string;
  member_code: string;
  role: string;
  organization_type: string;
  manager_id: string | null;
  status: string;
};

const allowedDemotions: Record<string, string[]> = {
  GAM: ["AM", "SC"],
  AM: ["SC"],
};

async function verifyDirector() {
  const supabase = await createClient();

  const { data: claimsData, error: claimsError } =
    await supabase.auth.getClaims();

  const userId = claimsData?.claims?.sub;

  if (claimsError || !userId) {
    return {
      authorised: false,
      status: 401,
      error: "Authentication required.",
    } as const;
  }

  const { data: director, error } = await supabase
    .from("staff_profiles")
    .select("id, role, status")
    .eq("user_id", userId)
    .eq("status", "ACTIVE")
    .maybeSingle();

  if (error || director?.role !== "DIRECTOR") {
    return {
      authorised: false,
      status: 403,
      error: "Director access required.",
    } as const;
  }

  return { authorised: true } as const;
}

function getSubordinates(
  staffId: string,
  staffList: StaffRecord[]
): StaffRecord[] {
  const found = new Map<string, StaffRecord>();
  const visited = new Set<string>([staffId]);
  let currentIds = [staffId];

  // Traverse all reporting levels beneath the selected staff member.
  while (currentIds.length > 0) {
    const nextIds: string[] = [];

    for (const managerId of currentIds) {
      const directReports = staffList.filter(
        (person) =>
          person.manager_id === managerId &&
          person.status === "ACTIVE" &&
          !visited.has(person.id)
      );

      for (const person of directReports) {
        visited.add(person.id);
        found.set(person.id, person);
        nextIds.push(person.id);
      }
    }

    currentIds = nextIds;
  }

  return Array.from(found.values());
}

export async function PATCH(request: Request) {
  try {
    const access = await verifyDirector();

    if (!access.authorised) {
      return NextResponse.json(
        { error: access.error },
        { status: access.status }
      );
    }

    const rawBody: unknown = await request.json();

    const body: Record<string, unknown> =
      typeof rawBody === "object" &&
      rawBody !== null &&
      !Array.isArray(rawBody)
        ? (rawBody as Record<string, unknown>)
        : {};

    const staffId =
      typeof body.staff_id === "string" ? body.staff_id : "";

    const newRole =
      typeof body.new_role === "string" ? body.new_role : "";

    if (!staffId || !newRole) {
      return NextResponse.json(
        { error: "Please select a staff member and new position." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    // Retrieve the selected active staff member.
    const { data: selectedStaff, error: selectedError } = await admin
      .from("staff_profiles")
      .select(
        "id, full_name, member_code, role, organization_type, manager_id, status"
      )
      .eq("id", staffId)
      .eq("status", "ACTIVE")
      .maybeSingle();

    if (selectedError || !selectedStaff) {
      return NextResponse.json(
        { error: "The selected staff member was not found or is inactive." },
        { status: 404 }
      );
    }

    // Only Action Force GAM and AM can be demoted.
    if (
      selectedStaff.organization_type !== "ACTION_FORCE" ||
      !["GAM", "AM"].includes(selectedStaff.role)
    ) {
      return NextResponse.json(
        {
          error:
            "Only active Action Force GAMs and AMs are eligible for demotion.",
        },
        { status: 400 }
      );
    }

    // Validate the permitted destination role.
    const permittedRoles = allowedDemotions[selectedStaff.role] ?? [];

    if (!permittedRoles.includes(newRole)) {
      return NextResponse.json(
        {
          error: `Invalid demotion. ${selectedStaff.role} cannot be demoted to ${newRole}.`,
        },
        { status: 400 }
      );
    }

    // Load active staff records for the subordinate check.
    const { data: staffList, error: staffListError } = await admin
      .from("staff_profiles")
      .select(
        "id, full_name, member_code, role, organization_type, manager_id, status"
      )
      .eq("status", "ACTIVE");

    if (staffListError) {
      console.error(
        "Unable to check staff reporting structure:",
        staffListError.message
      );

      return NextResponse.json(
        { error: "Unable to verify the staff reporting structure." },
        { status: 500 }
      );
    }

    const allSubordinates = getSubordinates(
      selectedStaff.id,
      (staffList ?? []) as StaffRecord[]
    );

    // GAM: block if any active AM or SC exists below the GAM.
    // AM: block if any active SC exists below the AM.
    const blockingRoles =
      selectedStaff.role === "GAM" ? ["AM", "SC"] : ["SC"];

    const blockingSubordinates = allSubordinates.filter(
      (person) =>
        blockingRoles.includes(person.role) &&
        person.organization_type === "ACTION_FORCE"
    );

    if (blockingSubordinates.length > 0) {
      const subordinateNames = blockingSubordinates
        .map(
          (person) =>
            `${person.full_name} (${person.member_code}, ${person.role})`
        )
        .join(", ");

      const message =
        selectedStaff.role === "GAM"
          ? `This GAM still has ${blockingSubordinates.length} active AM/SC staff member(s) under their reporting structure: ${subordinateNames}. Please transfer all AMs and SCs to another eligible manager before proceeding.`
          : `This AM still has ${blockingSubordinates.length} active SC staff member(s) under their reporting structure: ${subordinateNames}. Please transfer all SCs to another eligible manager before proceeding.`;

      return NextResponse.json(
        {
          blocked: true,
          message,
          subordinates: blockingSubordinates.map((person) => ({
            id: person.id,
            full_name: person.full_name,
            member_code: person.member_code,
            role: person.role,
          })),
        },
        { status: 409 }
      );
    }

    // Change only the role. Preserve manager_id, user_id and other records.
    const { data: updated, error: updateError } = await admin
      .from("staff_profiles")
      .update({ role: newRole })
      .eq("id", staffId)
      .eq("role", selectedStaff.role)
      .eq("status", "ACTIVE")
      .select(
        "id, member_code, full_name, role, organization_type, manager_id, status"
      )
      .maybeSingle();

    if (updateError) {
      console.error("Staff demotion failed:", updateError.message);

      return NextResponse.json(
        { error: "Unable to complete the staff demotion." },
        { status: 500 }
      );
    }

    if (!updated) {
      return NextResponse.json(
        {
          error:
            "The staff member's details have changed. Refresh the page and try again.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `${selectedStaff.full_name} has been demoted from ${selectedStaff.role} to ${newRole} successfully.`,
      staff: updated,
    });
  } catch (error) {
    console.error("Staff demotion request failed:", error);

    return NextResponse.json(
      { error: "Unable to process the staff demotion request." },
      { status: 500 }
    );
  }
}
