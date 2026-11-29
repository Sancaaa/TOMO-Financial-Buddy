import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AccountSheet } from "../components/AccountSheet";
import { LineChart, ShareBars, ValueBars, type ShareRow } from "../components/AccountCharts";
import { Bars } from "../components/Charts";
import { ConfirmButton } from "../components/ConfirmSheet";
import { LowData } from "../components/LowData";
import { PageHead } from "../components/PageHead";
import { Sheet } from "../components/Sheet";
import { useToast } from "../components/Toast";
import { TxEditSheet } from "../components/TxEditSheet";
import { TxList } from "../components/TxList";
import { SMALL_OPTIONS, accountTypeLabel, riwayatLink } from "../lib/accounts";
import { useAuth } from "../lib/auth";
import { monthShort, rupiah, rupiahSigned, shortDate } from "../lib/format";
import { parsePeriod, usePeriod } from "../lib/period";
import {
  useAccountPattern,
  useAccountsAll,
  useAdjustAccount,
  useDeleteAccount,
  useSaveAccount,
  useSetDefaultAccount,
  useTransactions,
} from "../lib/queries";
import { useMediaQuery } from "../lib/useMediaQuery";
import type { Account, AccountPattern, Transaction } from "../lib/types";

const WEEKDAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const WEEKDAYS_LONG = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];

/**
 * One account (pages.md 3.5 and 4): its saldo and what it does, as charts and numbers, never as
 * a verdict. Everything printed comes from GET /accounts/{id}/pattern and the account's own
 * rows; the charts only draw. On a phone the pattern charts sit in a folded "Pola" block.
 */
export function AccountDetail() {
  const { id: rawId } = useParams();
  const accId = rawId && /^\d{1,9}$/.test(rawId) ? Number(rawId) : null;
  const { period, currentPeriod } = usePeriod();
  const [params] = useSearchParams();
  const desktop = useMediaQuery("(min-width: 768px)");
  const [small, setSmall] = useState<number>(25000);
  const pattern = useAccountPattern(accId, period, small);
  const all = useAccountsAll();
  const rows = useTransactions(
    { account_id: accId ?? undefined, month: period, limit: 10 },
    accId !== null && period !== undefined,
  );
  const [selected, setSelected] = useState<Transaction | null>(null);

  const p = pattern.data;
  const account = p?.account ?? (all.data ?? []).find((a) => a.id === accId) ?? null;
  const backTo = `/akun${parsePeriod(params.get("periode")) ? `?periode=${parsePeriod(params.get("periode"))}` : ""}`;

  if (accId === null || (pattern.isError && !p)) {
    return (
      <>
        <PageHead title="Akun" period />
        <div className="card empty-state">
          <p>Akun ini tidak ditemukan.</p>
          <Link className="btn btn-primary" to={backTo}>Kembali ke Akun</Link>
        </div>
      </>
    );
  }

  const endLabel = period === currentPeriod ? "Hari ini" : p ? shortDate(p.end) : "";

  const saldoCard = (
    <Card key="saldo" title="Saldo">
      {!p ? (
        <Skeleton />
      ) : p.saldo.length < 2 ? (
        <p className="hint">Garisnya muncul setelah ada dua hari di periode ini.</p>
      ) : (
        <LineChart values={p.saldo} startLabel={shortDate(p.start)} endLabel={endLabel} />
      )}
    </Card>
  );

  const weeksCard = (
    <Card key="weeks" title="Masuk dan keluar per minggu">
      {!p ? (
        <Skeleton />
      ) : (
        <>
          <Bars data={p.weeks.map((w) => ({ label: shortDate(w.start), expense: w.expense, income: w.income }))} />
          <div className="legend legend-row">
            <div className="li"><span className="sw sw-expense" /><span className="nm">Keluar</span></div>
            <div className="li"><span className="sw sw-income" /><span className="nm">Masuk</span></div>
          </div>
          <p className="hint">Tiap batang adalah tujuh hari, mulai dari tanggal di bawahnya.</p>
        </>
      )}
    </Card>
  );

  const topCard = (
    <Card key="top" title="Kategori teratas">
      {!p ? <Skeleton /> : <TopCategories p={p} accId={accId} params={params} />}
    </Card>
  );

  const smallCard = (
    <Card key="small" title="Pengeluaran kecil">
      {!p ? (
        <Skeleton />
      ) : (
        <>
          <div className="stat">
            <span className="stat-label">Transaksi sampai {rupiah(p.small.threshold)}</span>
            {p.small.total_count === 0 ? (
              <span className="stat-caption">Belum ada pengeluaran di periode ini.</span>
            ) : (
              <>
                <span className="stat-value mid tabular">
                  {p.small.count} transaksi kecil = {p.small.share_pct}%
                </span>
                <span className="stat-caption">
                  Jumlahnya {rupiah(p.small.expense)}, dari {p.small.total_count} pengeluaran
                </span>
              </>
            )}
          </div>
          <div className="field">
            <label htmlFor="small-limit">Dianggap kecil sampai</label>
            <select id="small-limit" value={small} onChange={(e) => setSmall(Number(e.target.value))}>
              {SMALL_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        </>
      )}
    </Card>
  );

  const weekdayCard = (
    <Card key="weekday" title="Per hari dalam seminggu">
      {!p ? (
        <Skeleton />
      ) : (
        <>
          <ValueBars values={p.weekday} labels={WEEKDAYS} titles={WEEKDAYS_LONG} ariaLabel="Pengeluaran per hari dalam seminggu" />
          <TimeNote />
        </>
      )}
    </Card>
  );

  const cycleCard = (
    <Card key="cycle" title="Per hari siklus">
      {!p ? (
        <Skeleton />
      ) : (
        <>
          <ValueBars
            values={p.cycle_day}
            labels={p.cycle_day.map((_, i) => String(i + 1))}
            titles={p.cycle_day.map((_, i) => `Hari ke-${i + 1}`)}
            labelEvery={5}
            ariaLabel="Pengeluaran per hari siklus"
          />
          <p className="hint">Hari ke-1 adalah hari pertama periode ini.</p>
          <TimeNote />
        </>
      )}
    </Card>
  );

  // counting the periods that have spending is counting, not adding amounts
  const periodsWithSpending = p ? p.trend.filter((t) => t.expense > 0).length : 0;
  const trendCard = (
    <Card key="trend" title="Tren 6 periode">
      {!p ? (
        <Skeleton />
      ) : periodsWithSpending < 2 ? (
        <LowData shape="bars" action={{ label: "Catat pengeluaran", to: `/catat?akun=${accId}` }}>
          {`Muncul setelah 2 periode punya pengeluaran, kamu baru punya ${periodsWithSpending}.`}
        </LowData>
      ) : (
        <ValueBars
          values={p.trend.map((t) => t.expense)}
          labels={p.trend.map((t) => monthShort(t.month))}
          titles={p.trend.map((t) => t.label)}
          ariaLabel="Pengeluaran 6 periode"
        />
      )}
    </Card>
  );

  const rowsCard = (
    <div key="rows" className="card card-l">
      <h2 className="card-title">Catatan di akun ini</h2>
      <TxList items={rows.data?.items ?? []} onSelect={setSelected} loading={rows.isLoading} />
      {rows.data && rows.data.total > rows.data.items.length && (
        <p className="hint">Menampilkan {rows.data.items.length} terbaru dari {rows.data.total}.</p>
      )}
      <Link className="card-more" to={riwayatLink(accId, null, params)}>Lihat semua di Riwayat</Link>
    </div>
  );

  return (
    <>
      <PageHead title={account?.name ?? "Akun"} period strip />
      <p className="backlink"><Link to={backTo}>← Semua akun</Link></p>

      {account && <Header acc={account} accId={accId} />}

      {desktop ? (
        <div className="card-grid">
          {saldoCard}
          {weeksCard}
          {topCard}
          {smallCard}
          {weekdayCard}
          {cycleCard}
          {trendCard}
          {rowsCard}
        </div>
      ) : (
        <div className="card-grid">
          {topCard}
          {rowsCard}
          <details className="card pola">
            <summary className="card-title">Pola</summary>
            <div className="card-grid">
              {saldoCard}
              {weeksCard}
              {smallCard}
              {weekdayCard}
              {cycleCard}
              {trendCard}
            </div>
          </details>
        </div>
      )}

      {selected && <TxEditSheet tx={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="card card-m">
      <h2 className="card-title">{title}</h2>
      {children}
    </div>
  );
}

const Skeleton = () => <div className="skeleton skeleton-sm" aria-hidden="true" />;

const TimeNote = () => <p className="hint">Jam tidak ditampilkan: catatan dari web dan struk memakai jam 12.00.</p>;

function TopCategories({ p, accId, params }: { p: AccountPattern; accId: number; params: URLSearchParams }) {
  const rows: ShareRow[] = p.top_categories.map((c, i) => ({
    key: c.category_id ?? "none",
    name: c.name,
    amount: c.expense,
    pct: c.share_pct,
    slot: i + 1,
    // "Tanpa kategori" cannot be a Riwayat filter (it has no id), so that row is not a link
    to: c.category_id !== null ? riwayatLink(accId, c.category_id, params) : undefined,
  }));
  // The server's own sum for the rest (D-48): shown as it came, not added up here.
  if (p.other_categories.count > 0) {
    rows.push({
      key: "other",
      name: `${p.other_categories.count} kategori lain`,
      amount: p.other_categories.expense,
      pct: null,
      slot: "other",
    });
  }
  if (rows.length === 0) return <p className="hint">Belum ada pengeluaran di periode ini.</p>;
  return (
    <>
      <ShareBars rows={rows} />
      <p className="hint">Ketuk satu kategori untuk melihat catatannya di Riwayat.</p>
    </>
  );
}

// Name, type, saldo and the actions. Hidden actions: a "Catat" or "Transfer" on an archived
// account would only add rows to something that has left the pickers.
function Header({ acc, accId }: { acc: Account; accId: number }) {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const save = useSaveAccount();
  const remove = useDeleteAccount();
  const setDefault = useSetDefaultAccount();
  const [adjusting, setAdjusting] = useState(false);
  const [editing, setEditing] = useState(false);
  const isDefault = user?.default_account_id === accId;
  const say = (e: unknown) => (e instanceof Error ? e.message : "Belum berhasil. Coba lagi ya.");

  async function archive(value: boolean) {
    try {
      await save.mutateAsync({ id: accId, body: { archived: value } });
      refreshUser(); // an archived default account falls back to another one
      toast({ message: value ? "Akun diarsipkan" : "Akun aktif lagi" });
    } catch (e) {
      toast({ message: say(e) });
    }
  }

  async function makeDefault() {
    try {
      await setDefault.mutateAsync(accId);
      refreshUser();
      toast({ message: "Jadi akun utama" });
    } catch (e) {
      toast({ message: say(e) });
    }
  }

  async function del() {
    try {
      await remove.mutateAsync(accId);
      toast({ message: "Akun dihapus" });
      navigate("/akun", { replace: true });
    } catch (e) {
      // 409 for an account with rows: the server's sentence already says "Arsipkan saja ya."
      toast({ message: say(e) });
    }
  }

  return (
    <div className="card acc-head">
      <div className="stat">
        <span className="stat-label">
          Saldo {accountTypeLabel(acc.type)}
          {isDefault && <span className="pill ml">utama</span>}
          {acc.archived && <span className="pill pill-warn ml">Diarsipkan</span>}
        </span>
        <span className="stat-value hero tabular">{rupiahSigned(acc.balance)}</span>
      </div>
      <div className="acc-actions">
        <button className="btn btn-primary" onClick={() => setAdjusting(true)}>Sesuaikan saldo</button>
        {!acc.archived && <Link className="btn" to={`/catat?akun=${accId}`}>Catat di akun ini</Link>}
        {!acc.archived && <Link className="btn" to={`/catat?tab=transfer&dari=${accId}`}>Transfer dari akun ini</Link>}
        {!acc.archived && <Link className="btn" to={`/catat?tab=transfer&ke=${accId}`}>Transfer ke akun ini</Link>}
        {!acc.archived && !isDefault && <button className="btn" onClick={makeDefault}>Jadikan akun utama</button>}
        <button className="btn" onClick={() => setEditing(true)}>Ubah nama</button>
        {acc.archived ? (
          <button className="btn" onClick={() => archive(false)}>Aktifkan lagi</button>
        ) : (
          <ConfirmButton
            className="btn"
            title="Arsipkan akun?"
            message={`${acc.name} hilang dari pilihan saat mencatat. Riwayatnya tetap ada dan saldonya tetap masuk total saldo. Kamu bisa mengaktifkannya lagi dari Arsip.`}
            confirmLabel="Arsipkan"
            onConfirm={() => archive(true)}
          >
            Arsipkan
          </ConfirmButton>
        )}
        <ConfirmButton
          className="btn btn-danger"
          title="Hapus akun?"
          message="Akun yang belum punya catatan bisa dihapus. Kalau sudah ada catatannya, kamu akan diminta mengarsipkannya saja."
          confirmLabel="Hapus"
          onConfirm={del}
        >
          Hapus
        </ConfirmButton>
      </div>

      {adjusting && <AdjustSheet accId={accId} name={acc.name} balance={acc.balance} onClose={() => setAdjusting(false)} />}
      {editing && <AccountSheet acc={acc} onClose={() => setEditing(false)} />}
    </div>
  );
}

// "Sesuaikan saldo": the person types the saldo their bank app shows. The server works out the
// difference and records the adjustment row (D-48); nothing is subtracted here.
function AdjustSheet({
  accId,
  name,
  balance,
  onClose,
}: {
  accId: number;
  name: string;
  balance: number;
  onClose: () => void;
}) {
  const adjust = useAdjustAccount();
  const toast = useToast();
  const [value, setValue] = useState(String(balance));
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const valid = /^-?\d+$/.test(value);

  async function submit() {
    setErr("");
    try {
      await adjust.mutateAsync({ id: accId, balance: Number(value), note: note.trim() || undefined });
      toast({ message: "Saldo disesuaikan" });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Belum berhasil. Coba lagi ya.");
    }
  }

  return (
    <Sheet title={`Sesuaikan saldo ${name}`} onClose={onClose}>
      <p className="hint">
        Saldo di TOMO sekarang {rupiahSigned(balance)}. Isi saldo yang sebenarnya, nanti TOMO mencatat selisihnya sebagai
        penyesuaian. Penyesuaian bukan pemasukan atau pengeluaran, jadi laporanmu tidak berubah.
      </p>
      <div className="field">
        <label htmlFor="adj-balance">Saldo sebenarnya sekarang (Rp)</label>
        <input
          id="adj-balance"
          inputMode="numeric"
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/[^\d-]/g, ""))}
        />
      </div>
      <div className="field">
        <label htmlFor="adj-note">Catatan</label>
        <textarea id="adj-note" rows={2} maxLength={2000} placeholder="opsional" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {err && <div className="err">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={submit} disabled={adjust.isPending || !valid}>
        {adjust.isPending ? "Menyimpan…" : "Sesuaikan"}
      </button>
    </Sheet>
  );
}
