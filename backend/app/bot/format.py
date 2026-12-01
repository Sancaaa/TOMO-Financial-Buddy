import html
from datetime import datetime

from app.services.budget import BudgetOverview
from app.services.money import month_label, percent, rupiah
from app.services.summary import PeriodSummary, SpendingComparison

_MONTHS_ID = ("", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des")

BOT_COMMANDS = [
    {"command": "hariini", "description": "Ringkasan & daftar transaksi hari ini"},
    {"command": "minggu", "description": "Ringkasan 7 hari terakhir"},
    {"command": "bulan", "description": "Ringkasan periode ini"},
    {"command": "budget", "description": "Sisa budget per kategori"},
    {"command": "saldo", "description": "Saldo semua akun"},
    {"command": "undo", "description": "Hapus transaksi terakhir"},
    {"command": "help", "description": "Cara pakai TOMO"},
]


def esc(text: str | None) -> str:
    return html.escape(text or "")


def tanggal_id(dt: datetime) -> str:
    return f"{dt.day} {_MONTHS_ID[dt.month]} {dt.year}"


def remaining_phrase(spent: int, budget: int) -> str:
    if spent > budget:
        return f"lewat {rupiah(spent - budget)}"
    return f"sisa {rupiah(budget - spent)}"


def category_budget_line(ov: BudgetOverview, category_id: int | None) -> str | None:
    """One-line remaining budget status for the category just spent in (or total fallback)."""
    cat = next((c for c in ov.categories if c.category_id == category_id), None) if category_id is not None else None
    if cat is not None:
        name = esc(cat.name)
        if cat.budget > 0:
            if cat.spent > cat.budget:
                return f"🔴 Budget {name} lewat <b>{rupiah(cat.spent - cat.budget)}</b> ({rupiah(cat.spent)} / {rupiah(cat.budget)})"
            if cat.spent == cat.budget:
                return f"🔴 Budget {name} pas habis ({rupiah(cat.spent)} / {rupiah(cat.budget)})"
            return f"📊 Sisa budget {name}: <b>{rupiah(cat.remaining)}</b> ({rupiah(cat.spent)} / {rupiah(cat.budget)})"
        return f"📊 {name} periode ini: {rupiah(cat.spent)}" if cat.spent > 0 else None
    if ov.total_budget is not None:
        icon = "🔴" if ov.total_spent > ov.total_budget else "📊"
        return f"{icon} Budget total {remaining_phrase(ov.total_spent, ov.total_budget)} ({rupiah(ov.total_spent)} / {rupiah(ov.total_budget)})"
    return None


def tx_confirmation(
    tx,
    now: datetime,
    *,
    header: str,
    budget_line: str | None = None,
    alerts: list[str] | None = None,
) -> str:
    acc = tx.account.name if tx.account else None
    dst = tx.dest_account.name if tx.dest_account else None
    dt = tx.occurred_at.astimezone(now.tzinfo)
    if tx.type == "transfer":
        lines = [header, f"🔄 <b>{rupiah(tx.amount)}</b> — {esc(acc or '?')} → {esc(dst or '?')}"]
        if tx.description:
            lines.append(f"📝 {esc(tx.description)}")
        if dt.date() != now.date():
            lines.append(f"🗓 {tanggal_id(dt)}")
        return "\n".join(lines)

    kind = tx.category.name if tx.category else ("Pemasukan" if tx.type == "income" else "Lainnya")
    head = "➕" if tx.type == "income" else "🧾"
    desc = f" · {esc(tx.description)}" if tx.description else ""
    lines = [header, f"{head} <b>{rupiah(tx.amount)}</b> — {esc(kind)}{desc}"]
    meta = [p for p in (f"💳 {esc(acc)}" if acc else None, f"🗓 {tanggal_id(dt)}" if dt.date() != now.date() else None) if p]
    if meta:
        lines.append(" · ".join(meta))
    if tx.note:
        lines.append(f"📝 {esc(tx.note)}")
    if tx.amount < 100:
        lines.append(f"⚠️ Nominal {rupiah(tx.amount)} — lupa 'k'? Edit chat ini untuk ubah.")
    if budget_line:
        lines.append(budget_line)
    if alerts:
        lines.extend(["", *(esc(a) for a in alerts)])
    return "\n".join(lines)


def multi_confirmation(
    txs: list, *, edited: bool = False, budget_lines: list[str] | None = None, alerts: list[str] | None = None
) -> str:
    total = sum(t.amount for t in txs if t.type == "expense")
    title = f"✏️ Diperbarui ({len(txs)} transaksi)" if edited else (
        f"✅ {len(txs)} transaksi tercatat" + (f" ({rupiah(total)})" if total else "")
    )
    lines = [title]
    for t in txs:
        acc = t.account.name if t.account else None
        if t.type == "transfer":
            dst = t.dest_account.name if t.dest_account else "?"
            lines.append(f"• 🔄 {rupiah(t.amount)} — {esc(acc or '?')} → {esc(dst)}")
        else:
            sign = "+" if t.type == "income" else ""
            cat = esc(t.category.name if t.category else ("Pemasukan" if t.type == "income" else "Lainnya"))
            desc = f" · {esc(t.description)}" if t.description else ""
            acc_s = f" ({esc(acc)})" if acc else ""
            lines.append(f"• {sign}{rupiah(t.amount)} — {cat}{desc}{acc_s}")
    if any(t.type != "transfer" and t.amount < 100 for t in txs):
        lines.append("⚠️ Ada nominal di bawah Rp100 — lupa 'k'? Edit chat ini untuk ubah.")
    if budget_lines:
        lines.extend(["", *budget_lines])
    if alerts:
        lines.extend(["", *(esc(a) for a in alerts)])
    return "\n".join(lines)


def confirm_keyboard(tx_id: int, *, is_transfer: bool = False) -> dict:
    if is_transfer:
        return {"inline_keyboard": [[{"text": "🗑 Hapus", "callback_data": f"del:{tx_id}"}]]}
    return {"inline_keyboard": [[
        {"text": "✏️ Kategori", "callback_data": f"pc:{tx_id}"},
        {"text": "💳 Akun", "callback_data": f"pa:{tx_id}"},
        {"text": "🗑 Hapus", "callback_data": f"del:{tx_id}"},
    ]]}


def multi_keyboard(source_msg_id: int) -> dict:
    return {"inline_keyboard": [[{"text": "🗑 Hapus semua", "callback_data": f"delm:{source_msg_id}"}]]}


def picker_keyboard(tx_id: int, prefix: str, items, cols: int) -> dict:
    btns = [{"text": it.name, "callback_data": f"{prefix}:{tx_id}:{it.id}"} for it in items]
    rows = [btns[i : i + cols] for i in range(0, len(btns), cols)]
    rows.append([{"text": "← Kembali", "callback_data": f"bk:{tx_id}"}])
    return {"inline_keyboard": rows}


def today_summary_text(now: datetime, s: PeriodSummary, txs: list) -> str:
    cnt = f" ({s.count} transaksi)" if s.count else ""
    lines = [f"📊 <b>Hari ini ({tanggal_id(now)})</b>", f"Pengeluaran: <b>{rupiah(s.total_expense)}</b>{cnt}"]
    if s.total_income > 0:
        lines.append(f"Pemasukan: {rupiah(s.total_income)}")
    if txs:
        lines.append("")
        for t in txs[:15]:
            acc = f" ({esc(t.account.name)})" if t.account else ""
            if t.type == "transfer":
                dst = esc(t.dest_account.name) if t.dest_account else "?"
                lines.append(f"• 🔄 {rupiah(t.amount)} · {esc(t.account.name if t.account else '?')} → {dst}")
            else:
                sign = "+" if t.type == "income" else ""
                label = esc(t.description or (t.category.name if t.category else "Lainnya"))
                lines.append(f"• {sign}{rupiah(t.amount)} · {label}{acc}")
        if len(txs) > 15:
            lines.append(f"<i>… dan {len(txs) - 15} transaksi lainnya</i>")
    elif s.count == 0:
        lines.append("Belum ada transaksi hari ini.")
    if s.per_category:
        lines.extend(["", "Per kategori:", *(f"• {esc(c.name)}: {rupiah(c.total)}" for c in s.per_category[:6])])
    return "\n".join(lines)


def summary_text(title: str, s: PeriodSummary) -> str:
    lines = [f"📊 <b>{esc(title)}</b>", f"Pengeluaran: <b>{rupiah(s.total_expense)}</b>"]
    if s.total_income > 0:
        lines.append(f"Pemasukan: {rupiah(s.total_income)}")
    if s.per_category:
        lines.extend(["", *(f"• {esc(c.name)}: {rupiah(c.total)}" for c in s.per_category[:6])])
    if s.count == 0:
        lines.append("Belum ada transaksi di periode ini.")
    return "\n".join(lines)


def comparison_line(cmp: SpendingComparison, label: str = "bulan lalu") -> str | None:
    if cmp.pct is None:
        return None
    arah, emoji = ("lebih boros", "📈") if cmp.up else ("lebih hemat", "📉")
    driver = f", terutama di {esc(cmp.driver_category)}" if cmp.driver_category else ""
    return f"{emoji} {abs(cmp.pct)}% {arah} dari {label}{driver}."


def budget_text(ov: BudgetOverview) -> str:
    emoji = {"ok": "🟢", "warn": "🟡", "over": "🔴"}
    lines = [f"📊 <b>Budget {month_label(ov.period)}</b>"]
    if ov.total_budget is not None:
        pct = percent(ov.total_spent, ov.total_budget)
        head = f"Sisa total: <b>{rupiah(ov.total_budget - ov.total_spent)}</b>" if ov.total_spent <= ov.total_budget else f"Lewat total: <b>{rupiah(ov.total_spent - ov.total_budget)}</b>"
        lines.append(f"{head} ({rupiah(ov.total_spent)} / {rupiah(ov.total_budget)} · {pct}% · {ov.days_left} hari lagi)")
        if ov.exhaust_day is not None:
            lines.append(f"⏳ Dengan laju ini, habis ~tgl {ov.exhaust_day}")
        reserves = [p for p in (
            f"{rupiah(ov.reserved_recurring)} tagihan rutin" if ov.reserved_recurring > 0 else None,
            f"{rupiah(ov.reserved_goals)} dana sisihan" if ov.reserved_goals > 0 else None,
        ) if p]
        if reserves:
            lines.append("💡 Disisihkan: " + " · ".join(reserves))
    elif ov.projected_month_total and ov.projected_month_total > 0:
        lines.append(f"Proyeksi akhir periode: <b>{rupiah(ov.projected_month_total)}</b>")
        if ov.avg_daily_spend is not None:
            lines.append(f"Rata-rata {rupiah(ov.avg_daily_spend)}/hari")

    budgeted = [c for c in ov.categories if c.budget > 0]
    if budgeted:
        lines.append("")
        for c in budgeted:
            extra = f" · habis ~tgl {c.exhaust_day}" if c.exhaust_day else ""
            lines.append(f"{emoji.get(c.status, '🟢')} {esc(c.name)}: {remaining_phrase(c.spent, c.budget)} ({rupiah(c.spent)} / {rupiah(c.budget)} · {c.pct}%){extra}")
        if not ov.total_budget_explicit and ov.unbudgeted_spent > 0:
            lines.append(f"+ {rupiah(ov.unbudgeted_spent)} di kategori tanpa budget")
    if ov.total_budget is None and not budgeted:
        lines.append("Belum ada budget. Atur di web → menu <b>Rencana</b>.")
    return "\n".join(lines)


def saldo_text(pairs: list[tuple[str, int]]) -> str:
    if not pairs:
        return "💰 Belum ada akun aktif. Tambahkan di web → menu <b>Akun</b>."
    total = sum(b for _, b in pairs)
    return "\n".join(["💰 <b>Saldo saat ini</b>", f"Total: <b>{rupiah(total)}</b>", "", *(f"• {esc(n)}: {rupiah(b)}" for n, b in pairs)])


HELP_TEXT = (
    "🍅 <b>TOMO</b> — catat cepat & rekap keuangan\n\n"
    "<b>Catat langsung:</b>\n"
    "• <code>kopi fore 28k qris</code> · <code>makan 25rb card</code>\n"
    "• <code>kemarin nasi padang 30k cash</code> · <code>+250k reimburse bca</code>\n"
    "• <code>tf bca qris 200k</code> · <code>tarik tunai 300k bca</code>\n"
    "• Kirim beberapa baris sekaligus untuk catat banyak\n"
    "• Typo? <b>Edit chat-nya langsung</b> — otomatis ter-update\n\n"
    "<b>Struk & Split bill 📸:</b>\n"
    "• Kirim foto struk (caption opsional, mis. <code>qris</code> / <code>aku ayam + es teh</code> / <code>buletin 55k</code>)\n"
    "• Atau <b>reply</b> balasan struk untuk split bill / ubah akun / pembulatan\n\n"
    "<b>Rekap:</b>\n"
    "/hariini · /minggu · /bulan · /budget · /saldo · /undo · /help"
)
