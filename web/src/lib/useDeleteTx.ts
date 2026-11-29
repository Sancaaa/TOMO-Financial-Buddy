import { useToast } from "../components/Toast";
import { useCreateTransaction, useDeleteTransaction } from "./queries";
import type { Transaction } from "./types";

/**
 * Delete a transaction and offer "Urungkan" for 5 seconds (DESIGN.md section 11).
 * There is no restore endpoint, so undo posts the same row again: same amount, type, category,
 * account, description, note, date and source. It gets a new id and creation time, and a receipt
 * link or the raw text of the original is not carried over (D-43). The deleted version stays
 * in `transaction_revisions` either way (D-27).
 */
export function useDeleteTx() {
  const del = useDeleteTransaction();
  const create = useCreateTransaction();
  const toast = useToast();

  return async (tx: Transaction) => {
    await del.mutateAsync(tx.id);
    toast({
      message: "Transaksi dihapus",
      actions: [
        {
          label: "Urungkan",
          onClick: () =>
            create.mutate({
              type: tx.type,
              amount: tx.amount,
              category_id: tx.category_id,
              account_id: tx.account_id,
              dest_account_id: tx.dest_account_id,
              description: tx.description,
              note: tx.note,
              occurred_at: tx.occurred_at,
              source: tx.source,
            }),
        },
      ],
    });
  };
}
