import { useToast } from "../components/Toast";
import { restorable, toCreateItem, undoGroups, type UndoGroup } from "./bulkUndo";
import { useBatchCreate, useBulk } from "./queries";
import type { Transaction } from "./types";

type Field = "category_id" | "account_id";

const say = (e: unknown) => (e instanceof Error ? e.message : "Belum berhasil. Coba lagi ya.");

/**
 * Riwayat's multi-select actions (D-47): change category, change account, delete, each as ONE
 * bulk request (all or nothing), then one toast with "Urungkan".
 * The server has no undo, so a copy of the rows is kept before the call:
 *   - undo of a change puts the old values back, one bulk call per distinct old value;
 *   - undo of a delete posts the copies back through /transactions/batch (new ids).
 * Every function throws the server's `detail` when the call fails, so the caller can show it.
 */
export function useBulkTx() {
  const bulk = useBulk();
  const batch = useBatchCreate();
  const toast = useToast();

  async function restore(groups: UndoGroup[], field: Field) {
    try {
      for (const g of groups) {
        await bulk.mutateAsync(
          field === "category_id"
            ? { ids: g.ids, action: "set_category", category_id: g.value }
            : { ids: g.ids, action: "set_account", account_id: g.value as number },
        );
      }
      toast({ message: "Dikembalikan seperti semula" });
    } catch (e) {
      toast({ message: `Belum bisa mengurungkan: ${say(e)}` });
    }
  }

  async function change(rows: Transaction[], field: Field, value: number | null) {
    const ids = rows.map((r) => r.id);
    const groups = undoGroups(rows, field);
    const res = await bulk.mutateAsync(
      field === "category_id"
        ? { ids, action: "set_category", category_id: value }
        : { ids, action: "set_account", account_id: value as number },
    );
    if (res.count === 0) {
      toast({ message: "Tidak ada yang berubah" });
      return;
    }
    toast({
      message: `${res.count} transaksi diubah`,
      // a row that had no account cannot be given "no account" again, so no undo is offered then
      actions: restorable(groups, field) ? [{ label: "Urungkan", onClick: () => void restore(groups, field) }] : [],
    });
  }

  async function remove(rows: Transaction[]) {
    const copies = rows.map(toCreateItem);
    const res = await bulk.mutateAsync({ ids: rows.map((r) => r.id), action: "delete" });
    toast({
      message: `${res.count} transaksi dihapus`,
      actions: [
        {
          label: "Urungkan",
          onClick: () =>
            batch.mutate(copies, {
              onSuccess: () => toast({ message: "Dikembalikan seperti semula" }),
              onError: (e) => toast({ message: `Belum bisa mengurungkan: ${say(e)}` }),
            }),
        },
      ],
    });
  }

  return {
    setCategory: (rows: Transaction[], categoryId: number | null) => change(rows, "category_id", categoryId),
    setAccount: (rows: Transaction[], accountId: number) => change(rows, "account_id", accountId),
    remove,
  };
}
