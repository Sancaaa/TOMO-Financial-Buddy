import { describe, expect, it } from "vitest";
import { restorable, toCreateItem, undoGroups } from "./bulkUndo";

const rows = [
  { id: 1, category_id: 5, account_id: 1 },
  { id: 2, category_id: null, account_id: 2 },
  { id: 3, category_id: 5, account_id: 1 },
  { id: 4, category_id: 7, account_id: null },
];

describe("undoGroups", () => {
  it("groups ids by distinct old category, null included", () => {
    expect(undoGroups(rows, "category_id")).toEqual([
      { value: 5, ids: [1, 3] },
      { value: null, ids: [2] },
      { value: 7, ids: [4] },
    ]);
  });
  it("groups by old account", () => {
    expect(undoGroups(rows, "account_id")).toEqual([
      { value: 1, ids: [1, 3] },
      { value: 2, ids: [2] },
      { value: null, ids: [4] },
    ]);
  });
  it("an empty selection has no groups", () => {
    expect(undoGroups([], "category_id")).toEqual([]);
  });
});

describe("restorable", () => {
  it("a category can always go back to none", () => {
    expect(restorable(undoGroups(rows, "category_id"), "category_id")).toBe(true);
  });
  it("an account cannot go back to none", () => {
    expect(restorable(undoGroups(rows, "account_id"), "account_id")).toBe(false);
    expect(restorable(undoGroups(rows.slice(0, 3), "account_id"), "account_id")).toBe(true);
  });
});

describe("toCreateItem", () => {
  it("carries every field, source and receipt included, and nothing else", () => {
    const tx = {
      id: 9, amount: 15000, type: "expense", category_id: 1, account_id: 2, dest_account_id: null,
      description: "kopi", note: "titip", occurred_at: "2026-11-28T05:00:00+08:00", source: "ocr", receipt_id: 4,
      created_at: "x",
    };
    expect(toCreateItem(tx)).toEqual({
      amount: 15000, type: "expense", category_id: 1, account_id: 2, dest_account_id: null,
      description: "kopi", note: "titip", occurred_at: "2026-11-28T05:00:00+08:00", source: "ocr", receipt_id: 4,
    });
  });
});
