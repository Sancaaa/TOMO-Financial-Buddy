export type TxType = "expense" | "income" | "transfer";

export interface CurrentUser {
  id: number;
  username: string;
  is_admin: boolean;
  telegram_chat_id: string | null;
  // the account quick add uses when none is named: the chosen one, else the first, else null (M16)
  default_account_id: number | null;
}

export interface AdminUser {
  id: number;
  username: string;
  is_admin: boolean;
  telegram_linked: boolean;
  tx_count: number;
}

export interface LinkCode {
  code: string;
  expires_at: string;
}

export interface Category {
  id: number;
  name: string;
  icon: string | null;
  color?: string | null;
  type: "expense" | "income";
  monthly_budget: number | null;
  budget_rollover: boolean;
  parent_id: number | null;
}

export interface Account {
  id: number;
  name: string;
  type: "cash" | "bank" | "ewallet";
  balance: number;
  // an archived account keeps its history but is left out of the default list and the pickers (D-48)
  archived: boolean;
}

// The account inside a transaction: no balance (it is computed per account, D-26).
export type AccountBrief = Pick<Account, "id" | "name" | "type">;

export interface NetWorth {
  total: number;
  accounts: Account[];
}

// One period of an account's activity (the same six cycles for every account).
export interface AccountTrendEntry {
  month: string;
  label: string;
  expense: number;
  income: number;
}

// One account in GET /accounts/overview. Every number is the server's (D-48): the web only draws.
export interface AccountOverviewItem {
  id: number;
  name: string;
  type: Account["type"];
  archived: boolean;
  can_delete: boolean;
  balance: number;
  income: number;
  expense: number;
  net: number;
  share_pct: number;
  income_share_pct: number;
  balance_share_pct: number;
  burn_per_day: number;
  net_burn_per_day: number;
  days_left: number | null;
  usual_expense: number | null;
  usual_delta_pct: number | null;
  trend: AccountTrendEntry[];
  saldo: number[]; // end-of-day balance per day of the cycle so far
}

export interface AccountsOverview {
  month: string;
  label: string;
  start: string;
  end: string;
  days_elapsed: number;
  total_balance: number;
  positive_balance_total: number;
  total_in: number;
  total_out: number;
  net: number;
  periods_with_data: number;
  usual_periods: number;
  accounts: AccountOverviewItem[]; // sorted by spending, most first
  unassigned: { income: number; expense: number } | null;
}

export interface PatternCategory {
  category_id: number | null;
  name: string;
  expense: number;
  share_pct: number;
}

export interface AccountPattern {
  account: Account;
  can_delete: boolean;
  period_balance: number;
  income: number;
  expense: number;
  month: string;
  label: string;
  start: string;
  end: string;
  weekday: number[]; // Senin .. Minggu
  cycle_day: number[];
  top_categories: PatternCategory[];
  other_categories: { count: number; expense: number };
  small: { threshold: number; count: number; expense: number; share_pct: number; total_count: number };
  weeks: { start: string; income: number; expense: number }[];
  trend: AccountTrendEntry[];
  saldo: number[];
}

export interface Transaction {
  id: number;
  amount: number;
  type: TxType;
  category_id: number | null;
  account_id: number | null;
  dest_account_id: number | null;
  description: string | null;
  note: string | null;
  receipt_id: number | null;
  occurred_at: string;
  source: string;
  created_at: string;
  category: Category | null;
  account: AccountBrief | null;
  dest_account: AccountBrief | null;
}

// What POST /transactions/quick would save (D-42); nothing is saved by asking.
export interface QuickPreview {
  readable: boolean;
  amount: number | null;
  type: "expense" | "income" | "transfer" | null;
  description: string | null;
  occurred_at: string | null;
  category: Category | null;
  account: AccountBrief | null;
  dest_account?: AccountBrief | null;
  fee?: number;
  fee_deducted?: boolean;
  error?: string | null;
}

export type GoalKind = "tabungan" | "sisihan";

// Every number below the first block is the server's (M18, pages.md 6.4): the web only prints it.
export interface SavingGoal {
  id: number;
  name: string;
  target_amount: number;
  saved_amount: number;
  target_date: string | null;
  account_id: number | null;
  pct: number;
  achieved: boolean;
  kind: GoalKind;
  priority: 1 | 2 | 3; // 1 tinggi, 2 sedang, 3 rendah
  icon: string | null; // an emoji
  reserve_in_safe: boolean;
  remaining: number;
  periods_left: number | null;
  need_per_period: number | null;
  pace: number | null;
  eta_period: string | null;
  eta_label: string | null; // "Maret 2027"
  deposited_this_period: number;
}

// One line of a goal's history; a negative amount is a withdrawal ("Tarik").
export interface GoalDeposit {
  id: number;
  amount: number;
  occurred_at: string;
  transaction_id: number | null;
}

// `total`, `total_in`, `total_out` and `net` cover every row the filter matches, not just this
// page; the server adds them up (the web does no money maths).
export interface TransactionList {
  items: Transaction[];
  total: number;
  limit: number;
  offset: number;
  total_in: number;
  total_out: number;
  net: number;
}

// One kept old version of a transaction (D-27), newest first from the API.
export interface Revision {
  id: number;
  action: "update" | "delete";
  changed_at: string;
  source: string;
  old: {
    amount: number | null;
    type: string | null;
    category_id: number | null;
    account_id: number | null;
    dest_account_id: number | null;
    description: string | null;
    note: string | null;
    occurred_at: string | null;
  };
}

// One line of Catat banyak after the server has read it (same fields as QuickPreview).
export interface BatchPreviewItem extends QuickPreview {
  line: string;
}

export type CompareMode = "prev" | "avg3" | "avg6" | "last_year";
export type TrendGranularity = "day" | "week" | "month" | "year";
export type InsightKind = "warning" | "unusual" | "rising" | "bill" | "good";

export interface CategorySlice {
  category_id: number | null;
  name: string;
  total: number;
  share_pct: number;
  baseline: number | null;
  delta_pct: number | null;
}

// `start` / `end` (YYYY-MM-DD, local) are the first and last day of the cycle behind a
// period label `month` (D-32). The web prints them; it never works them out.
export interface Summary {
  month: string;
  start: string;
  end: string;
  total_expense: number;
  total_income: number;
  net: number;
  savings_rate: number | null;
  count: number;
  fixed_expense: number;
  flexible_expense: number;
  fixed_pct: number;
  flexible_pct: number;
  compare_mode: CompareMode;
  baseline_periods: number;
  same_day_cutoff: number | null;
  baseline_expense: number | null;
  baseline_income: number | null;
  baseline_net: number | null;
  baseline_savings_rate: number | null;
  expense_delta_pct: number | null;
  income_delta_pct: number | null;
  per_category: CategorySlice[];
  income_per_category?: CategorySlice[];
}

export interface TrendPoint {
  month: string;
  label: string;
  start: string;
  end: string;
  expense: number;
  income: number;
}

export interface Trend {
  points: TrendPoint[];
}

export interface Comparison {
  month: string;
  prev_month: string;
  start: string;
  end: string;
  prev_start: string;
  prev_end: string;
  total_expense: number;
  prev_total_expense: number;
  pct: number | null;
  up: boolean;
  driver_category: string | null;
  driver_delta: number | null;
}

export interface HeatmapDay {
  date: string;
  total: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface Heatmap {
  month: string;
  start: string;
  end: string;
  first_weekday: number; // 0=Senin .. 6=Minggu, of `start`
  reference_daily: number;
  reference_source: "budget" | "usual" | "none";
  thresholds: [number, number, number];
  days: HeatmapDay[]; // every day of the cycle, in order
}

export interface CategoryMatrix {
  periods: { month: string; label: string; start: string; end: string }[];
  periods_with_data: number;
  thresholds: [number, number, number];
  rows: {
    category_id: number | null;
    name: string;
    total: number;
    cells: { month: string; amount: number; level: 0 | 1 | 2 | 3 | 4 }[];
  }[];
  totals: { month: string; total: number }[];
}

export interface CashflowPoint {
  month: string;
  label: string;
  start: string;
  end: string;
  income: number;
  expense: number;
  net: number;
  savings_rate: number | null;
  net_worth: number;
}

export interface Cashflow {
  periods_with_data: number;
  points: CashflowPoint[];
}

export interface UnusualTx {
  transaction_id: number;
  occurred_at: string;
  description: string | null;
  category_id: number;
  category_name: string;
  account_name: string | null;
  amount: number;
  category_median: number;
  ratio_tenths: number;
}

export interface RisingCategory {
  category_id: number;
  name: string;
  spent: number;
  usual: number;
  delta: number;
  pct: number;
}

export interface Patterns {
  month: string;
  start: string;
  end: string;
  weekday: number[];
  cycle_day: number[];
  small: { threshold: number; count: number; expense: number; share_pct: number; total_count: number };
  unusual: UnusualTx[];
  unusual_periods_used: number;
  rising_categories: RisingCategory[];
  new_subscriptions: { id: number; description: string | null; amount: number; frequency: string }[];
  active_subscriptions_count: number;
}

export interface YearReport {
  year: number;
  start: string;
  end: string;
  periods_with_data: number;
  total_income: number;
  total_expense: number;
  net: number;
  savings_rate: number | null;
  busiest_period: { month: string; label: string; expense: number } | null;
  months: {
    month: string;
    label: string;
    start: string;
    end: string;
    income: number;
    expense: number;
    net: number;
    season_note: string | null;
  }[];
  per_category: { category_id: number | null; name: string; total: number; share_pct: number }[];
}

export interface InsightItem {
  kind: InsightKind;
  text: string;
  highlight: string;
  target: string;
  icon: string;
}

export interface Insights {
  period: string;
  periods_used: number;
  items: InsightItem[];
}

export interface MerchantStat {
  merchant: string;
  total: number;
  count: number;
}

export interface TopMerchants {
  month: string;
  start: string;
  end: string;
  merchants: MerchantStat[];
}

export interface CategoryBudget {
  category_id: number;
  name: string;
  budget: number;
  spent: number;
  remaining: number;
  pct: number;
  status: "ok" | "warn" | "over";
  exhaust_day: number | null;
}

export interface BudgetOverview {
  period: string;
  total_budget: number | null;
  total_budget_explicit: boolean;
  total_spent: number;
  total_remaining: number | null;
  safe_to_spend: number | null;
  days_left: number;
  day_today: number;
  days_in_month: number;
  exhaust_day: number | null;
  unbudgeted_spent: number;
  reserved_recurring: number;
  avg_daily_spend: number | null;
  projected_month_total: number | null;
  categories: CategoryBudget[];
}

export type Frequency = "weekly" | "monthly" | "yearly" | "interval";

export interface Recurring {
  id: number;
  amount: number;
  type: "expense" | "income";
  category_id: number | null;
  account_id: number | null;
  description: string | null;
  frequency: Frequency;
  weekday: number | null; // 0 = Senin .. 6 = Minggu, weekly only
  month: number | null; // 1..12, yearly only
  interval_days: number | null; // 1..365, interval only (e.g. 28)
  day_of_month: number | null; // 1..28, monthly and yearly
  ends_after: number | null;
  end_date: string | null;
  active: boolean;
  next_run: string;
  last_run: string | null;
  runs_done: number;
  is_installment: boolean;
  payments_total: number | null;
  payments_left: number | null;
  remaining_amount: number | null; // what is still to pay, from the server
}

export interface UpcomingBill {
  date: string;
  recurring_id: number;
  description: string | null;
  amount: number;
  type: "expense" | "income";
  category_id: number | null;
  account_id: number | null;
  installment: string | null; // "ke-3 dari 12"
}

export interface OCRResult {
  receipt_id: number;
  ocr_status: string;
  merchant: string | null;
  confidence: number;
  items: { name: string; qty: number | null; price: number | null }[];
  draft: {
    amount: number | null;
    type: TxType;
    category_id: number | null;
    category_name: string | null;
    description: string | null;
    occurred_at: string;
  } | null;
}

export interface Cycle {
  cycle_start_day: number; // 1 = calendar month
  current_period: string; // label of the cycle that holds today
  start: string;
  end: string;
}

// --- Rencana (M18). The workspace, the close, the forecast and the emergency fund are the
// server's numbers; nothing below is added or divided in the browser. ---

export type PlanStatus = "ok" | "warn" | "over" | "none";
export type IncomeSource = "categories" | "period" | "default" | "usual" | "none";

export interface PlanGoal {
  goal_id: number;
  name: string;
  kind: GoalKind;
  need: number;
  deposited: number;
}

export interface WorkspaceRow {
  category_id: number;
  name: string;
  icon: string | null;
  color?: string | null;
  usual: number;
  previous: number;
  spent: number;
  plan: number; // the effective budget plus rollover
  plan_source: "override" | "default" | "none";
  base: number | null; // the typed limit, without rollover
  default: number | null; // the "seterusnya" value, also under an override
  rollover: boolean;
  rollover_amount: number;
  left: number | null; // may be negative; null without a plan
  status: PlanStatus;
}

export interface IncomeWorkspaceRow {
  category_id: number;
  name: string;
  icon: string | null;
  color?: string | null;
  received: number;
  plan: number;
  plan_source: "override" | "default" | "none";
  base: number | null;
  default: number | null;
}

export interface Workspace {
  period: string;
  label: string;
  start: string;
  end: string;
  next_period: string;
  expected_income: number;
  expected_income_source: IncomeSource;
  total_plan: number;
  goals_need: number;
  goals: PlanGoal[];
  unallocated: number; // may be negative
  safe_per_day: number | null;
  usual_periods: number; // 0..3
  rows: WorkspaceRow[];
  income_rows: IncomeWorkspaceRow[];
  income_total: { plan: number; received: number };
  unbudgeted: { spent: number };
  total: { usual: number; previous: number; spent: number; plan: number; left: number };
}

export interface PeriodClose {
  period: string;
  label: string;
  start: string;
  end: string;
  income: { expected: number; expected_source: IncomeSource; actual: number };
  expense: { plan: number; actual: number };
  rows: { category_id: number; name: string; plan: number | null; actual: number; diff: number | null }[]; // null: no plan
  unbudgeted_actual: number;
  goals: PlanGoal[];
  highlights: InsightItem[];
}

export interface ForecastEvent {
  description: string | null;
  amount: number;
  type: "expense" | "income";
}

export interface Forecast {
  start_balance: number;
  flexible_per_day: number;
  periods_used: number;
  has_recurring_income: boolean;
  past: { date: string; balance: number }[]; // 30 days up to today
  points: { date: string; balance: number; events: ForecastEvent[] }[]; // tomorrow onwards
  first_below_zero: string | null;
  next_income: string | null;
}

export interface Emergency {
  balance: number;
  usual_monthly_expense: number;
  periods_used: number;
  months_tenths: number | null; // 23 = "2,3 bulan"
}

export interface NotificationItem {
  id: number;
  kind: string;
  title: string;
  target: string | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationList {
  unread: number;
  items: NotificationItem[];
}

export interface SessionInfo {
  id: string;
  created_at: string;
  expires_at: string;
  user_agent: string | null;
  current: boolean;
}
