// "Urungkan" for a bulk change (D-47): the server has no "undo", so the old values are put
// back with the same bulk call, once per distinct old value. Kept as a pure function so the
// grouping is tested; the page only sends what it returns.

export interface UndoGroup {
  /** the value the rows had before; null = no category / no account */
  value: number | null;
  ids: number[];
}

/** Group rows by their old value of `field`, in the order the values first appear. */
export function undoGroups(
  before: { id: number; category_id: number | null; account_id: number | null }[],
  field: "category_id" | "account_id",
): UndoGroup[] {
  const groups: UndoGroup[] = [];
  for (const row of before) {
    const value = row[field];
    const g = groups.find((x) => x.value === value);
    if (g) g.ids.push(row.id);
    else groups.push({ value, ids: [row.id] });
  }
  return groups;
}

/**
 * Can every group be put back? `set_category` takes null (clears the category), but
 * `set_account` needs a real account, so a row that had no account cannot be restored.
 */
export function restorable(groups: UndoGroup[], field: "category_id" | "account_id"): boolean {
  return field === "category_id" || groups.every((g) => g.value !== null);
}

/**
 * The body that puts a deleted row back through POST /transactions/batch: every field the row
 * had, `source` and `receipt_id` included, so a re-created row still says where it came from
 * and keeps its photo. It gets a new id (there is no restore endpoint).
 */
export function toCreateItem(tx: {
  amount: number;
  type: string;
  category_id: number | null;
  account_id: number | null;
  dest_account_id: number | null;
  description: string | null;
  note: string | null;
  occurred_at: string;
  source: string;
  receipt_id: number | null;
}): Record<string, unknown> {
  return {
    amount: tx.amount,
    type: tx.type,
    category_id: tx.category_id,
    account_id: tx.account_id,
    dest_account_id: tx.dest_account_id,
    description: tx.description,
    note: tx.note,
    occurred_at: tx.occurred_at,
    source: tx.source,
    receipt_id: tx.receipt_id,
  };
}
