import { dateTimeLabel, rupiah } from "./format";
import type { Account, Category, Revision } from "./types";

// "Diubah 28 Nov 14.02 lewat web — sebelumnya Rp15.000 · Makan · Tunai · kopi pagi".
// The revision keeps the OLD version of the row (D-27), so the sentence says what it was.
// Names are looked up in the lists the page already has; a category or account that has been
// deleted since is called by that.

const SOURCE: Record<string, string> = { web: "web", telegram: "bot" };

export function describeRevision(rev: Revision, categories: Category[], accounts: Account[]): string {
  const o = rev.old;
  const parts: string[] = [];
  if (o.amount !== null) parts.push(rupiah(o.amount));
  if (o.type !== "transfer") {
    if (o.category_id === null) parts.push("tanpa kategori");
    else parts.push(categories.find((c) => c.id === o.category_id)?.name ?? "kategori yang sudah dihapus");
  }
  if (o.account_id !== null) {
    const from = accounts.find((a) => a.id === o.account_id)?.name ?? "akun yang sudah dihapus";
    const to =
      o.type === "transfer" && o.dest_account_id !== null
        ? " → " + (accounts.find((a) => a.id === o.dest_account_id)?.name ?? "akun yang sudah dihapus")
        : "";
    parts.push(from + to);
  }
  if (o.description) parts.push(o.description);
  if (o.note) parts.push(`catatan: ${o.note}`);

  const verb = rev.action === "delete" ? "Dihapus" : "Diubah";
  const via = SOURCE[rev.source] ?? rev.source;
  const head = `${verb} ${dateTimeLabel(rev.changed_at)} lewat ${via}`;
  return parts.length ? `${head} — sebelumnya ${parts.join(" · ")}` : head;
}
