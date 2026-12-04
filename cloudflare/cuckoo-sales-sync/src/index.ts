
export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SECRET_KEY: string;
  CUCKOO_API_BASE_URL: string;
  CUCKOO_API_APP_NAME: string;
  CUCKOO_API_KEY: string;
  SALES_SYNC_QUEUE: Queue<SyncMessage>;
  SYNC_MAX_STAFF?: string;
}

interface SyncMessage {
  cycleId: string;
  groupName: string;
  memberCodes: string[];
}

interface StaffProfile {
  id: string;
  manager_id: string | null;
  role: string | null;
  member_code: string | null;
}

interface SyncGroup {
  name: string;
  memberCodes: string[];
}

interface CuckooPage {
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
  salesOrders?: Record<string, any>[];
}

interface TokenState {
  value: string | null;
  expiresAt: number;
  pending: Promise<string> | null;
}

const PAGE_SIZE = 30;
const FRESH_MINUTES = 15;
const LOCK_MINUTES = 10;
const DB_BATCH_SIZE = 500;
const STAFF_PER_MESSAGE = 4;

function malaysiaMonthRange() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());

  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");

  return {
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
}

function supabaseHeaders(
  env: Env,
  extra?: Record<string, string>,
) {
  return {
    apikey: env.SUPABASE_SECRET_KEY,
    Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

async function supabaseRequest(
  env: Env,
  table: string,
  options: {
    method?: string;
    query?: string;
    body?: unknown;
    prefer?: string;
  } = {},
) {
  const url =
    `${env.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/${table}` +
    `${options.query ? `?${options.query}` : ""}`;

  const headers = supabaseHeaders(
    env,
    options.prefer ? { Prefer: options.prefer } : {},
  );

  const response = await fetch(url, {
    method: options.method || "GET",
    headers,
    body:
      options.body === undefined
        ? undefined
        : JSON.stringify(options.body),
  });

  const text = await response.text();

  if (!response.ok) {
    throw new Error(
      `Supabase ${table} HTTP ${response.status}: ${text.slice(0, 1000)}`,
    );
  }

  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Supabase ${table} returned invalid JSON`);
  }
}

async function setStatus(
  env: Env,
  memberCode: string,
  values: Record<string, unknown>,
) {
  await supabaseRequest(env, "cuckoo_sales_sync_status", {
    method: "POST",
    query: "on_conflict=member_code",
    prefer: "resolution=merge-duplicates,return=minimal",
    body: {
      member_code: memberCode,
      ...values,
    },
  });
}

async function createSyncCycle(
  env: Env,
  cycleId: string,
  memberCodes: string[],
) {
  await supabaseRequest(env, "cuckoo_sales_sync_cycles", {
    method: "POST",
    prefer: "return=minimal",
    body: {
      cycle_id: cycleId,
      expected_member_codes: memberCodes,
      expected_count: memberCodes.length,
      success_count: 0,
      failed_count: 0,
      agent_statuses: {},
      cycle_status: memberCodes.length === 0 ? "SUCCESS" : "RUNNING",
      started_at: new Date().toISOString(),
      completed_at: memberCodes.length === 0 ? new Date().toISOString() : null,
    },
  });
}

async function recordCycleAgent(
  env: Env,
  cycleId: string,
  memberCode: string,
  status: "SUCCESS" | "FAILED",
  errorMessage?: string,
) {
  await fetch(
    `${env.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/rpc/record_cuckoo_sales_sync_agent`,
    {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({
        p_cycle_id: cycleId,
        p_member_code: memberCode,
        p_status: status,
        p_error: errorMessage ?? null,
      }),
    },
  ).then(async (response) => {
    if (!response.ok) {
      throw new Error(`Unable to update sync cycle ${cycleId}: ${await response.text()}`);
    }
  });
}

function decodeJwtExpiry(token: string) {
  try {
    const payload = token
      .split(".")[1]
      .replace(/-/g, "+")
      .replace(/_/g, "/");

    const decoded = JSON.parse(atob(payload));

    if (typeof decoded.exp === "number") {
      return decoded.exp * 1000;
    }
  } catch {
    // Use a short fallback lifetime if the token is not a readable JWT.
  }

  return Date.now() + 4 * 60_000;
}

function createTokenManager(
  env: Env,
): (force?: boolean) => Promise<string> {
  const state: TokenState = {
    value: null,
    expiresAt: 0,
    pending: null,
  };

  return async (force = false): Promise<string> => {
    if (
      !force &&
      state.value &&
      Date.now() < state.expiresAt - 60_000
    ) {
      return state.value;
    }

    if (state.pending) {
      return state.pending;
    }

    const pending = (async (): Promise<string> => {
      const response = await fetch(
        `${env.CUCKOO_API_BASE_URL.replace(/\/$/, "")}/api/auth/GetAccessToken`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            apiAppName: env.CUCKOO_API_APP_NAME,
            apiKey: env.CUCKOO_API_KEY,
          }),
        },
      );

      const text = await response.text();

      let data: any;

      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(
          `CUCKOO auth returned HTTP ${response.status} with invalid JSON`,
        );
      }

      if (!response.ok) {
        throw new Error(
          `CUCKOO auth failed: HTTP ${response.status}: ${data.message || text}`,
        );
      }

      const accessToken: unknown = data.data?.accessToken;

      if (
        data.result !== "1" ||
        typeof accessToken !== "string" ||
        !accessToken.trim()
      ) {
        throw new Error(
          data.message || "CUCKOO authentication failed: access token is missing",
        );
      }

      state.value = accessToken;

      const expiresIn = Number(data.data?.expiresIn) || 0;

      state.expiresAt =
        expiresIn > 0
          ? Date.now() + expiresIn * 1000
          : decodeJwtExpiry(accessToken);

      return accessToken;
    })();

    state.pending = pending;

    try {
      return await pending;
    } finally {
      if (state.pending === pending) {
        state.pending = null;
      }
    }
  };
}

async function getSalesPage(
  env: Env,
  memberCode: string,
  pageNumber: number,
  getToken: (force?: boolean) => Promise<string>,
): Promise<CuckooPage> {
  const range = malaysiaMonthRange();

  const query = new URLSearchParams({
    memberCode,
    pageNumber: String(pageNumber),
    pageSize: String(PAGE_SIZE),
    salesDateFrom: range.from,
    salesDateTo: range.to,
  });

  const url =
    `${env.CUCKOO_API_BASE_URL.replace(/\/$/, "")}/api/GetSalesOrderList?${query}`;

  const send = async (token: string) =>
    fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });

  let response = await send(await getToken());

  if (response.status === 401) {
    response = await send(await getToken(true));
  }

  if (!response.ok) {
    const text = await response.text();

    throw new Error(
      `CUCKOO Sales API ${response.status}; member ${memberCode}; page ${pageNumber}; response: ${text.slice(0, 1000)}`,
    );
  }

  const result: any = await response.json();

  if (result.result !== "1" || !result.data) {
    throw new Error(
      result.message || `No sales data for ${memberCode}`,
    );
  }

  return result.data as CuckooPage;
}

function toRow(
  memberCode: string,
  page: CuckooPage,
  order: Record<string, any>,
) {
  return {
    member_code: memberCode,
    page_number: page.pageNumber,
    page_size: page.pageSize,
    total_count: page.totalCount,
    total_pages: page.totalPages,
    has_previous_page: page.hasPreviousPage,
    has_next_page: page.hasNextPage,
    sales_no: order.salesNo,
    is_combo_order: order.isComboOrder,
    child_orders: order.childOrders,
    step_name: order.stepName,
    step_no: order.stepNo,
    pay_mode_id: order.payModeId,
    pay_mode_name: order.payModeName,
    card_type_id: order.cardTypeId,
    is_card_payment: order.isCardPayment,
    is_outright_payment: order.isOutrightPayment,
    is_returned: order.isReturned,
    return_reason: order.returnReason,
    is_paid: order.isPaid,
    requires_debit_agreement: order.requiresDebitAgreement,
    status_id: order.statusID,
    status_name: order.statusName,
    app_type: order.appType,
    sales_date: order.salesDate,
    stock_code: order.stockCode,
    stock_name: order.stockName,
    platform_sales: order.platformSales,
    platform_sales_type: order.platformSalesType,
    brand: order.brand,
    customer_name: order.customerName,
    customer_nric: order.customerNRIC,
    is_company: order.isCompany,
    customer_type_name: order.customerTypeName,
    amount: order.amount,
    processing_fee_amount: order.processingFeeAmount,
    contract_months: order.contractMonths,
    obligation_period_months: order.obligationPeriodMonths,
    rental_scheme: order.rentalScheme,
    promo_code: order.promoCode,
    promo_description: order.promoDescription,
    pre_application_form_url: order.preApplicationFormUrl,
    payment_link: order.paymentLink,
    documents_submitted_at: order.documentsSubmittedAt,
    net_date: order.netDate,
    psi_unit_count: order.psiUnitCount,
    is_pending: order.isPending,
    installation: order.installation,
    call_log: order.callLog,
    cancel_request: order.cancelRequest,
    raw_order: order,
    updated_at: new Date().toISOString(),
  };
}

async function syncMember(
  env: Env,
  memberCode: string,
  cycleId: string,
  getToken: (force?: boolean) => Promise<string>,
) {
  const statusRows = await supabaseRequest(
    env,
    "cuckoo_sales_sync_status",
    {
      query:
        `select=last_synced_at,sync_status,updated_at,cycle_id&member_code=eq.${encodeURIComponent(memberCode)}&limit=1`,
    },
  ) as Array<Record<string, any>>;

  const status = statusRows?.[0];

  // A queue retry may redeliver agents that already succeeded in this cycle.
  // Do not call the external sales API for those agents again.
  if (status?.cycle_id === cycleId && status?.sync_status === "SUCCESS") {
    return { status: "SUCCESS", synced: 0 };
  }

  const updatedAt = status?.updated_at
    ? Date.parse(status.updated_at)
    : 0;

  if (
    status?.sync_status === "IN_PROGRESS" &&
    Date.now() - updatedAt < LOCK_MINUTES * 60_000
  ) {
    console.log(`[SKIP] ${memberCode}: IN_PROGRESS`);

    return {
      status: "IN_PROGRESS",
      synced: 0,
    };
  }

  // Do not skip based on a previous cycle: every scheduled cycle must
  // account for every selected active agent independently.

  try {
    await setStatus(env, memberCode, {
      sync_status: "IN_PROGRESS",
      cycle_id: cycleId,
      last_error: null,
      updated_at: new Date().toISOString(),
    });

    const firstPage = await getSalesPage(
      env,
      memberCode,
      1,
      getToken,
    );

    const pageCount = Math.max(
      Number(firstPage.totalPages) || 1,
      1,
    );

    const pages: CuckooPage[] = [firstPage];

    for (let pageNo = 2; pageNo <= pageCount; pageNo++) {
      pages.push(
        await getSalesPage(env, memberCode, pageNo, getToken),
      );
    }

    const rows = pages.flatMap((page) =>
      (page.salesOrders || []).map((order) =>
        toRow(memberCode, page, order),
      ),
    );

    let synced = 0;

    for (
      let index = 0;
      index < rows.length;
      index += DB_BATCH_SIZE
    ) {
      const chunk = rows.slice(
        index,
        index + DB_BATCH_SIZE,
      );

      await supabaseRequest(env, "cuckoo_sales_orders", {
        method: "POST",
        query: "on_conflict=member_code,sales_no",
        prefer: "resolution=merge-duplicates,return=minimal",
        body: chunk,
      });

      synced += chunk.length;
    }

    const now = new Date().toISOString();

    await setStatus(env, memberCode, {
      last_synced_at: now,
      sync_status: "SUCCESS",
      last_error: null,
      updated_at: now,
      cycle_id: cycleId,
    });

    await recordCycleAgent(env, cycleId, memberCode, "SUCCESS");

    console.log(
      `[SUCCESS] ${memberCode}: ${synced} records; ${pageCount} page(s)`,
    );

    return {
      status: "SUCCESS",
      synced,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : String(error);

    try {
      await setStatus(env, memberCode, {
        sync_status: "FAILED",
        cycle_id: cycleId,
        last_error: message,
        updated_at: new Date().toISOString(),
      });
      await recordCycleAgent(env, cycleId, memberCode, "FAILED", message);
    } catch (statusError) {
      console.error(
        `[ERROR] Failed to save failure status for ${memberCode}`,
        statusError,
      );
    }

    console.error(`[FAILED] ${memberCode}: ${message}`);

    return {
      status: "FAILED",
      synced: 0,
      error: message,
    };
  }
}

function normalizeRole(value: string | null | undefined): string {
  return String(value || "").trim().toUpperCase();
}

async function runCoordinator(env: Env) {
  // Retrieve active staff with their reporting hierarchy.
  const staffRows = await supabaseRequest(env, "staff_profiles", {
    query:
      "select=id,manager_id,role,member_code&status=eq.ACTIVE&member_code=not.is.null&order=member_code.asc&limit=1000",
  }) as StaffProfile[];

  const staff = (staffRows || [])
    .map((row) => ({
      id: String(row.id || "").trim(),
      managerId: row.manager_id ? String(row.manager_id).trim() : null,
      role: normalizeRole(row.role),
      memberCode: String(row.member_code || "").trim(),
    }))
    .filter((row) => row.id && row.memberCode);

  // Keep one record per member code to prevent duplicate sales syncs.
  const uniqueStaff = [
    ...new Map(staff.map((person) => [person.memberCode, person])).values(),
  ];

  const directors = uniqueStaff.filter((person) => person.role === "DIRECTOR");
  const gams = uniqueStaff.filter((person) => person.role === "GAM");
  const ams = uniqueStaff.filter((person) => person.role === "AM");
  const scs = uniqueStaff.filter((person) => person.role === "SC");
  const ids = uniqueStaff.filter((person) => person.role === "ID");

  const groups: SyncGroup[] = [];
  const assignedMemberCodes = new Set<string>();

  function addGroup(name: string, people: typeof uniqueStaff) {
    const memberCodes = [...new Set(
      people
        .map((person) => person.memberCode)
        .filter((memberCode) => {
          if (!memberCode || assignedMemberCodes.has(memberCode)) {
            return false;
          }

          assignedMemberCodes.add(memberCode);
          return true;
        }),
    )].sort((a, b) => a.localeCompare(b));

    if (memberCodes.length > 0) {
      groups.push({ name, memberCodes });
    }
  }

  // 1. Director group: Director himself and active IDs.
  for (const director of directors) {
    addGroup(
      `DIRECTOR - ${director.memberCode}`,
      [
        director,
        ...ids.filter((person) => person.managerId === director.id),
      ],
    );
  }

  // Include any remaining active IDs in the first Director group,
  // so an ID is not omitted because of an unexpected manager_id.
  const unassignedIds = ids.filter(
    (person) => !assignedMemberCodes.has(person.memberCode),
  );

  if (unassignedIds.length > 0 && directors.length > 0) {
    const directorGroup = groups.find(
      (group) => group.name === `DIRECTOR - ${directors[0].memberCode}`,
    );

    if (directorGroup) {
      for (const person of unassignedIds) {
        if (!assignedMemberCodes.has(person.memberCode)) {
          directorGroup.memberCodes.push(person.memberCode);
          assignedMemberCodes.add(person.memberCode);
        }
      }
      directorGroup.memberCodes.sort((a, b) => a.localeCompare(b));
    } else {
      addGroup(
        `DIRECTOR - ${directors[0].memberCode}`,
        [directors[0], ...unassignedIds],
      );
    }
  }

  // 2. GAM group: GAM himself, AMs reporting to him,
  // and SCs reporting directly to him.
  for (const gam of gams) {
    addGroup(
      `GAM - ${gam.memberCode}`,
      [
        gam,
        ...ams.filter((person) => person.managerId === gam.id),
        ...scs.filter((person) => person.managerId === gam.id),
      ],
    );
  }

  // 3. AM group: only SCs reporting directly to that AM.
  for (const am of ams) {
    addGroup(
      `AM - ${am.memberCode}`,
      scs.filter((person) => person.managerId === am.id),
    );
  }

  // Log active staff who do not match the agreed hierarchy.
  const unassignedStaff = uniqueStaff.filter(
    (person) => !assignedMemberCodes.has(person.memberCode),
  );

  if (unassignedStaff.length > 0) {
    console.warn(
      `[COORDINATOR] ${unassignedStaff.length} active staff not assigned to a sync group:`,
      unassignedStaff.map(
        (person) => `${person.memberCode} (role: ${person.role || "BLANK"})`,
      ),
    );
  }

  // Apply the optional pilot limit in hierarchy order.
  const allGroupedCodes = groups.flatMap((group) => group.memberCodes);
  const configuredLimit = Number(env.SYNC_MAX_STAFF || 0);
  const selectedCodes =
    Number.isInteger(configuredLimit) && configuredLimit > 0
      ? new Set(allGroupedCodes.slice(0, configuredLimit))
      : null;

  const cycleId = crypto.randomUUID();
  const messages: Array<{ body: SyncMessage }> = [];
  let selectedCount = 0;

  console.log(`[COORDINATOR] Total active staff: ${uniqueStaff.length}`);
  console.log(
    `[COORDINATOR] Configured limit: ${
      configuredLimit > 0 ? configuredLimit : "ALL"
    }`,
  );
  console.log(`[COORDINATOR] Hierarchy groups: ${groups.length}`);

  for (const group of groups) {
    const groupCodes = selectedCodes
      ? group.memberCodes.filter((code) => selectedCodes.has(code))
      : group.memberCodes;

    if (groupCodes.length === 0) continue;

    selectedCount += groupCodes.length;

    console.log(
      `[COORDINATOR] ${group.name}: ${groupCodes.length} staff`,
    );

    // Keep queue messages at four staff members each.
    for (
      let index = 0;
      index < groupCodes.length;
      index += STAFF_PER_MESSAGE
    ) {
      messages.push({
        body: {
          cycleId,
          groupName: group.name,
          memberCodes: groupCodes.slice(
            index,
            index + STAFF_PER_MESSAGE,
          ),
        },
      });
    }
  }

  // Persist the complete expected agent list before queueing any work.
  // This makes cycle completion independent of terminal log truncation.
  await createSyncCycle(env, cycleId, allGroupedCodes.filter((code) =>
    !selectedCodes || selectedCodes.has(code),
  ));

  // Queue sendBatch accepts at most 100 messages per call.
  for (let index = 0; index < messages.length; index += 100) {
    await env.SALES_SYNC_QUEUE.sendBatch(
      messages.slice(index, index + 100),
    );
  }

  console.log(
    `[COORDINATOR] ${selectedCount} staff queued across ${groups.length} hierarchy groups; ${messages.length} queue messages; cycle ${cycleId}`,
  );
}
export default {
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ) {
    ctx.waitUntil(runCoordinator(env));
  },

  async queue(
    batch: MessageBatch<SyncMessage>,
    env: Env,
  ) {
    const getToken = createTokenManager(env);

    for (const message of batch.messages) {
      const body = message.body;

      if (
        !body ||
        !Array.isArray(body.memberCodes) ||
        body.memberCodes.length === 0
      ) {
        console.error("[QUEUE] Invalid message; acknowledging.");
        message.ack();
        continue;
      }

      console.log(
        `[QUEUE] Processing ${body.groupName || "UNLABELLED GROUP"}; ${body.memberCodes.length} staff; cycle ${body.cycleId}`,
      );

      let failed = false;

      for (const memberCode of body.memberCodes) {
        const result = await syncMember(
          env,
          memberCode,
          body.cycleId,
          getToken,
        );

        if (result.status === "FAILED" || result.status === "IN_PROGRESS") {
          failed = true;
        }
      }

      if (failed) {
        console.error(
          `[QUEUE] Retrying ${body.groupName || "group"} from cycle ${body.cycleId}`,
        );

        message.retry();
      } else {
        message.ack();
      }
    }
  },
};
