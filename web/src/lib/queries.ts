import { useEffect, useState } from "react";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { scopeQuery, type AnalyticsScope } from "./analytics";
import { txQueryString, type TxFilters } from "./txFilter";
import type {
  Account,
  AccountPattern,
  AccountsOverview,
  AdminUser,
  BudgetOverview,
  Cashflow,
  Category,
  CategoryMatrix,
  Comparison,
  Cycle,
  BatchPreviewItem,
  Emergency,
  Forecast,
  GoalDeposit,
  Heatmap,
  Insights,
  LinkCode,
  NetWorth,
  NotificationList,
  OCRResult,
  Patterns,
  PeriodClose,
  QuickPreview,
  Recurring,
  Revision,
  SavingGoal,
  SessionInfo,
  TrendGranularity,
  UpcomingBill,
  Workspace,
  Summary,
  TopMerchants,
  Transaction,
  TransactionList,
  Trend,
  YearReport,
} from "./types";

export function useCategories() {
  return useQuery({
    queryKey: ["categories"],
    queryFn: () => api.get<Category[]>("/categories"),
  });
}

export function useAccounts() {
  return useQuery({
    queryKey: ["accounts"],
    queryFn: () => api.get<Account[]>("/accounts"),
  });
}

// Every account, archived ones last (Akun's "Arsip" section). The key starts with "accounts", so
// every edit that refreshes the plain list refreshes this too. The pickers use useAccounts()
// above, which is the active list only: an archived account leaves them without extra code.
export function useAccountsAll() {
  return useQuery({
    queryKey: ["accounts", "all"],
    queryFn: () => api.get<Account[]>("/accounts?include_archived=true"),
  });
}

export function useAccountsOverview(month: string | undefined) {
  return useQuery({
    queryKey: ["accounts", "overview", month],
    queryFn: () => api.get<AccountsOverview>(`/accounts/overview?month=${month}`),
    enabled: month !== undefined,
  });
}

export function useAccountPattern(id: number | null, month: string | undefined, small: number) {
  return useQuery({
    queryKey: ["accounts", "pattern", id, month, small],
    queryFn: () => api.get<AccountPattern>(`/accounts/${id}/pattern?month=${month}&small=${small}`),
    enabled: id !== null && month !== undefined,
    placeholderData: keepPreviousData, // changing the threshold keeps the charts on screen
  });
}

export function useNetWorth() {
  return useQuery({
    queryKey: ["networth"],
    queryFn: () => api.get<NetWorth>("/accounts/net-worth"),
  });
}

export type { TxFilters };

export function useTransactions(filters: TxFilters, enabled = true) {
  return useQuery({
    queryKey: ["transactions", filters],
    queryFn: () => api.get<TransactionList>(`/transactions${txQueryString(filters)}`),
    enabled, // callers wait for the cycle's `current_period` before asking for "this month"
  });
}

const PAGE = 50;

// Riwayat: pages of PAGE rows added with "Muat lebih" (offset paging). The totals are the same
// on every page (they cover the whole filter), so the first page's are used. Same "transactions"
// key prefix as above, so every edit that invalidates the list refreshes this too.
export function useTransactionPages(filters: TxFilters, enabled = true) {
  return useInfiniteQuery({
    queryKey: ["transactions", "pages", filters],
    queryFn: ({ pageParam }) =>
      api.get<TransactionList>(`/transactions${txQueryString({ ...filters, limit: PAGE, offset: pageParam })}`),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.offset + last.items.length < last.total ? last.offset + PAGE : undefined),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useRevisions(id: number | null) {
  return useQuery({
    queryKey: ["revisions", id],
    queryFn: () => api.get<Revision[]>(`/transactions/${id}/revisions`),
    enabled: id !== null,
  });
}

function toScope(input: string | AnalyticsScope | undefined): AnalyticsScope {
  return typeof input === "string" ? { month: input } : (input ?? {});
}

function scopeReady(s: AnalyticsScope): boolean {
  return Boolean(s.from || s.to || s.month);
}

export function useSummary(input: string | AnalyticsScope | undefined) {
  const scope = toScope(input);
  return useQuery({
    queryKey: ["summary", scope],
    queryFn: () => api.get<Summary>(`/analytics/summary${scopeQuery(scope)}`),
    enabled: scopeReady(scope),
    placeholderData: keepPreviousData,
  });
}

export function useTrend(
  months: number,
  input?: string | AnalyticsScope,
  opts: { by?: TrendGranularity; categoryId?: number | null } = {},
) {
  const scope = toScope(input);
  return useQuery({
    queryKey: ["trend", months, scope, opts],
    queryFn: () =>
      api.get<Trend>(
        `/analytics/trend${scopeQuery(
          { month: scope.month, from: scope.from, to: scope.to, accountIds: scope.accountIds },
          { by: opts.by ?? "month", months, category_id: opts.categoryId ?? undefined },
        )}`,
      ),
    enabled: scopeReady(scope),
    placeholderData: keepPreviousData,
  });
}

export function useComparison(month: string | undefined) {
  return useQuery({
    queryKey: ["comparison", month],
    queryFn: () => api.get<Comparison>(`/analytics/comparison?month=${month}`),
    enabled: month !== undefined,
  });
}

export function useHeatmap(input: string | AnalyticsScope | undefined) {
  const scope = toScope(input);
  return useQuery({
    queryKey: ["heatmap", scope],
    queryFn: () =>
      api.get<Heatmap>(
        `/analytics/heatmap${scopeQuery({ month: scope.month, from: scope.from, to: scope.to, accountIds: scope.accountIds })}`,
      ),
    enabled: scopeReady(scope),
    placeholderData: keepPreviousData,
  });
}

export function useTopMerchants(input: string | AnalyticsScope | undefined) {
  const scope = toScope(input);
  return useQuery({
    queryKey: ["top-merchants", scope],
    queryFn: () =>
      api.get<TopMerchants>(
        `/analytics/top-merchants${scopeQuery({ month: scope.month, from: scope.from, to: scope.to, accountIds: scope.accountIds })}`,
      ),
    enabled: scopeReady(scope),
    placeholderData: keepPreviousData,
  });
}

export function useCategoryMatrix(month: string | undefined, periods: number, accountIds?: number[]) {
  return useQuery({
    queryKey: ["analytics", "matrix", month, periods, accountIds],
    queryFn: () => api.get<CategoryMatrix>(`/analytics/category-matrix${scopeQuery({ month, accountIds }, { periods })}`),
    enabled: month !== undefined,
    placeholderData: keepPreviousData,
  });
}

export function useCashflow(month: string | undefined, periods: number, accountIds?: number[]) {
  return useQuery({
    queryKey: ["analytics", "cashflow", month, periods, accountIds],
    queryFn: () => api.get<Cashflow>(`/analytics/cashflow${scopeQuery({ month, accountIds }, { periods })}`),
    enabled: month !== undefined,
    placeholderData: keepPreviousData,
  });
}

export function usePatterns(scope: AnalyticsScope, small = 25_000) {
  return useQuery({
    queryKey: ["analytics", "patterns", scope, small],
    queryFn: () =>
      api.get<Patterns>(
        `/analytics/patterns${scopeQuery({ month: scope.month, from: scope.from, to: scope.to, accountIds: scope.accountIds }, { small })}`,
      ),
    enabled: scopeReady(scope),
    placeholderData: keepPreviousData,
  });
}

export function useYearReport(year: number | undefined, accountIds?: number[]) {
  return useQuery({
    queryKey: ["analytics", "year", year, accountIds],
    queryFn: () => api.get<YearReport>(`/analytics/year${scopeQuery({ accountIds }, { year })}`),
    enabled: year !== undefined,
    placeholderData: keepPreviousData,
  });
}

export function useInsights(month: string | undefined, limit?: number) {
  return useQuery({
    queryKey: ["insights", month, limit ?? "all"],
    queryFn: () => api.get<Insights>(`/analytics/insights${scopeQuery({ month }, { limit })}`),
    enabled: month !== undefined,
  });
}

function useInvalidateData() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["transactions"] });
    qc.invalidateQueries({ queryKey: ["revisions"] });
    qc.invalidateQueries({ queryKey: ["summary"] });
    qc.invalidateQueries({ queryKey: ["trend"] });
    qc.invalidateQueries({ queryKey: ["comparison"] });
    qc.invalidateQueries({ queryKey: ["heatmap"] });
    qc.invalidateQueries({ queryKey: ["top-merchants"] });
    qc.invalidateQueries({ queryKey: ["analytics"] });
    qc.invalidateQueries({ queryKey: ["insights"] });
    qc.invalidateQueries({ queryKey: ["accounts"] });
    qc.invalidateQueries({ queryKey: ["networth"] });
    qc.invalidateQueries({ queryKey: ["budgets"] });
    qc.invalidateQueries({ queryKey: ["budget-alerts"] });
    qc.invalidateQueries({ queryKey: ["goals"] }); // goal progress is its account's balance (D-26)
    qc.invalidateQueries({ queryKey: ["plan"] }); // the forecast starts from the saldo; the close reads the rows
    qc.invalidateQueries({ queryKey: ["recurring"] });
  };
}

// What a change to the plan (a budget, a bill, a goal) can move: the workspace and the safe amount
// (both under "budgets"), the forecast and the close ("plan"), the bills, the goals, and the
// accounts when money was moved. One list, so no write forgets one of them.
function useInvalidatePlan() {
  const qc = useQueryClient();
  return () => {
    for (const key of ["budgets", "budget-alerts", "categories", "summary", "analytics", "insights", "plan", "recurring", "goals", "accounts", "networth"]) {
      qc.invalidateQueries({ queryKey: [key] });
    }
  };
}

export function useBudgets(month?: string) {
  return useQuery({
    queryKey: ["budgets", month ?? "current"],
    queryFn: () => api.get<BudgetOverview>(`/budgets${month ? `?period=${month}` : ""}`),
  });
}

export function useBudgetAlerts() {
  return useQuery({
    queryKey: ["budget-alerts"],
    queryFn: () => api.get<{ alerts: string[] }>("/budgets/alerts"),
  });
}

export function useCycle() {
  return useQuery({
    queryKey: ["cycle"],
    queryFn: () => api.get<Cycle>("/budgets/cycle"),
  });
}

export function useSetCycle() {
  const qc = useQueryClient();
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: (cycle_start_day: number) =>
      api.put<void>("/budgets/cycle", { cycle_start_day }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cycle"] });
      invalidate(); // periode budget bergeser → segarkan budgets & analitik
    },
  });
}

export function useSetBudget() {
  const invalidate = useInvalidatePlan();
  return useMutation({
    mutationFn: (body: { category_id: number | null; amount: number | null; period?: string | null }) =>
      api.put<void>("/budgets", body),
    onSuccess: invalidate,
  });
}

// The workspace table of the Budget tab (M18, pages.md 6.1). Under "budgets", so every budget
// write refreshes it.
export const workspaceOptions = (period: string | undefined) => ({
  queryKey: ["budgets", "workspace", period],
  queryFn: () => api.get<Workspace>(`/budgets/workspace?period=${period}`),
});

export function useWorkspace(period: string | undefined) {
  return useQuery({
    ...workspaceOptions(period),
    enabled: period !== undefined,
    placeholderData: keepPreviousData, // moving between periods keeps the table on screen
  });
}

// `amount` null removes; `period` omitted sets the default for every period (pages.md 6.2).
export function useSetExpectedIncome() {
  const invalidate = useInvalidatePlan();
  return useMutation({
    mutationFn: (body: { amount: number | null; period?: string }) => api.put<void>("/budgets/expected-income", body),
    onSuccess: invalidate,
  });
}

// "Isi dari rata-rata" and "Salin dari periode lalu": one call, all or nothing (D-49).
export interface FillBody {
  period: string;
  source: "usual" | "previous";
  scope: "forever" | "period";
  category_ids?: number[];
}

export function useFillBudget() {
  const invalidate = useInvalidatePlan();
  return useMutation({
    mutationFn: (body: FillBody) => api.post<{ count: number; period: string }>("/budgets/fill", body),
    onSuccess: invalidate,
  });
}

// The rollover switch of a row is a category setting, so it goes to the category.
export function useSetRollover() {
  const invalidate = useInvalidatePlan();
  return useMutation({
    mutationFn: ({ id, on }: { id: number; on: boolean }) => api.patch<Category>(`/categories/${id}`, { budget_rollover: on }),
    onSuccess: invalidate,
  });
}

// Without a period the server picks the last finished one.
export function usePlanClose(period?: string) {
  return useQuery({
    queryKey: ["plan", "close", period ?? "last"],
    queryFn: () => api.get<PeriodClose>(`/plan/close${period ? `?period=${period}` : ""}`),
    retry: false, // a 422 "belum selesai" will not change by asking again
  });
}

export function useForecast(days = 90) {
  return useQuery({
    queryKey: ["plan", "forecast", days],
    queryFn: () => api.get<Forecast>(`/plan/forecast?days=${days}`),
  });
}

export function useEmergency() {
  return useQuery({ queryKey: ["plan", "emergency"], queryFn: () => api.get<Emergency>("/plan/emergency") });
}

export function useRecurring() {
  return useQuery({ queryKey: ["recurring"], queryFn: () => api.get<Recurring[]>("/recurring") });
}

// The bill calendar: every date a recurring item falls on, from the server (pages.md 6.3).
export function useUpcoming(days: number) {
  return useQuery({
    queryKey: ["recurring", "upcoming", days],
    queryFn: () => api.get<UpcomingBill[]>(`/recurring/upcoming?days=${days}`),
  });
}

// With an id it is an edit (PATCH, also used to pause and resume); without, a new item.
export function useSaveRecurring() {
  const invalidate = useInvalidatePlan();
  return useMutation({
    mutationFn: ({ id, body }: { id?: number; body: Record<string, unknown> }) =>
      id ? api.patch<Recurring>(`/recurring/${id}`, body) : api.post<Recurring>("/recurring", body),
    onSuccess: invalidate, // a bill moves the safe amount and the forecast
  });
}

export function useDeleteRecurring() {
  const invalidate = useInvalidatePlan();
  return useMutation({
    mutationFn: (id: number) => api.del(`/recurring/${id}`),
    onSuccess: invalidate,
  });
}

export function useQuickAdd() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: ({ text, accountId }: { text: string; accountId: number | null }) =>
      api.post<Transaction>("/transactions/quick", { text, ...(accountId ? { account_id: accountId } : {}) }),
    onSuccess: invalidate,
  });
}

// The guess behind the Catat Cepat chips (D-42). The text is sent after a short pause so a
// request is not made per keystroke. Each text has its own query key, so a slow answer for
// an older text can never replace the answer for the current one; the previous answer stays
// on screen (marked `stale`) until the new one arrives, so the chips do not blink.
export function useQuickPreview(text: string, accountId: number | null = null) {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const t = setTimeout(() => setSettled(text), 300);
    return () => clearTimeout(t);
  }, [text]);
  const current = text.trim();
  const asked = settled.trim();
  const query = useQuery({
    queryKey: ["quick-preview", asked, accountId],
    queryFn: () =>
      api.post<QuickPreview>("/transactions/quick/preview", { text: asked, ...(accountId ? { account_id: accountId } : {}) }),
    enabled: asked.length > 0,
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
  return {
    data: current ? query.data : undefined,
    stale: current !== asked || query.isFetching,
  };
}

export function useCreateTransaction() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.post<Transaction>("/transactions", body),
    onSuccess: invalidate,
  });
}

// Catat banyak (M16): the server reads every pasted line; nothing is saved by asking.
export function usePreviewBatch() {
  return useMutation({
    mutationFn: ({ lines, accountId }: { lines: string[]; accountId: number | null }) =>
      api.post<{ items: BatchPreviewItem[] }>("/transactions/quick/preview-batch", {
        lines,
        ...(accountId ? { account_id: accountId } : {}),
      }),
  });
}

// All or nothing, 1..100 items (D-47). Used by "Simpan semua" and to undo a bulk delete.
export function useBatchCreate() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: (items: Record<string, unknown>[]) => api.post<Transaction[]>("/transactions/batch", { items }),
    onSuccess: invalidate,
  });
}

export type BulkBody =
  | { ids: number[]; action: "set_category"; category_id: number | null }
  | { ids: number[]; action: "set_account"; account_id: number }
  | { ids: number[]; action: "delete" };

// All or nothing; `count` is the rows that really changed (D-47).
export function useBulk() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: (body: BulkBody) => api.post<{ count: number }>("/transactions/bulk", body),
    onSuccess: invalidate,
  });
}

// "Akun utama untuk catat cepat". /auth/me carries the resolved id, so callers refresh the user.
export function useSetDefaultAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (account_id: number) => api.put<void>("/accounts/default", { account_id }),
    // the chips of Catat Cepat show the default account until one is picked
    onSuccess: () => qc.invalidateQueries({ queryKey: ["quick-preview"] }),
  });
}

export function useTransfer() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.post<Transaction>("/transactions/transfer", body),
    onSuccess: invalidate,
  });
}

export function useGoals() {
  return useQuery({ queryKey: ["goals"], queryFn: () => api.get<SavingGoal[]>("/goals") });
}

// A goal's history, newest first. Under "goals", so a deposit or an edit refreshes it.
export function useGoalDeposits(id: number | null) {
  return useQuery({
    queryKey: ["goals", "deposits", id],
    queryFn: () => api.get<GoalDeposit[]>(`/goals/${id}/deposits`),
    enabled: id !== null,
  });
}

export function useSaveGoal() {
  const invalidate = useInvalidatePlan(); // "reserve in sisa aman" changes the safe amount
  return useMutation({
    mutationFn: ({ id, body }: { id?: number; body: Record<string, unknown> }) =>
      id ? api.patch<SavingGoal>(`/goals/${id}`, body) : api.post<SavingGoal>("/goals", body),
    onSuccess: invalidate,
  });
}

// A negative amount withdraws ("Tarik"); the server caps it at what is saved.
export function useContributeGoal() {
  const invalidateData = useInvalidateData();
  const invalidatePlan = useInvalidatePlan();
  return useMutation({
    mutationFn: ({ id, amount, from_account_id }: { id: number; amount: number; from_account_id?: number | null }) =>
      api.post<SavingGoal>(`/goals/${id}/contribute`, { amount, from_account_id: from_account_id ?? null }),
    onSuccess: () => {
      invalidateData(); // saldo & riwayat berubah bila uang dipindah
      invalidatePlan(); // the need for the period and the safe amount follow the deposit
    },
  });
}

export function useDeleteGoal() {
  const invalidate = useInvalidatePlan();
  return useMutation({
    mutationFn: (id: number) => api.del(`/goals/${id}`),
    onSuccess: invalidate,
  });
}

export function useUpdateTransaction() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: Record<string, unknown> }) =>
      api.patch<Transaction>(`/transactions/${id}`, body),
    onSuccess: invalidate,
  });
}

export function useDeleteTransaction() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: (id: number) => api.del(`/transactions/${id}`),
    onSuccess: invalidate,
  });
}

export function useOcr() {
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return api.postForm<OCRResult>("/transactions/ocr", form);
    },
  });
}

// --- Telegram link (self-service) ---
export function useLinkCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<LinkCode>("/auth/telegram/link-code"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

export function useUnlinkTelegram() {
  return useMutation({
    mutationFn: () => api.post<void>("/auth/telegram/unlink"),
  });
}

// --- Notifications (M20, pages.md 3.9) ---
export function useNotifications() {
  return useQuery({
    queryKey: ["notifications"],
    queryFn: () => api.get<NotificationList>("/notifications"),
  });
}

export function useMarkNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids?: number[]) => api.post<void>("/notifications/read", ids ? { ids } : {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

// --- Sessions & security (M20, pages.md 3.8) ---
export function useSessions() {
  return useQuery({
    queryKey: ["sessions"],
    queryFn: () => api.get<SessionInfo[]>("/auth/sessions"),
  });
}

export function useLogoutAll() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>("/auth/logout-all"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

export function useChangePassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { old_password: string; new_password: string }) =>
      api.post<void>("/auth/change-password", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

// --- Admin: kelola user ---
export function useAdminUsers() {
  return useQuery({
    queryKey: ["admin-users"],
    queryFn: () => api.get<AdminUser[]>("/admin/users"),
  });
}

export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { username: string; password: string; is_admin?: boolean }) =>
      api.post<AdminUser>("/admin/users", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-users"] }),
  });
}

export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: Record<string, unknown> }) =>
      api.patch<AdminUser>(`/admin/users/${id}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-users"] }),
  });
}

export function useDeleteUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del(`/admin/users/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-users"] }),
  });
}

export function useSaveCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: number; body: Record<string, unknown> }) =>
      id
        ? api.patch<Category>(`/categories/${id}`, body)
        : api.post<Category>("/categories", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["categories"] }),
  });
}

export function useDeleteCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del(`/categories/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["categories"] }),
  });
}

// Account changes touch the balance, the net worth, the overview and the pattern (all under the
// "accounts" prefix), and an adjustment or a delete also touches the rows, so refresh it all.
export function useSaveAccount() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: ({ id, body }: { id?: number; body: Record<string, unknown> }) =>
      id
        ? api.patch<Account>(`/accounts/${id}`, body)
        : api.post<Account>("/accounts", body),
    onSuccess: invalidate,
  });
}

export function useDeleteAccount() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: (id: number) => api.del(`/accounts/${id}`),
    onSuccess: invalidate,
  });
}

// "Sesuaikan saldo": the balance the person sees on their bank app now. The server records the
// adjustment row (D-48); the web never works out the difference.
export function useAdjustAccount() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: ({ id, balance, note }: { id: number; balance: number; note?: string }) =>
      api.post<{ account: Account; transaction: Transaction }>(`/accounts/${id}/adjust`, {
        balance,
        ...(note ? { note } : {}),
      }),
    onSuccess: invalidate,
  });
}
