import { api } from './api';
import type { Transaction } from './types';

export const transactionDragType = 'application/x-money-transaction';

export function canCategorizeTransaction(transaction: Transaction) {
  return !transaction.is_split &&
    !transaction.transfer_account_id &&
    transaction.payee !== 'Starting Balance' &&
    transaction.payee !== 'Reconciliation Balance Adjustment';
}

export async function updateTransactionCategory(
  transaction: Transaction,
  categoryId: number | null,
  isIncome = false,
) {
  const previous = {
    category_id: transaction.category_id,
    is_income: transaction.is_income === 1,
  };
  if (previous.category_id === categoryId && previous.is_income === isIncome) return null;

  const path = `/api/transactions/${transaction.id}`;
  await api.patch(path, { category_id: categoryId, is_income: isIncome });
  return async () => {
    await api.patch(path, previous);
  };
}
