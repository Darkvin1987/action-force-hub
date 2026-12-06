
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
    dateColumn: "sales_date" | "net_date" = "sales_date"
  ) {
    let query: any = supabase
      .from("cuckoo_sales_orders")
      .select("sales_no", { count: "exact", head: true })
      .in("member_code", memberCodes)
      .gte(dateColumn, from)
      .lt(dateColumn, toExclusive);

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
    // NET Sales:
    // NET date must exist.
    // PSI unit count must not be NULL or 0.
    countOrders(
      (q) =>
        q
          .not("net_date", "is", null)
          .not("psi_unit_count", "is", null)
          .neq("psi_unit_count", 0),
      "net_date"
    ),

    // Incomplete Payment:
    // PSI unit count must be NULL.
    // Step must be Installation Complete.
    // Exclude sales order numbers containing C1, C2 or G1.
    countOrders((q) =>
      q
        .is("psi_unit_count", null)
        .eq("step_name", "Installation Complete")
        .not("sales_no", "ilike", "%C1%")
        .not("sales_no", "ilike", "%C2%")
        .not("sales_no", "ilike", "%G1%")
    ),

    // Installation Stage
    countOrders((q) =>
      q.eq("step_name", "Installation Stage")
    ),

    // Call Log Stage
    countOrders((q) =>
      q.eq("step_name", "Call-Log Stage")
    ),

    // Pending Risk Assessment
    countOrders((q) =>
      q
        .eq("step_name", "Pending Risk Assessment")
        .eq("status_name", "Active")
    ),

    // Pending Document Verifying
    countOrders((q) =>
      q
        .eq("step_name", "Pending Document Verifying")
        .eq("status_name", "Active")
    ),

    // Pending Document Submission
    countOrders((q) =>
      q.eq("step_name", "Pending Document Submission")
    ),

    // Combined Pending Payment / Pending Deduction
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
