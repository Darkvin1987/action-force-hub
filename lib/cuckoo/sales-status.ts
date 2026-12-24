
import type { SupabaseClient } from "@supabase/supabase-js";
import { getMalaysiaMonthRange } from "@/lib/cuckoo/personal-sales";

export type SalesStatusCounts = {
  netSales: number;
  incompletePayment: number;
  installationStage: number;
  callLogStage: number;
  pendingRiskAssessment: number;
  pendingDocumentVerifying: number;
  pendingDocumentSubmission: number;
  pendingPayment: number;
  monthFrom: string;
  monthTo: string;
};

// Exclude sales orders containing C1, C2 or G1.
function isExcludedSalesOrder(
  salesNo: string | null | undefined
): boolean {
  return /C1|C2|G1/i.test(salesNo ?? "");
}

export async function getSalesStatusCounts(
  supabase: SupabaseClient,
  memberCodes: string[],
  year?: number,
  month?: number
): Promise<SalesStatusCounts> {
  const { from, toExclusive, toDisplay } =
    getMalaysiaMonthRange(year, month);

  const emptyResult: SalesStatusCounts = {
    netSales: 0,
    incompletePayment: 0,
    installationStage: 0,
    callLogStage: 0,
    pendingRiskAssessment: 0,
    pendingDocumentVerifying: 0,
    pendingDocumentSubmission: 0,
    pendingPayment: 0,
    monthFrom: from,
    monthTo: toDisplay,
  };

  if (memberCodes.length === 0) {
    return emptyResult;
  }

  async function countOrders(
    configure: (query: any) => any,
    dateColumn: "sales_date" | "net_date" = "sales_date",
    applyMonthFilter = true
  ): Promise<number> {
    let query: any = supabase
      .from("cuckoo_sales_orders")
      .select("sales_no", { count: "exact", head: true })
      .in("member_code", memberCodes);

    // Apply selected-month date filtering only when required.
    if (applyMonthFilter) {
      query = query
        .gte(dateColumn, from)
        .lt(dateColumn, toExclusive);
    }

    query = configure(query);

    const { count, error } = await query;

    if (error) {
      throw new Error(
        `Unable to retrieve sales status: ${error.message}`
      );
    }

    return count ?? 0;
  }

  const [
    netSales,
    incompletePayment,
    installationStage,
    callLogStage,
    pendingRiskAssessment,
    pendingDocumentVerifying,
    pendingDocumentSubmission,
    pendingPayment,
  ] = await Promise.all([
    // 1. NET Sales
    // Selected month's NET Date.
    // Exclude PSI NULL and zero, but retain fractional units.
    countOrders(
      (q) =>
        q
          .not("net_date", "is", null)
          .not("psi_unit_count", "is", null)
          .neq("psi_unit_count", 0),
      "net_date"
    ),

    // 2. Incomplete Payment
    // All historical records.
    // PSI must be NULL and step must be Installation Complete.
    // Exclude C1, C2 and G1.
    countOrders(
      (q) =>
        q
          .is("psi_unit_count", null)
          .eq("step_name", "Installation Complete")
          .not("sales_no", "ilike", "%C1%")
          .not("sales_no", "ilike", "%C2%")
          .not("sales_no", "ilike", "%G1%"),
      "sales_date",
      false
    ),

    // 3. Installation Stage
    // All historical records.
    // Exclude C1, C2 and G1.
    countOrders(
      (q) =>
        q
          .eq("step_name", "Installation Stage")
          .not("sales_no", "ilike", "%C1%")
          .not("sales_no", "ilike", "%C2%")
          .not("sales_no", "ilike", "%G1%"),
      "sales_date",
      false
    ),

    // 4. Call Log Stage
    // Selected month's Sales Date.
    countOrders((q) =>
      q.eq("step_name", "Call-Log Stage")
    ),

    // 5. Pending Risk Assessment
    // Selected month's Sales Date.
    countOrders((q) =>
      q
        .eq("step_name", "Pending Risk Assessment")
        .eq("status_name", "Active")
    ),

    // 6. Pending Document Verifying
    // Selected month's Sales Date.
    countOrders((q) =>
      q
        .eq("step_name", "Pending Document Verifying")
        .eq("status_name", "Active")
    ),

    // 7. Pending Document Submission
    // Selected month's Sales Date.
    countOrders((q) =>
      q.eq("step_name", "Pending Document Submission")
    ),

    // 8. Pending Payment / Pending Deduction
    // Selected month's Sales Date.
    countOrders((q) =>
      q.in("step_name", [
        "Pending Payment",
        "Pending Deduction Result",
        "Pending Deduction Submission",
        "Pending Re-Attempt Deduction",
      ])
    ),
  ]);

  return {
    netSales,
    incompletePayment,
    installationStage,
    callLogStage,
    pendingRiskAssessment,
    pendingDocumentVerifying,
    pendingDocumentSubmission,
    pendingPayment,
    monthFrom: from,
    monthTo: toDisplay,
  };
}
