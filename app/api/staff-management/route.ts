
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const allowedRoles = ["GAM", "AM", "SC", "ID"] as const;

const allowedOrganizations = [
  "ACTION_FORCE",
  "INDEPENDENT_DISTRIBUTOR",
] as const;

function isAllowedRole(
  value: unknown
): value is (typeof allowedRoles)[number] {
  return (
    typeof value === "string" &&
    (allowedRoles as readonly string[]).includes(value)
  );
}

function isAllowedOrganization(
  value: unknown
): value is (typeof allowedOrganizations)[number] {
  return (
    typeof value === "string" &&
    (allowedOrganizations as readonly string[]).includes(value)
  );
}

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

export async function GET() {
  const access = await verifyDirector();

  if (!access.authorised) {
    return NextResponse.json(
      { error: access.error },
      { status: access.status }
    );
  }

  const admin = createAdminClient();

  const { data: staff, error } = await admin
    .from("staff_profiles")
    .select(
      "id, member_code, full_name, role, organization_type, manager_id, status, user_id"
    )
    .order("full_name", { ascending: true });

  if (error) {
    console.error("Unable to load staff profiles:", error.message);

    return NextResponse.json(
      { error: "Unable to load staff profiles." },
      { status: 500 }
    );
  }

  return NextResponse.json({ staff: staff ?? [] });
}

export async function POST(request: Request) {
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
        ? rawBody as Record<string, unknown>
        : {};

    const memberCode =
      typeof body.member_code === "string"
        ? body.member_code.trim().toUpperCase()
        : "";

    const fullName =
      typeof body.full_name === "string"
        ? body.full_name.trim()
        : "";

    const phoneNumber =
      typeof body.phone_number === "string"
        ? body.phone_number.trim()
        : "";

    const role = body.role;
    const organizationType = body.organization_type;

    const managerId =
      typeof body.manager_id === "string"
        ? body.manager_id
        : null;

    if (
      !/^[A-Z0-9_-]{3,40}$/.test(memberCode) ||
      fullName.length < 2 ||
      fullName.length > 100 ||
      !/^\+[1-9]\d{7,14}$/.test(phoneNumber) ||
      !isAllowedRole(role) ||
      !isAllowedOrganization(organizationType)
    ) {
      return NextResponse.json(
        {
          error:
            "Invalid staff details. Check the Member Code, name, phone number and role.",
        },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    if (!managerId) {
      return NextResponse.json(
        { error: "A reporting manager is required." },
        { status: 400 }
      );
    }

    const { data: manager, error: managerError } = await admin
      .from("staff_profiles")
      .select("id, role, organization_type, status")
      .eq("id", managerId)
      .eq("status", "ACTIVE")
      .maybeSingle();

    if (managerError || !manager) {
      return NextResponse.json(
        { error: "Invalid reporting manager." },
        { status: 400 }
      );
    }

    const validReportingLine =
      (
        role === "GAM" &&
        manager.role === "DIRECTOR" &&
        organizationType === "ACTION_FORCE"
      ) ||
      (
        role === "ID" &&
        ["DIRECTOR", "GAM"].includes(manager.role) &&
        (
          manager.role === "DIRECTOR" ||
          (
            manager.role === "GAM" &&
            manager.organization_type === "ACTION_FORCE"
          )
        ) &&
        organizationType === "INDEPENDENT_DISTRIBUTOR"
      ) ||
      (
        role === "AM" &&
        manager.role === "GAM" &&
        manager.organization_type === "ACTION_FORCE" &&
        organizationType === "ACTION_FORCE"
      ) ||
      (
        role === "SC" &&
        ["AM", "GAM"].includes(manager.role) &&
        manager.organization_type === "ACTION_FORCE" &&
        organizationType === "ACTION_FORCE"
      );

    if (!validReportingLine) {
      return NextResponse.json(
        { error: "Invalid reporting hierarchy." },
        { status: 400 }
      );
    }

    const { data: created, error: insertError } = await admin
      .from("staff_profiles")
      .insert({
        member_code: memberCode,
        full_name: fullName,
        phone_number: phoneNumber,
        role,
        organization_type: organizationType,
        manager_id: managerId,
        status: "ACTIVE",
        user_id: null,
      })
      .select(
        "id, member_code, full_name, role, organization_type, manager_id, status"
      )
      .single();

    if (insertError) {
      console.error(
        "Staff profile creation failed:",
        insertError.code,
        insertError.message
      );

      return NextResponse.json(
        {
          error:
            insertError.code === "23505"
              ? "This Member Code already exists."
              : "Unable to create staff profile.",
        },
        {
          status: insertError.code === "23505" ? 409 : 400,
        }
      );
    }

    return NextResponse.json(
      { staff: created },
      { status: 201 }
    );
  } catch (error) {
    console.error("Staff creation failed:", error);

    return NextResponse.json(
      { error: "Unable to process staff request." },
      { status: 500 }
    );
  }
}

// Transfer an SC to another AM, or an AM group to another GAM.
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
        ? rawBody as Record<string, unknown>
        : {};

    const action = body.action;
    const staffId =
      typeof body.staff_id === "string" ? body.staff_id : "";
    const newManagerId =
      typeof body.new_manager_id === "string"
        ? body.new_manager_id
        : "";

    if (!staffId || !newManagerId) {
      return NextResponse.json(
        { error: "Please select the staff member and new reporting manager." },
        { status: 400 }
      );
    }

    if (
      action !== "TRANSFER_SC" &&
      action !== "TRANSFER_AM_GROUP"
    ) {
      return NextResponse.json(
        { error: "Invalid transfer type." },
        { status: 400 }
      );
    }

    if (staffId === newManagerId) {
      return NextResponse.json(
        { error: "A staff member cannot report to themselves." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    const { data: source, error: sourceError } = await admin
      .from("staff_profiles")
      .select("id, full_name, role, organization_type, manager_id, status")
      .eq("id", staffId)
      .eq("status", "ACTIVE")
      .maybeSingle();

    if (sourceError || !source) {
      return NextResponse.json(
        { error: "The selected staff member was not found or is inactive." },
        { status: 404 }
      );
    }

    const { data: newManager, error: managerError } = await admin
      .from("staff_profiles")
      .select("id, full_name, role, organization_type, status")
      .eq("id", newManagerId)
      .eq("status", "ACTIVE")
      .maybeSingle();

    if (managerError || !newManager) {
      return NextResponse.json(
        { error: "The selected new reporting manager is invalid or inactive." },
        { status: 400 }
      );
    }

    if (action === "TRANSFER_SC") {
      if (
        source.role !== "SC" ||
        source.organization_type !== "ACTION_FORCE"
      ) {
        return NextResponse.json(
          { error: "Only Action Force SC profiles can be transferred using this option." },
          { status: 400 }
        );
      }

      if (newManager.role !== "AM" ||
          newManager.organization_type !== "ACTION_FORCE") {
        return NextResponse.json(
          { error: "The new reporting manager must be an active Action Force AM." },
          { status: 400 }
        );
      }

      if (!source.manager_id) {
        return NextResponse.json(
          { error: "The selected SC does not have a current reporting manager." },
          { status: 400 }
        );
      }

      const { data: currentManager, error: currentManagerError } =
        await admin
          .from("staff_profiles")
          .select("id, role, organization_type")
          .eq("id", source.manager_id)
          .eq("status", "ACTIVE")
          .maybeSingle();

      if (
        currentManagerError ||
        !currentManager ||
        currentManager.role !== "AM" ||
        currentManager.organization_type !== "ACTION_FORCE"
      ) {
        return NextResponse.json(
          { error: "The selected SC is not currently reporting to an active AM." },
          { status: 400 }
        );
      }

      if (source.manager_id === newManagerId) {
        return NextResponse.json(
          { error: "The selected SC is already reporting to this AM." },
          { status: 400 }
        );
      }
    }

    if (action === "TRANSFER_AM_GROUP") {
      if (
        source.role !== "AM" ||
        source.organization_type !== "ACTION_FORCE"
      ) {
        return NextResponse.json(
          { error: "Only an Action Force AM can be transferred using this option." },
          { status: 400 }
        );
      }

      if (
        newManager.role !== "GAM" ||
        newManager.organization_type !== "ACTION_FORCE"
      ) {
        return NextResponse.json(
          { error: "The new reporting manager must be an active Action Force GAM." },
          { status: 400 }
        );
      }

      if (!source.manager_id) {
        return NextResponse.json(
          { error: "The selected AM does not have a current GAM." },
          { status: 400 }
        );
      }

      const { data: currentManager, error: currentManagerError } =
        await admin
          .from("staff_profiles")
          .select("id, role, organization_type")
          .eq("id", source.manager_id)
          .eq("status", "ACTIVE")
          .maybeSingle();

      if (
        currentManagerError ||
        !currentManager ||
        currentManager.role !== "GAM" ||
        currentManager.organization_type !== "ACTION_FORCE"
      ) {
        return NextResponse.json(
          { error: "The selected AM is not currently reporting to an active GAM." },
          { status: 400 }
        );
      }

      if (source.manager_id === newManagerId) {
        return NextResponse.json(
          { error: "The selected AM is already reporting to this GAM." },
          { status: 400 }
        );
      }
    }

    // Only the selected person's manager_id is changed.
    // For AM group transfers, the SCs remain under their existing AM.
    const { data: updated, error: updateError } = await admin
      .from("staff_profiles")
      .update({ manager_id: newManagerId })
      .eq("id", staffId)
      .eq("manager_id", source.manager_id)
      .eq("status", "ACTIVE")
      .select(
        "id, member_code, full_name, role, organization_type, manager_id, status"
      )
      .maybeSingle();

    if (updateError) {
      console.error("Staff transfer failed:", updateError.message);

      return NextResponse.json(
        { error: "Unable to complete the staff transfer." },
        { status: 500 }
      );
    }

    if (!updated) {
      return NextResponse.json(
        {
          error:
            "The reporting relationship has changed. Refresh the staff list and try again.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      message:
        action === "TRANSFER_SC"
          ? `${source.full_name} has been transferred successfully.`
          : `${source.full_name} and the existing team structure have been transferred successfully.`,
      staff: updated,
    });
  } catch (error) {
    console.error("Staff transfer failed:", error);

    return NextResponse.json(
      { error: "Unable to process staff transfer." },
      { status: 500 }
    );
  }
}
