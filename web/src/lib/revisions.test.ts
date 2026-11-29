import { describe, expect, it } from "vitest";
import { describeRevision } from "./revisions";
import type { Account, Category, Revision } from "./types";

const cats = [{ id: 1, name: "Makan" }] as Category[];
const accs = [
  { id: 2, name: "Tunai" },
  { id: 3, name: "GoPay" },
] as Account[];

const base = (over: Partial<Revision["old"]>, action: Revision["action"] = "update"): Revision => ({
  id: 1,
  action,
  // with an explicit offset, so the test does not depend on the machine's time zone for the date part
  changed_at: "2026-11-28T14:02:00+00:00",
  source: "web",
  old: {
    amount: 15000, type: "expense", category_id: 1, account_id: 2, dest_account_id: null,
    description: "kopi", note: null, occurred_at: "2026-11-28T05:00:00",
    ...over,
  },
});

describe("describeRevision", () => {
  it("says what the row was before an edit", () => {
    const text = describeRevision(base({}), cats, accs);
    expect(text).toMatch(/^Diubah 2\d Nov \d\d\.\d\d lewat web — sebelumnya Rp15\.000 · Makan · Tunai · kopi$/);
  });
  it("marks a delete and names the bot", () => {
    const r = { ...base({}, "delete"), source: "telegram" };
    expect(describeRevision(r, cats, accs)).toMatch(/^Dihapus .* lewat bot — sebelumnya/);
  });
  it("handles no category, a deleted account and a note", () => {
    const text = describeRevision(base({ category_id: null, account_id: 99, description: null, note: "titip" }), cats, accs);
    expect(text).toContain("tanpa kategori · akun yang sudah dihapus · catatan: titip");
  });
  it("shows both sides of a transfer", () => {
    const text = describeRevision(base({ type: "transfer", category_id: null, dest_account_id: 3 }), cats, accs);
    expect(text).toContain("Tunai → GoPay");
    expect(text).not.toContain("tanpa kategori");
  });
});
