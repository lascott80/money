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

export interface PayeeInfo {
  id: number;
  name: string;
  payee: string;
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
  balance: number;
  cleared_balance: number;
  uncleared_balance: number;
  reconciled_balance: number;
}

export interface Category {
  id: number;
  group_id: number;
  name: string;
  sort_order: number;
  archived?: number;
  target_amount?: number;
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
  category_name?: string | null;
  group_name?: string | null;
  transfer_account_name?: string | null;
  created_by_name?: string | null;
  running_balance?: number;
  splits: TransactionSplit[];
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
}

export interface IncomeVsExpenseReport {
  months: Array<{
    month: string;
    income: number;
    expense: number;
    net: number;
  }>;
}

export interface NetWorthReport {
  months: Array<{
    month: string;
    assets: number;
    debts: number;
    net_worth: number;
  }>;
}
