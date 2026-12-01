import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AccountSheet, AdjustSheet } from "../components/AccountSheet";
import { Bars, CategoryDonut, type Slice } from "../components/Charts";
import { ConfirmSheet } from "../components/ConfirmSheet";
import { Icon } from "../components/Icon";
import { LowData } from "../components/LowData";
import { PageHead } from "../components/PageHead";
import { useToast } from "../components/Toast";
import { TxEditSheet } from "../components/TxEditSheet";
import { TxList } from "../components/TxList";
import { accountTypeLabel, riwayatLink } from "../lib/accounts";
import { useAuth } from "../lib/auth";
import { monthShort, rupiah, rupiahSigned } from "../lib/format";
import { usePeriod } from "../lib/period";
import {
  useAccountPattern,
  useAccountsAll,
  useDeleteAccount,
  useSaveAccount,
  useSetDefaultAccount,
  useTransactions,
} from "../lib/queries";
import type { Account, AccountPattern, Transaction } from "../lib/types";

/**
 * Single account detail: large back button + account name on the left, period picker
 * docked right beside notifications, focused summary card, and 2 tabs:
 * Analisis (left, default: 4 clean cards) and Mutasi (right, pure transaction list).
 */
export function AccountDetail() {
  const { id: rawId } = useParams();
  const accId = rawId && /^\d{1,9}$/.test(rawId) ? Number(rawId) : null;
  const { period, currentPeriod } = usePeriod();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<"analisis" | "mutasi">("analisis");
  const pattern = useAccountPattern(accId, period, 25000);
  const all = useAccountsAll();
  const rows = useTransactions(
    { account_id: accId ?? undefined, month: period, limit: 30 },
    accId !== null && period !== undefined,
  );
  const [selected, setSelected] = useState<Transaction | null>(null);

  const p = pattern.data;
  const account = p?.account ?? (all.data ?? []).find((a) => a.id === accId) ?? null;
  const isPast = Boolean(period && currentPeriod && period < currentPeriod);

  if (accId === null || (pattern.isError && !p)) {
    return (
      <>
        <PageHead title="Akun" backTo="/akun" backLabel="Kembali ke semua akun" period periodAlign="right" />
        <div className="card empty-state">
          <p>Akun ini tidak ditemukan.</p>
          <Link className="btn btn-primary" to="/akun">Kembali ke Akun</Link>
        </div>
      </>
    );
  }

  const periodsWithActivity = p ? p.trend.filter((t) => t.expense > 0 || t.income > 0).length : 0;

  return (
    <>
      <PageHead
        title={account?.name ?? "Akun"}
        backTo="/akun"
        backLabel="Kembali ke semua akun"
        period
        periodAlign="right"
      />

      {account && (
        <Header
          acc={account}
          accId={accId}
          canDelete={p?.can_delete ?? false}
          displayBalance={isPast && p ? p.period_balance : account.balance}
          balanceLabel={isPast && p ? `Saldo akhir ${p.label}` : `Saldo ${accountTypeLabel(account.type)}`}
          showLiveNote={Boolean(isPast && p && p.period_balance !== account.balance)}
          income={p?.income ?? 0}
          expense={p?.expense ?? 0}
        />
      )}

      <div className="seg page-seg" role="tablist" aria-label="Bagian akun">
        <button role="tab" aria-selected={tab === "analisis"} className={tab === "analisis" ? "active" : ""} onClick={() => setTab("analisis")}>
          Analisis
        </button>
        <button role="tab" aria-selected={tab === "mutasi"} className={tab === "mutasi" ? "active" : ""} onClick={() => setTab("mutasi")}>
          Mutasi
        </button>
      </div>

      {tab === "analisis" ? (
        <div className="card-grid">
          <Card title="Kategori">
            {!p ? <Skeleton /> : <CategoryPie p={p} accId={accId} params={params} />}
          </Card>

          <Card title="Mingguan">
            {!p ? (
              <Skeleton />
            ) : (
              <>
                <Bars
                  data={p.weeks.map((w, i) => ({
                    label: weekRangeLabel(w.start, p.weeks[i + 1]?.start, p.end),
                    expense: w.expense,
                    income: w.income,
                  }))}
                  tone="flow"
                  ariaLabel="Masuk dan keluar mingguan"
                />
                <div className="legend legend-row">
                  <div className="li"><span className="sw sw-in" /><span className="nm">Masuk</span></div>
                  <div className="li"><span className="sw sw-out" /><span className="nm">Keluar</span></div>
                </div>
              </>
            )}
          </Card>

          <Card title="Tren 6 bulan" size="l">
            {!p ? (
              <Skeleton />
            ) : periodsWithActivity < 2 ? (
              <LowData shape="bars" action={{ label: "Catat transaksi", to: `/catat?akun=${accId}` }}>
                {`Muncul setelah 2 bulan punya transaksi, kamu baru punya ${periodsWithActivity}.`}
              </LowData>
            ) : (
              <>
                <Bars
                  data={p.trend.map((t) => ({ label: monthShort(t.month), expense: t.expense, income: t.income }))}
                  tone="flow"
                  wide
                  ariaLabel="Tren 6 bulan akun ini"
                />
                <div className="legend legend-row">
                  <div className="li"><span className="sw sw-in" /><span className="nm">Masuk</span></div>
                  <div className="li"><span className="sw sw-out" /><span className="nm">Keluar</span></div>
                </div>
              </>
            )}
          </Card>
        </div>
      ) : (
        <div className="card">
          <TxList items={rows.data?.items ?? []} onSelect={setSelected} loading={rows.isLoading} />
          {rows.data && rows.data.total > rows.data.items.length && (
            <p className="hint mt-2">Menampilkan {rows.data.items.length} terbaru dari {rows.data.total}.</p>
          )}
          <Link className="card-more" to={riwayatLink(accId, null, params)}>Lihat semua di Riwayat</Link>
        </div>
      )}

      {selected && <TxEditSheet tx={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

/** Formats a 7-day week bucket as "1–7" (or "29–30") so each bar's date range is immediately clear. */
function weekRangeLabel(startIso: string, nextStartIso: string | undefined, periodEndIso: string): string {
  const s = new Date(startIso + "T12:00:00");
  const e = nextStartIso
    ? new Date(new Date(nextStartIso + "T12:00:00").getTime() - 86_400_000)
    : new Date(periodEndIso + "T12:00:00");
  const d1 = s.getDate();
  const d2 = e.getDate();
  return d1 === d2 ? String(d1) : `${d1}–${d2}`;
}

function Card({ title, size = "m", children }: { title: string; size?: "m" | "l"; children: ReactNode }) {
  return (
    <div className={`card card-${size}`}>
      <h2 className="card-title">{title}</h2>
      {children}
    </div>
  );
}

const Skeleton = () => <div className="skeleton skeleton-sm" aria-hidden="true" />;

function CategoryPie({ p, accId, params }: { p: AccountPattern; accId: number; params: URLSearchParams }) {
  const navigate = useNavigate();
  const catByName = new Map<string, number | null>();
  let slotIdx = 0;
  const slices: Slice[] = p.top_categories.map((c) => {
    const isOther = c.category_id === null || c.name.trim().toLowerCase() === "lainnya";
    const slot: number | "other" = isOther ? "other" : ((slotIdx++ % 8) + 1);
    catByName.set(c.name, c.category_id);
    return {
      name: c.name,
      value: c.expense,
      color: `var(--chart-${slot})`,
      slot,
      pct: c.share_pct,
    };
  });
  if (p.other_categories.count > 0 && p.other_categories.expense > 0) {
    slices.push({
      name: "Lainnya",
      value: p.other_categories.expense,
      color: "var(--chart-other)",
      slot: "other",
      rest: true,
      count: p.other_categories.count,
    });
  }
  if (slices.length === 0) return <p className="hint">Belum ada pengeluaran di bulan ini.</p>;
  return (
    <CategoryDonut
      slices={slices}
      total={p.expense}
      ariaLabel="Porsi pengeluaran per kategori"
      onPick={(name) => {
        const cid = catByName.get(name);
        if (cid !== undefined && cid !== null) navigate(riwayatLink(accId, cid, params));
      }}
      onPickRest={() => navigate(riwayatLink(accId, null, params))}
    />
  );
}

function Header({
  acc,
  accId,
  canDelete,
  displayBalance,
  balanceLabel,
  showLiveNote,
  income,
  expense,
}: {
  acc: Account;
  accId: number;
  canDelete: boolean;
  displayBalance: number;
  balanceLabel: string;
  showLiveNote: boolean;
  income: number;
  expense: number;
}) {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const save = useSaveAccount();
  const remove = useDeleteAccount();
  const setDefault = useSetDefaultAccount();
  const [adjusting, setAdjusting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmKind, setConfirmKind] = useState<"archive" | "delete" | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const isDefault = user?.default_account_id === accId;

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const say = (e: unknown) => (e instanceof Error ? e.message : "Belum berhasil. Coba lagi ya.");

  async function makeDefault() {
    try {
      await setDefault.mutateAsync(accId);
      refreshUser();
      toast({ message: `${acc.name} jadi akun utama` });
    } catch (e) {
      toast({ message: say(e) });
    }
  }

  async function archive(value: boolean) {
    try {
      await save.mutateAsync({ id: accId, body: { archived: value } });
      refreshUser();
      toast({ message: value ? "Akun diarsipkan" : "Akun aktif lagi" });
    } catch (e) {
      toast({ message: say(e) });
    }
  }

  async function del() {
    try {
      await remove.mutateAsync(accId);
      refreshUser();
      toast({ message: "Akun dihapus" });
      navigate("/akun", { replace: true });
    } catch (e) {
      toast({ message: say(e) });
    }
  }

  return (
    <div className="card acc-head">
      <div className="ctxstrip-stats">
        <div className="stat ctxstrip-primary">
          <span className="stat-label">
            {balanceLabel}
            {isDefault && (
              <span className="acc-head-star" title="Akun utama" aria-label="Akun utama">
                <Icon name="star" size={14} fill />
              </span>
            )}
            {acc.archived && <span className="pill pill-warn ml">Diarsipkan</span>}
          </span>
          <span className={"stat-value hero tabular" + (displayBalance < 0 ? " neg" : "")}>
            {rupiahSigned(displayBalance)}
          </span>
          {showLiveNote && (
            <span className="stat-caption tabular">Saldo sekarang: {rupiahSigned(acc.balance)}</span>
          )}
        </div>
        <div className="stat">
          <span className="stat-label">Masuk</span>
          <span className="stat-value row income tabular">
            {income > 0 ? `+${rupiah(income)}` : rupiah(0)}
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">Keluar</span>
          <span className="stat-value row tabular">{rupiah(expense)}</span>
        </div>
      </div>

      <div className="acc-actions">
        {!acc.archived ? (
          <>
            <Link className="btn btn-primary" to={`/catat?akun=${accId}`}>Catat</Link>
            <Link className="btn" to={`/catat?tab=transfer&dari=${accId}`}>Transfer</Link>
            <button className="btn" onClick={() => setAdjusting(true)}>Sesuaikan saldo</button>
          </>
        ) : (
          <>
            <button className="btn btn-primary" onClick={() => void archive(false)}>Aktifkan lagi</button>
            <button className="btn" onClick={() => setAdjusting(true)}>Sesuaikan saldo</button>
          </>
        )}

        <div className="kebab-wrap" ref={menuRef}>
          <button
            type="button"
            className={"kebab-btn" + (menuOpen ? " active" : "")}
            aria-label="Aksi lainnya"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <Icon name="dots" size={18} />
          </button>
          {menuOpen && (
            <div className="kebab-pop" role="menu">
              {!acc.archived && !isDefault && (
                <button type="button" role="menuitem" className="kebab-item" onClick={() => { setMenuOpen(false); void makeDefault(); }}>
                  Jadikan akun utama
                </button>
              )}
              <button type="button" role="menuitem" className="kebab-item" onClick={() => { setMenuOpen(false); setEditing(true); }}>
                Ubah nama / jenis
              </button>
              {!acc.archived && (
                <Link role="menuitem" className="kebab-item" to={`/catat?tab=transfer&ke=${accId}`} onClick={() => setMenuOpen(false)}>
                  Transfer ke akun ini
                </Link>
              )}
              {!acc.archived && (
                <button type="button" role="menuitem" className="kebab-item" onClick={() => { setMenuOpen(false); setConfirmKind("archive"); }}>
                  Arsipkan
                </button>
              )}
              {canDelete && (
                <button type="button" role="menuitem" className="kebab-item danger" onClick={() => { setMenuOpen(false); setConfirmKind("delete"); }}>
                  Hapus akun
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {adjusting && <AdjustSheet accId={accId} name={acc.name} balance={acc.balance} onClose={() => setAdjusting(false)} />}
      {editing && <AccountSheet acc={acc} onClose={() => setEditing(false)} />}
      {confirmKind === "archive" && (
        <ConfirmSheet
          title="Arsipkan akun?"
          message={`${acc.name} hilang dari pilihan saat mencatat. Riwayatnya tetap ada dan saldonya tetap masuk total saldo. Kamu bisa mengaktifkannya lagi dari Arsip.`}
          confirmLabel="Arsipkan"
          onConfirm={() => archive(true)}
          onClose={() => setConfirmKind(null)}
        />
      )}
      {confirmKind === "delete" && (
        <ConfirmSheet
          title="Hapus akun?"
          message="Akun ini belum punya transaksi, jadi bisa langsung dihapus permanen."
          confirmLabel="Hapus"
          onConfirm={del}
          onClose={() => setConfirmKind(null)}
        />
      )}
    </div>
  );
}
