export interface User {
  id: number;
  username: string;
  display_name: string;
  role: 'admin' | 'member';
  created_at?: string;
}

export type AccountType =
  | 'checking'
  | 'savings'
  | 'cash'
  | 'credit'
  | 'investment'
  | 'loan'
  | 'asset';

export type FlagColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple';

export const FLAG_COLORS: Array<{
  id: FlagColor;
  label: string;
  dotClass: string;
  textClass: string;
  bgClass: string;
}> = [
  { id: 'red', label: 'Red', dotClass: 'bg-rose-500', textClass: 'text-rose-500', bgClass: 'bg-rose-500/15' },
  { id: 'orange', label: 'Orange', dotClass: 'bg-orange-500', textClass: 'text-orange-500', bgClass: 'bg-orange-500/15' },
  { id: 'yellow', label: 'Yellow', dotClass: 'bg-amber-400', textClass: 'text-amber-500', bgClass: 'bg-amber-500/15' },
  { id: 'green', label: 'Green', dotClass: 'bg-emerald-500', textClass: 'text-emerald-500', bgClass: 'bg-emerald-500/15' },
  { id: 'blue', label: 'Blue', dotClass: 'bg-blue-500', textClass: 'text-blue-500', bgClass: 'bg-blue-500/15' },
  { id: 'purple', label: 'Purple', dotClass: 'bg-violet-500', textClass: 'text-violet-500', bgClass: 'bg-violet-500/15' },
];

export type TargetMode = 'monthly_set_aside' | 'monthly_refill' | 'balance_by_date';

export interface PayeeRule {
  id: number;
  match_type: 'contains' | 'starts_with' | 'exact';
  pattern: string;
  rename_to: string;
  category_id: number | null;
  is_income: number;
  priority: number;
  category_name?: string | null;
  group_name?: string | null;
}

export interface TransactionAttachment {
  id: number;
  transaction_id: number;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

export interface CreditCardPaymentItem {
  account_id: number;
  name: string;
  logo_domain?: string;
  balance: number;
  budgeted: number;
  funded_spending: number;
  payments: number;
  available_for_payment: number;
  shortfall: number;
}

export interface PayeeInfo {
  id: number;
  name: string;
  payee: string;
  logo_domain?: string;
  default_category_id: number | null;
  default_is_income: number;
  default_category_name: string | null;
  default_group_name: string | null;
  last_date: string | null;
  use_count: number;
  scheduled_count: number;
  last_category_id: number | null;
  last_is_income: number | null;
}

export interface Account {
  id: number;
  name: string;
  type: AccountType;
  on_budget: number;
  closed: number;
  sort_order: number;
  notes: string;
  logo_domain?: string;
  balance: number;
  cleared_balance: number;
  uncleared_balance: number;
  reconciled_balance: number;
  sparkline?: number[];
}

export interface Category {
  id: number;
  group_id: number;
  name: string;
  sort_order: number;
  archived?: number;
  target_amount?: number;
  target_type?: TargetMode;
  target_month?: string;
  rollover?: number;
  notes?: string;
}

export interface CategoryGroup {
  id: number;
  name: string;
  budget_mode: 'category' | 'group';
  sort_order: number;
  archived?: number;
  target_amount?: number;
  target_type?: TargetMode;
  target_month?: string;
  rollover?: number;
  notes?: string;
  categories: Category[];
}

export interface BudgetCategoryItem {
  id: number;
  group_id: number;
  name: string;
  sort_order: number;
  target_amount: number;
  target_type: TargetMode;
  target_month: string;
  monthly_target_needed: number;
  rollover: number;
  notes: string;
  carryover: number;
  budgeted: number;
  activity: number;
  available: number;
  underfunded: number;
}

export interface BudgetGroupItem {
  id: number;
  name: string;
  budget_mode: 'category' | 'group';
  sort_order: number;
  target_amount: number;
  target_type: TargetMode;
  target_month: string;
  monthly_target_needed: number;
  rollover: number;
  notes: string;
  carryover: number;
  budgeted: number;
  activity: number;
  available: number;
  underfunded: number;
  categories: BudgetCategoryItem[];
}

export interface MonthlyBudgetResponse {
  month: string;
  income: {
    budgeted: number;
    actual: number;
    notes: string;
  };
  summary: {
    budgeted_income: number;
    actual_income: number;
    total_budgeted: number;
    total_activity: number;
    total_underfunded: number;
    left_to_budget: number;
    net_cash_flow: number;
  };
  uncategorized: {
    amount: number;
    count: number;
  };
  cc_payments_enabled: boolean;
  credit_cards: CreditCardPaymentItem[];
  groups: BudgetGroupItem[];
}

export interface TransactionSplit {
  id?: number;
  transaction_id?: number;
  category_id: number | null;
  is_income: number | boolean;
  amount: number;
  memo: string;
  category_name?: string | null;
  group_name?: string | null;
}

export interface Transaction {
  id: number;
  account_id: number;
  date: string;
  payee: string;
  category_id: number | null;
  is_income: number;
  is_split: number;
  amount: number;
  memo: string;
  status: 'uncleared' | 'cleared' | 'reconciled';
  flag: FlagColor | null;
  transfer_account_id: number | null;
  transfer_transaction_id: number | null;
  created_by: number | null;
  account_name?: string;
  account_on_budget?: number;
  account_logo_domain?: string;
  payee_logo_domain?: string | null;
  category_name?: string | null;
  group_name?: string | null;
  transfer_account_name?: string | null;
  created_by_name?: string | null;
  running_balance?: number;
  splits: TransactionSplit[];
  attachments?: TransactionAttachment[];
}

export type ScheduledFrequency =
  | 'once'
  | 'weekly'
  | 'biweekly'
  | 'semimonthly'
  | 'semimonthly_end'
  | 'every_4_weeks'
  | 'monthly'
  | 'quarterly'
  | 'semiannually'
  | 'yearly';

export interface ScheduledTransaction {
  id: number;
  account_id: number;
  next_date: string;
  frequency: ScheduledFrequency;
  payee: string;
  category_id: number | null;
  is_income: number;
  transfer_account_id: number | null;
  amount: number;
  memo: string;
  auto_post: number;
  end_date: string | null;
  active: number;
  account_name?: string;
  payee_logo_domain?: string | null;
  category_name?: string | null;
  transfer_account_name?: string | null;
  is_due: boolean;
}

export interface SpendingReport {
  start: string;
  end: string;
  total_spent: number;
  by_group: Array<{ group_id: number; group_name: string; spent: number }>;
  by_category: Array<{
    category_id: number;
    category_name: string;
    group_id: number;
    group_name: string;
    spent: number;
  }>;
  daily?: Array<{
    date: string;
    spent: number;
    tx_count: number;
  }>;
  heatmap_stats?: {
    total_days: number;
    elapsed_days: number;
    no_spend_days: number;
    longest_no_spend_streak: number;
    current_no_spend_streak: number;
    avg_spend_day: number;
    max_day_date: string | null;
    max_day_spent: number;
  } | null;
}

export interface SpendingPaceReport {
  month: string;
  days_in_month: number;
  comparison_day: number;
  budget_total: number;
  spent_to_date: number;
  baseline_to_date: number;
  baseline_month_end: number;
  pace_delta: number;
  projected_spend: number;
  prior_months_used: number;
  days: Array<{
    day: number;
    date: string;
    actual_daily: number | null;
    actual_cumulative: number | null;
    baseline_cumulative: number;
  }>;
}

export interface TrendsGroupItem {
  group_id: number;
  group_name: string;
  budget_mode: 'category' | 'group';
  target_amount: number;
  monthly: Record<string, number>;
  monthly_budgeted: Record<string, number>;
  total_spent: number;
  avg_spent: number;
  latest_spent: number;
  vs_avg_pct: number | null;
  total_budgeted: number;
  variance: number;
  overspent_months: number;
}

export interface TrendsCategoryItem {
  category_id: number;
  category_name: string;
  group_id: number;
  group_name: string;
  group_budget_mode: 'category' | 'group';
  target_amount: number;
  monthly: Record<string, number>;
  monthly_budgeted: Record<string, number>;
  total_spent: number;
  avg_spent: number;
  latest_spent: number;
  vs_avg_pct: number | null;
  total_budgeted: number;
  variance: number;
  overspent_months: number;
}

export interface SpendingTrendsReport {
  month_list: string[];
  monthly_totals: Array<{
    month: string;
    spent: number;
    budgeted: number;
  }>;
  groups: TrendsGroupItem[];
  categories: TrendsCategoryItem[];
}

export interface PayeesReport {
  start: string;
  end: string;
  total_outflow: number;
  fixed_vs_discretionary: {
    fixed_spent: number;
    discretionary_spent: number;
    fixed_pct: number;
    discretionary_pct: number;
    fixed_tx_count: number;
    discretionary_tx_count: number;
  };
  top_payees: Array<{
    payee: string;
    logo_domain: string | null;
    total_spent: number;
    tx_count: number;
    avg_spent: number;
    share_pct: number;
    is_recurring: boolean;
    top_category_name: string | null;
    last_date: string;
  }>;
}

export interface IncomeVsExpenseReport {
  months: Array<{
    month: string;
    income: number;
    expense: number;
    net: number;
  }>;
}

export interface CashFlowDetailReport {
  month_list: string[];
  months: Array<{
    month: string;
    income: number;
    expense: number;
    net: number;
    savings_rate: number | null;
  }>;
  income_sources: Array<{
    payee: string;
    monthly: Record<string, number>;
    total: number;
    avg: number;
  }>;
  expense_groups: Array<{
    group_id: number;
    group_name: string;
    monthly: Record<string, number>;
    total: number;
    avg: number;
    categories: Array<{
      category_id: number;
      category_name: string;
      monthly: Record<string, number>;
      total: number;
      avg: number;
    }>;
  }>;
  sankey: {
    sankey_month: string;
    total_income: number;
    total_expense: number;
    net_savings: number;
    from_reserves: number;
    inflows: Array<{ name: string; amount: number }>;
    outflows: Array<{ group_id: number; name: string; amount: number }>;
  };
}

export interface NetWorthDriverItem {
  account_id: number;
  name: string;
  type: AccountType;
  logo_domain: string | null;
  on_budget: number;
  start_balance: number;
  end_balance: number;
  delta: number;
}

export interface NetWorthReport {
  months: Array<{
    month: string;
    assets: number;
    debts: number;
    net_worth: number;
    age_of_money?: number | null;
  }>;
  age_of_money?: number | null;
  drivers?: NetWorthDriverItem[];
  buffering?: {
    liquid_cash: number;
    daily_burn_rate: number;
    days_of_buffering: number | null;
  };
}
