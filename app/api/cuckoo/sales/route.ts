import { NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import { getStaffProfile } from "@/lib/staff/get-staff-profile";

import { getPersonalSales } from "@/lib/cuckoo/personal-sales";
import { getTeamSales } from "@/lib/cuckoo/team-sales";
import { getSalesStatusCounts } from "@/lib/cuckoo/sales-status";
import { getAuthorisedTeamMembers } from "@/lib/cuckoo/sync-team-sales";

type TargetType = "PERSONAL" | "TEAM";

function getCurrentMalaysiaPeriod() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());

  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
  };
}

async function getMonthlyTarget(
  admin: ReturnType<typeof createAdminClient>,
  targetMonth: string,
  targetType: TargetType,
  memberCode: string
): Promise<number> {
  const { data: personalTarget, error: personalError } = await admin
    .from("monthly_sales_targets")
    .select("target_units")
    .eq("target_month", targetMonth)
    .eq("target_type", targetType)
    .eq("owner_member_code", memberCode)
    .maybeSingle();

  if (personalError) {
    throw new Error(
      `Unable to retrieve ${targetType.toLowerCase()} target: ${personalError.message}`
    );
  }

  if (personalTarget) return personalTarget.target_units;

  const { data: globalTarget, error: globalError } = await admin
    .from("monthly_sales_targets")
    .select("target_units")
    .eq("target_month", targetMonth)
    .eq("target_type", targetType)
    .is("owner_member_code", null)
    .maybeSingle();

  if (globalError) {
    throw new Error(
      `Unable to retrieve global ${targetType.toLowerCase()} target: ${globalError.message}`
    );
  }

  return globalTarget?.target_units ?? 0;
}

/**
 * Sum PSI commission units for personal sales and authorised team sales
 * whose NET dates fall within the selected Malaysia calendar month.
 */
async function getTeamCommissionUnitsNet(
  admin: ReturnType<typeof createAdminClient>,
  memberCodes: string[],
  year: number,
  month: number
): Promise<number> {
  if (memberCodes.length === 0) return 0;

  const from = `${year}-${String(month).padStart(2, "0")}-01`;
  const nextMonth = new Date(Date.UTC(year, month, 1));
  const toExclusive = [
    nextMonth.getUTCFullYear(),
    String(nextMonth.getUTCMonth() + 1).padStart(2, "0"),
    "01",
  ].join("-");

  const pageSize = 1000;
  let offset = 0;
  let totalCommissionUnits = 0;

  while (true) {
    const { data, error } = await admin
      .from("cuckoo_sales_orders")
      .select("psi_unit_count")
      .in("member_code", memberCodes)
      .gte("net_date", from)
      .lt("net_date", toExclusive)
      .range(offset, offset + pageSize - 1);

    if (error) {
      throw new Error(`Unable to retrieve commission units: ${error.message}`);
    }

    const orders = data ?? [];
    for (const order of orders) {
      totalCommissionUnits += Number(order.psi_unit_count ?? 0);
    }

    if (orders.length < pageSize) break;
    offset += pageSize;
  }

  return totalCommissionUnits;
}

export async function GET(request: Request) {
  try {
    // 1. Authenticate the logged-in staff member.
    const staff = await getStaffProfile();

    if (!staff) {
      return NextResponse.json(
        { success: false, error: "Unauthorised access." },
        { status: 401 }
      );
    }

    // 2. Read the selected period, defaulting to the current Malaysia month.
    const { searchParams } = new URL(request.url);
    const monthParam = searchParams.get("month");
    const yearParam = searchParams.get("year");
    const currentPeriod = getCurrentMalaysiaPeriod();

    const month = monthParam ? Number(monthParam) : currentPeriod.month;
    const year = yearParam ? Number(yearParam) : currentPeriod.year;

    if (
      !Number.isInteger(month) || month < 1 || month > 12 ||
      !Number.isInteger(year) || year < 2000 || year > 2100
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid month or year." },
        { status: 400 }
      );
    }

    const targetMonth = `${year}-${String(month).padStart(2, "0")}-01`;
    const admin = createAdminClient();

    // 3. Retrieve the logged-in staff member's authorised reporting team.
    const teamInfo = await getAuthorisedTeamMembers(
      admin,
      {
        id: staff.id,
        member_code: staff.member_code,
        role: staff.role,
        manager_id: staff.manager_id,
        created_at: null,
      },
      { month, year }
    );

    const commissionMemberCodes = [
      ...new Set([staff.member_code, ...teamInfo.teamMemberCodes]),
    ];

    // 4. Retrieve sales, targets, sales status, and commission units.
    const [
      personalSales,
      teamSales,
      personalTarget,
      teamTarget,
      salesStatus,
      teamCommissionUnitsNet,
    ] = await Promise.all([
      getPersonalSales(admin, staff.member_code, year, month),
      getTeamSales(admin, teamInfo.teamMemberCodes, year, month),
      getMonthlyTarget(admin, targetMonth, "PERSONAL", staff.member_code),
      getMonthlyTarget(admin, targetMonth, "TEAM", staff.member_code),
      getSalesStatusCounts(admin, commissionMemberCodes, year, month),
      getTeamCommissionUnitsNet(admin, commissionMemberCodes, year, month),
    ]);

    // 5. Retrieve latest per-agent statuses for the logged-in staff member's team.
    let syncResults: Array<{ memberCode: string; status: string }> = [];

    if (teamInfo.teamMemberCodes.length > 0) {
      const { data: syncStatuses, error: syncError } = await admin
        .from("cuckoo_sales_sync_status")
        .select("member_code, sync_status")
        .in("member_code", teamInfo.teamMemberCodes);

      if (syncError) {
        throw new Error(
          `Unable to retrieve team sync status: ${syncError.message}`
        );
      }

      syncResults = (syncStatuses ?? []).map((item) => ({
        memberCode: item.member_code,
        status: item.sync_status,
      }));
    }

    // 6. Global last fully successful sync cycle, shared by all dashboard users.
    const { data: lastSuccessfulCycle, error: cycleError } = await admin
      .from("cuckoo_sales_sync_cycles")
      .select("completed_at, expected_count, success_count")
      .eq("cycle_status", "SUCCESS")
      .not("completed_at", "is", null)
      .order("completed_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (cycleError) {
      throw new Error(
        `Unable to retrieve last completed sync cycle: ${cycleError.message}`
      );
    }

    // 7. Return the response expected by the dashboard pages.
    return NextResponse.json(
      {
        success: true,
        selectedPeriod: { month, year, targetMonth },
        personalSales,
        teamSales,
        teamCommissionUnitsNet,
        monthlyTargets: {
          personal: personalTarget,
          team: teamTarget,
          targetMonth,
        },
        teamSync: {
          teamMemberCount: teamInfo.teamMemberCount,
          newRecruitsThisMonth: teamInfo.newRecruitsThisMonth,
          results: syncResults,
        },
        salesStatus,
        lastSyncCompletedAt: lastSuccessfulCycle?.completed_at ?? null,
        lastSyncExpectedCount: lastSuccessfulCycle?.expected_count ?? 0,
        lastSyncSuccessCount: lastSuccessfulCycle?.success_count ?? 0,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Sales dashboard API error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error
          ? error.message
          : "Unable to retrieve sales data.",
      },
      { status: 500 }
    );
  }
}
