
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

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

    const action = body.action;
    const staffId =
      typeof body.staff_id === "string" ? body.staff_id : "";
    const newManagerId =
      typeof body.new_manager_id === "string"
        ? body.new_manager_id
        : "";

    if (!staffId || !newManagerId) {
      return NextResponse.json(
        {
          error:
            "Please select the staff member and new reporting manager.",
        },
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
      .select(
        "id, member_code, full_name, role, organization_type, manager_id, status"
      )
      .eq("id", staffId)
      .eq("status", "ACTIVE")
      .maybeSingle();

    if (sourceError || !source) {
      return NextResponse.json(
        {
          error:
            "The selected staff member was not found or is inactive.",
        },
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
        {
          error:
            "The selected new reporting manager is invalid or inactive.",
        },
        { status: 400 }
      );
    }

    if (action === "TRANSFER_SC") {
      if (
        source.role !== "SC" ||
        source.organization_type !== "ACTION_FORCE"
      ) {
        return NextResponse.json(
          {
            error:
              "Only Action Force SC profiles can be transferred using this option.",
          },
          { status: 400 }
        );
      }

      if (
        newManager.role !== "AM" ||
        newManager.organization_type !== "ACTION_FORCE"
      ) {
        return NextResponse.json(
          {
            error:
              "The new reporting manager must be an active Action Force AM.",
          },
          { status: 400 }
        );
      }

      if (!source.manager_id) {
        return NextResponse.json(
          {
            error:
              "The selected SC does not have a current reporting manager.",
          },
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
          {
            error:
              "The selected SC is not currently reporting to an active AM.",
          },
          { status: 400 }
        );
      }

      if (source.manager_id === newManagerId) {
        return NextResponse.json(
          {
            error:
              "The selected SC is already reporting to this AM.",
          },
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
          {
            error:
              "Only an Action Force AM can be transferred using this option.",
          },
          { status: 400 }
        );
      }

      if (
        newManager.role !== "GAM" ||
        newManager.organization_type !== "ACTION_FORCE"
      ) {
        return NextResponse.json(
          {
            error:
              "The new reporting manager must be an active Action Force GAM.",
          },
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
          {
            error:
              "The selected AM is not currently reporting to an active GAM.",
          },
          { status: 400 }
        );
      }

      if (source.manager_id === newManagerId) {
        return NextResponse.json(
          {
            error:
              "The selected AM is already reporting to this GAM.",
          },
          { status: 400 }
        );
      }
    }

    // Only the selected person's manager_id is changed.
    // SCs remain attached to their existing AM during an AM group transfer.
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
