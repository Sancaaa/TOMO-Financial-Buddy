import type { ReactNode } from "react";

// Page title (DESIGN.md: H1 28/34) with controls on the right. No eyebrow line above the
// title: DESIGN.md section 13 forbids all-caps letter-spaced eyebrows.
export function PageHead({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <header className="pagehead">
      <h1>{title}</h1>
      {right && <div className="pagehead-right">{right}</div>}
    </header>
  );
}
