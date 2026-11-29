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

// One period of an account's spending (the same six cycles for every account).
export interface AccountTrendEntry {
  month: string;
  label: string;
  expense: number;
}

// One account in GET /accounts/overview. Every number is the server's (D-48): the web only draws.
export interface AccountOverviewItem {
  id: number;
  name: string;
  type: Account["type"];
  archived: boolean;
  balance: number;
  income: number;
  expense: number;
  net: number;
  share_pct: number;
  burn_per_day: number;
  net_burn_per_day: number;
  days_left: number | null;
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
  total_in: number;
  total_out: number;
  net: number;
  periods_with_data: number;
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
  type: "expense" | "income" | null;
  description: string | null;
  occurred_at: string | null;
  category: Category | null;
  account: AccountBrief | null;
}

export interface SavingGoal {
  id: number;
  name: string;
  target_amount: number;
  saved_amount: number;
  target_date: string | null;
  account_id: number | null;
  pct: number;
  achieved: boolean;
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

// `start` / `end` (YYYY-MM-DD, local) are the first and last day of the cycle behind a
// period label `month` (D-32). The web prints them; it never works them out.
export interface Summary {
  month: string;
  start: string;
  end: string;
  total_expense: number;
  total_income: number;
  count: number;
  per_category: { name: string; total: number }[];
}

export interface Trend {
  points: { month: string; start: string; end: string; expense: number; income: number }[];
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

export interface Heatmap {
  month: string;
  start: string;
  end: string;
  first_weekday: number; // 0=Senin .. 6=Minggu, of `start`
  days: { date: string; total: number }[]; // every day of the cycle, in order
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

export interface Recurring {
  id: number;
  amount: number;
  type: "expense" | "income";
  category_id: number | null;
  account_id: number | null;
  description: string | null;
  day_of_month: number;
  active: boolean;
  next_run: string;
  last_run: string | null;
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
