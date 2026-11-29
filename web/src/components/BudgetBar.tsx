import { rupiah } from "../lib/format";
import type { CategoryBudget } from "../lib/types";

// DESIGN.md section 8: safe < 70%, careful 70-100%, over > 100%. The status always has a text
// too, never colour alone.
const STATUS_COLOR: Record<CategoryBudget["status"], string> = {
  ok: "var(--leaf-500)",
  warn: "var(--honey-500)",
  over: "var(--tomato-500)",
};

const STATUS_TEXT: Record<CategoryBudget["status"], string> = {
  ok: "terpakai",
  warn: "terpakai, mulai menipis",
  over: "terpakai, sudah lewat",
};

export function BudgetBar({
  label,
  spent,
  budget,
  pct,
  status,
  hint,
  statusLabel,
  onClick,
}: {
  label: string;
  spent: number;
  budget: number;
  pct: number;
  status: CategoryBudget["status"];
  hint?: string;
  /** replaces the default wording after the percentage, e.g. "terkumpul" for a saving goal */
  statusLabel?: string;
  onClick?: () => void;
}) {
  return (
    <div
      className="bbar"
      onClick={onClick}
      role={onClick ? "button" : undefined}
      style={onClick ? { cursor: "pointer" } : undefined}
    >
      <div className="top">
        <span className="nm">{label}</span>
        <span className="vl">
          {rupiah(spent)} dari {rupiah(budget)}
        </span>
      </div>
      <div className="track">
        <div className="fill" style={{ width: Math.min(pct, 100) + "%", background: STATUS_COLOR[status] }} />
      </div>
      <span className="bbar-status">{pct}% {statusLabel ?? STATUS_TEXT[status]}</span>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}
