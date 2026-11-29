import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AccountSheet } from "../components/AccountSheet";
import { ShareBars, Sparkline, StackedBars, type ShareRow } from "../components/AccountCharts";
import { LowData } from "../components/LowData";
import { PageHead } from "../components/PageHead";
import { Tomato } from "../components/Tomato";
import { useToast } from "../components/Toast";
import { accountLink, accountSlots, accountTypeLabel, daysLeftText } from "../lib/accounts";
import { deltaText } from "../lib/analytics";
import { useAuth } from "../lib/auth";
import { monthShort, rupiah, rupiahSigned } from "../lib/format";
import { usePeriod } from "../lib/period";
import { useAccountsAll, useAccountsOverview, useSaveAccount } from "../lib/queries";
import { useMediaQuery } from "../lib/useMediaQuery";
import type { Account, AccountOverviewItem, AccountsOverview } from "../lib/types";

// "+Rp50.000" / "−Rp50.000": a difference, so it carries a sign and no colour (pages.md 8.3)
const net = (n: number) => (n > 0 ? "+" + rupiah(n) : rupiahSigned(n));

/**
 * Akun (pages.md 3.5): where the money is and where it goes. Every number comes from
 * GET /accounts/overview (D-48); the page only lays it out. Desktop: four totals, two charts,
 * one card per account (sorted by spending, which is an order, not a verdict, A11). Mobile:
 * total saldo, the share bars and one compact card per account.
 */
export function Accounts() {
  const { period } = usePeriod();
  const overview = useAccountsOverview(period);
  const all = useAccountsAll();
  const desktop = useMediaQuery("(min-width: 768px)");
  const [params] = useSearchParams();
  const [editAcc, setEditAcc] = useState<Partial<Account> | null>(null);

  const o = overview.data;
  const nothingYet = all.data !== undefined && all.data.length === 0;
  const archived = (all.data ?? []).filter((a) => a.archived);

  return (
    <>
      <PageHead
        title="Akun"
        period
        strip
        right={<button className="btn btn-sm" onClick={() => setEditAcc({ type: "cash" })}>Tambah akun</button>}
      />

      {nothingYet ? (
        <div className="card empty-state">
          <Tomato size={56} />
          <p>Tambah akun pertamamu</p>
          <p className="hint">Pilih jenisnya dulu, namanya bisa kamu isi sebentar lagi.</p>
          <div className="chips">
            <button className="btn btn-primary" onClick={() => setEditAcc({ type: "cash" })}>Cash</button>
            <button className="btn btn-primary" onClick={() => setEditAcc({ type: "bank" })}>Bank</button>
            <button className="btn btn-primary" onClick={() => setEditAcc({ type: "ewallet" })}>E-wallet</button>
          </div>
        </div>
      ) : !o ? (
        <div className="skeleton skeleton-sm" aria-busy="true" aria-label="Memuat akun" />
      ) : desktop ? (
        <Desktop o={o} params={params} />
      ) : (
        <Mobile o={o} params={params} />
      )}

      {archived.length > 0 && <ArchiveSection accounts={archived} />}

      {editAcc && <AccountSheet acc={editAcc} onClose={() => setEditAcc(null)} />}
    </>
  );
}

// The colour of every account: by id, so it does not change when the sort order does.
function useColours(o: AccountsOverview) {
  return accountSlots(o.accounts.map((a) => a.id));
}

function shareRows(o: AccountsOverview, slots: Map<number, number>, params: URLSearchParams): ShareRow[] {
  const rows: ShareRow[] = o.accounts
    .filter((a) => a.expense > 0)
    .map((a) => ({
      key: a.id,
      name: a.name,
      amount: a.expense,
      pct: a.share_pct,
      slot: slots.get(a.id) ?? 1,
      to: accountLink(a.id, params),
    }));
  // Expenses with no account: the amount only. The API gives no percent for it, and one
  // worked out here would be money maths in the browser.
  if (o.unassigned && o.unassigned.expense > 0) {
    rows.push({ key: "none", name: "Tanpa akun", amount: o.unassigned.expense, pct: null, slot: "other" });
  }
  return rows;
}

function ShareCard({ o, slots, params }: { o: AccountsOverview; slots: Map<number, number>; params: URLSearchParams }) {
  const rows = shareRows(o, slots, params);
  return (
    <div className="card card-m">
      <h2 className="card-title">Porsi pengeluaran per akun</h2>
      {rows.length === 0 ? (
        <p className="hint">Belum ada pengeluaran di periode ini.</p>
      ) : (
        <ShareBars rows={rows} />
      )}
    </div>
  );
}

function Desktop({ o, params }: { o: AccountsOverview; params: URLSearchParams }) {
  const slots = useColours(o);
  return (
    <div className="card-grid">
      <div className="card card-s">
        <div className="stat">
          <span className="stat-label">Total saldo</span>
          <span className="stat-value mid tabular">{rupiahSigned(o.total_balance)}</span>
          <span className="stat-caption">Semua akun</span>
        </div>
      </div>
      <div className="card card-s">
        <div className="stat">
          <span className="stat-label">Masuk</span>
          <span className="stat-value mid income tabular">{rupiah(o.total_in)}</span>
          <span className="stat-caption">Periode ini</span>
        </div>
      </div>
      <div className="card card-s">
        <div className="stat">
          <span className="stat-label">Keluar</span>
          <span className="stat-value mid tabular">{rupiah(o.total_out)}</span>
          <span className="stat-caption">Periode ini</span>
        </div>
      </div>
      <div className="card card-s">
        <div className="stat">
          <span className="stat-label">Selisih</span>
          <span className="stat-value mid tabular">{net(o.net)}</span>
          <span className="stat-caption">Masuk dikurangi keluar</span>
        </div>
      </div>

      <ShareCard o={o} slots={slots} params={params} />
      <div className="card card-m">
        <h2 className="card-title">Pengeluaran per akun, 6 periode</h2>
        <StackedCard o={o} slots={slots} />
      </div>

      {o.accounts.length === 0 && (
        <div className="card card-l">
          <p className="hint">Belum ada akun yang aktif. Tambah satu, atau aktifkan lagi dari Arsip.</p>
        </div>
      )}
      {o.accounts.map((a) => (
        <AccountCard key={a.id} a={a} usualPeriods={o.usual_periods} slot={slots.get(a.id) ?? 1} to={accountLink(a.id, params)} />
      ))}
    </div>
  );
}

function StackedCard({ o, slots }: { o: AccountsOverview; slots: Map<number, number> }) {
  // The API says how many of the six periods have any row (low-data state, pages.md 8.9).
  if (o.periods_with_data < 2) {
    return (
      <LowData shape="bars" action={{ label: "Catat pengeluaran", to: "/catat" }}>
        {`Muncul setelah 2 periode punya catatan, kamu baru punya ${o.periods_with_data}.`}
      </LowData>
    );
  }
  // the six periods are the same for every account, so the first one names them
  const first = o.accounts[0]?.trend ?? [];
  const periods = first.map((t, i) => ({
    label: monthShort(t.month),
    parts: [...o.accounts]
      .sort((a, b) => a.id - b.id) // a stable stacking order, the same in every bar
      .map((a) => ({ key: a.id, name: a.name, value: a.trend[i]?.expense ?? 0 })),
  }));
  const legend = [...o.accounts].sort((a, b) => a.id - b.id).map((a) => ({ id: a.id, name: a.name }));
  return <StackedBars periods={periods} slots={slots} legend={legend} />;
}

function AccountCard({ a, usualPeriods, slot, to }: { a: AccountOverviewItem; usualPeriods: number; slot: number; to: string }) {
  const { user } = useAuth();
  const left = daysLeftText(a.days_left);
  const usualDelta = deltaText(a.usual_delta_pct, "avg3", usualPeriods);
  return (
    <Link className="card card-m acc-card" to={to}>
      <div className="between">
        <div className="stat">
          <span className="stat-label">
            {a.name} · {accountTypeLabel(a.type)}
            {a.id === user?.default_account_id && <span className="pill ml">utama</span>}
            {a.archived && <span className="pill pill-warn ml">Diarsipkan</span>}
          </span>
          <span className="stat-value mid tabular">{rupiahSigned(a.balance)}</span>
        </div>
        <Sparkline values={a.saldo} slot={slot} label={`Saldo ${a.name} per hari`} />
      </div>
      <div className="acc-stats">
        <div className="stat">
          <span className="stat-label">Masuk</span>
          <span className="stat-value row income tabular">{rupiah(a.income)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Keluar</span>
          <span className="stat-value row tabular">{rupiah(a.expense)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Selisih</span>
          <span className="stat-value row tabular">{net(a.net)}</span>
        </div>
      </div>
      <div className="stat">
        <span className="stat-caption">Rata-rata keluar {rupiah(a.burn_per_day)} per hari</span>
        {usualDelta && <span className="stat-caption">{usualDelta}</span>}
        {left && <span className="stat-caption">{left}</span>}
      </div>
    </Link>
  );
}

function Mobile({ o, params }: { o: AccountsOverview; params: URLSearchParams }) {
  const slots = useColours(o);
  return (
    <div className="card-grid">
      <div className="card">
        <div className="stat">
          <span className="stat-label">Total saldo</span>
          <span className="stat-value hero tabular">{rupiahSigned(o.total_balance)}</span>
        </div>
      </div>
      <ShareCard o={o} slots={slots} params={params} />
      {o.accounts.map((a) => (
        <Link key={a.id} className="card acc-card acc-compact" to={accountLink(a.id, params)}>
          <div className="between">
            <div className="stat">
              <span className="stat-label">
                {a.name}
                {a.archived && <span className="pill pill-warn ml">Diarsipkan</span>}
              </span>
              <span className="stat-value row tabular">{rupiahSigned(a.balance)}</span>
            </div>
            <div className="stat acc-right">
              <span className="stat-label">Keluar</span>
              <span className="stat-value row tabular">{rupiah(a.expense)}</span>
              <span className="stat-caption">{a.share_pct}% dari semua</span>
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}

// Archived accounts (D-48): hidden from the pickers, history kept, still in the total saldo.
function ArchiveSection({ accounts }: { accounts: Account[] }) {
  const save = useSaveAccount();
  const toast = useToast();
  const { refreshUser } = useAuth();
  const [params] = useSearchParams();

  async function restore(a: Account) {
    try {
      await save.mutateAsync({ id: a.id, body: { archived: false } });
      refreshUser();
      toast({ message: `${a.name} aktif lagi` });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : "Belum berhasil. Coba lagi ya." });
    }
  }

  return (
    <details className="card arsip">
      <summary className="card-title">Arsip ({accounts.length})</summary>
      <p className="hint">Akun yang diarsipkan tidak muncul di pilihan saat mencatat. Riwayatnya tetap ada dan saldonya tetap masuk total.</p>
      <div className="txlist">
        {accounts.map((a) => (
          <div key={a.id} className="tx static">
            <Link className="body" to={accountLink(a.id, params)}>
              <span className="desc">{a.name}</span>
              <span className="meta">{accountTypeLabel(a.type)}</span>
            </Link>
            <span className="amt tabular">{rupiahSigned(a.balance)}</span>
            <button className="btn btn-sm" disabled={save.isPending} onClick={() => restore(a)}>
              Aktifkan lagi
            </button>
          </div>
        ))}
      </div>
    </details>
  );
}
