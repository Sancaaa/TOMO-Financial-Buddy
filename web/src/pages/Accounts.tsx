import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { AccountSheet, AdjustSheet } from "../components/AccountSheet";
import { StackedBars } from "../components/AccountCharts";
import { CategoryDonut, type Slice } from "../components/Charts";
import { ConfirmSheet } from "../components/ConfirmSheet";
import { Icon } from "../components/Icon";
import { LowData } from "../components/LowData";
import { PageHead } from "../components/PageHead";
import { Tomato } from "../components/Tomato";
import { useToast } from "../components/Toast";
import { accountSlots, accountTypeLabel } from "../lib/accounts";
import { useAuth } from "../lib/auth";
import { monthShort, rupiah, rupiahSigned } from "../lib/format";
import {
  useAccountsAll,
  useAccountsOverview,
  useDeleteAccount,
  useSaveAccount,
  useSetDefaultAccount,
} from "../lib/queries";
import type { Account, AccountOverviewItem, AccountsOverview } from "../lib/types";

interface MenuAnchor {
  acc: AccountOverviewItem;
  trigger: HTMLButtonElement;
  top?: number;
  bottom?: number;
  right: number;
}

type ShareMode = "saldo" | "out" | "in";
type TrendMode = "out" | "in";

/**
 * Akun: always-live two-tone wallet-card carousel whose header colours match the
 * Soft Studio chart palette below, with an empty "+ Tambah akun" card on the right,
 * neutral account analytics (Donut + 6-month trend), and archived accounts at the bottom.
 */
export function Accounts() {
  const overview = useAccountsOverview(undefined);
  const all = useAccountsAll();
  const [editAcc, setEditAcc] = useState<Partial<Account> | null>(null);
  const [adjustAcc, setAdjustAcc] = useState<AccountOverviewItem | null>(null);
  const [archiveAcc, setArchiveAcc] = useState<AccountOverviewItem | null>(null);
  const [deleteAcc, setDeleteAcc] = useState<AccountOverviewItem | null>(null);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const [canScroll, setCanScroll] = useState({ left: false, right: false });
  const [dragging, setDragging] = useState(false);
  const carouselRef = useRef<HTMLDivElement>(null);
  const dragState = useRef({ active: false, moved: false, startX: 0, startScroll: 0 });
  const menuRef = useRef<HTMLDivElement>(null);
  const save = useSaveAccount();
  const remove = useDeleteAccount();
  const setDefault = useSetDefaultAccount();
  const toast = useToast();
  const { user, refreshUser } = useAuth();

  const o = overview.data;
  const nothingYet = all.data !== undefined && all.data.length === 0;
  const archived = (all.data ?? []).filter((a) => a.archived);
  const slots = o ? accountSlots(o.accounts.map((a) => a.id)) : new Map<number, number>();

  const syncScroll = useCallback(() => {
    const el = carouselRef.current;
    if (!el) return;
    setCanScroll({
      left: el.scrollLeft > 4,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
    });
  }, []);

  useEffect(() => {
    syncScroll();
    window.addEventListener("resize", syncScroll);
    return () => window.removeEventListener("resize", syncScroll);
  }, [syncScroll, o?.accounts.length]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || menu.trigger.contains(target)) return;
      setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    const onMove = () => setMenu(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [menu]);

  function openMenu(a: AccountOverviewItem, e: ReactMouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (menu?.acc.id === a.id) {
      setMenu(null);
      return;
    }
    const trigger = e.currentTarget;
    const rect = trigger.getBoundingClientRect();
    const openUp = rect.bottom + 260 > window.innerHeight;
    setMenu({
      acc: a,
      trigger,
      top: openUp ? undefined : rect.bottom + 6,
      bottom: openUp ? window.innerHeight - rect.top + 6 : undefined,
      right: Math.max(12, window.innerWidth - rect.right),
    });
  }

  function scrollCarousel(dir: -1 | 1) {
    carouselRef.current?.scrollBy({ left: dir * 316, behavior: "smooth" });
  }

  function onCarouselPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    // Touch already has native momentum swipe; enable hold-and-drag for mouse/pen.
    if (e.pointerType === "touch" || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return;
    const el = carouselRef.current;
    if (!el) return;
    dragState.current = { active: true, moved: false, startX: e.clientX, startScroll: el.scrollLeft };

    const onMove = (ev: PointerEvent) => {
      if (!dragState.current.active) return;
      const dx = ev.clientX - dragState.current.startX;
      if (!dragState.current.moved && Math.abs(dx) > 5) {
        dragState.current.moved = true;
        setDragging(true);
      }
      if (dragState.current.moved) {
        el.scrollLeft = dragState.current.startScroll - dx;
      }
    };
    const onUp = () => {
      dragState.current.active = false;
      setDragging(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function onCarouselClickCapture(e: ReactMouseEvent<HTMLDivElement>) {
    if (dragState.current.moved) {
      e.preventDefault();
      e.stopPropagation();
      dragState.current.moved = false;
    }
  }

  async function doSetDefault(a: AccountOverviewItem) {
    try {
      await setDefault.mutateAsync(a.id);
      refreshUser();
      toast({ message: `${a.name} jadi akun utama` });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : "Belum berhasil. Coba lagi ya." });
    }
  }

  async function doArchive(a: AccountOverviewItem) {
    try {
      await save.mutateAsync({ id: a.id, body: { archived: true } });
      refreshUser();
      toast({ message: `${a.name} diarsipkan` });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : "Belum berhasil. Coba lagi ya." });
    } finally {
      setArchiveAcc(null);
    }
  }

  async function doDelete(a: AccountOverviewItem) {
    try {
      await remove.mutateAsync(a.id);
      refreshUser();
      toast({ message: `${a.name} dihapus` });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : "Belum berhasil. Coba lagi ya." });
    } finally {
      setDeleteAcc(null);
    }
  }

  return (
    <>
      <PageHead title="Akun" />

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
      ) : (
        <>
          <section aria-label="Daftar akun">
            <div className="acc-carousel-head">
              <h2 className="section-title tight">Dompet &amp; rekening</h2>
              {(canScroll.left || canScroll.right) && (
                <div className="acc-carousel-nav">
                  <button
                    type="button"
                    className="kebab-btn"
                    aria-label="Geser kartu ke kiri"
                    disabled={!canScroll.left}
                    onClick={() => scrollCarousel(-1)}
                  >
                    <Icon name="chevron-left" size={18} />
                  </button>
                  <button
                    type="button"
                    className="kebab-btn"
                    aria-label="Geser kartu ke kanan"
                    disabled={!canScroll.right}
                    onClick={() => scrollCarousel(1)}
                  >
                    <Icon name="chevron-right" size={18} />
                  </button>
                </div>
              )}
            </div>

            <div
              className={"acc-carousel" + (dragging ? " dragging" : "")}
              ref={carouselRef}
              onScroll={syncScroll}
              onPointerDown={onCarouselPointerDown}
              onClickCapture={onCarouselClickCapture}
            >
              {o.accounts.map((a) => (
                <WalletCard
                  key={a.id}
                  a={a}
                  slot={slots.get(a.id) ?? 1}
                  isDefault={user?.default_account_id === a.id}
                  menuOpen={menu?.acc.id === a.id}
                  onMenu={(e) => openMenu(a, e)}
                />
              ))}

              <button
                type="button"
                className="acc-add-card"
                onClick={() => setEditAcc({ type: "cash" })}
              >
                <span className="acc-add-ic" aria-hidden="true">
                  <Icon name="plus" size={22} />
                </span>
                <span className="acc-add-title">Tambah akun</span>
                <span className="hint">Cash, bank, atau e-wallet</span>
              </button>
            </div>
          </section>

          <div className="card-grid">
            <ShareCard o={o} slots={slots} />
            <TrendCard o={o} slots={slots} />
          </div>
        </>
      )}

      {archived.length > 0 && <ArchiveSection accounts={archived} />}

      {menu && (
        <div
          ref={menuRef}
          className="kebab-pop kebab-fixed"
          role="menu"
          style={{ top: menu.top, bottom: menu.bottom, right: menu.right }}
        >
          <button
            type="button"
            role="menuitem"
            className="kebab-item"
            onClick={() => { setAdjustAcc(menu.acc); setMenu(null); }}
          >
            Sesuaikan saldo
          </button>
          <Link
            role="menuitem"
            className="kebab-item"
            to={`/catat?akun=${menu.acc.id}`}
            onClick={() => setMenu(null)}
          >
            Catat di akun ini
          </Link>
          <Link
            role="menuitem"
            className="kebab-item"
            to={`/catat?tab=transfer&dari=${menu.acc.id}`}
            onClick={() => setMenu(null)}
          >
            Transfer
          </Link>
          {!menu.acc.archived && user?.default_account_id !== menu.acc.id && (
            <button
              type="button"
              role="menuitem"
              className="kebab-item"
              onClick={() => { const a = menu.acc; setMenu(null); void doSetDefault(a); }}
            >
              Jadikan akun utama
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="kebab-item"
            onClick={() => {
              const a = menu.acc;
              setEditAcc({ id: a.id, name: a.name, type: a.type });
              setMenu(null);
            }}
          >
            Ubah nama / jenis
          </button>
          {!menu.acc.archived && (
            <button
              type="button"
              role="menuitem"
              className="kebab-item"
              onClick={() => { setArchiveAcc(menu.acc); setMenu(null); }}
            >
              Arsipkan
            </button>
          )}
          {menu.acc.can_delete && (
            <button
              type="button"
              role="menuitem"
              className="kebab-item danger"
              onClick={() => { setDeleteAcc(menu.acc); setMenu(null); }}
            >
              Hapus akun
            </button>
          )}
        </div>
      )}

      {editAcc && <AccountSheet acc={editAcc} onClose={() => setEditAcc(null)} />}
      {adjustAcc && (
        <AdjustSheet accId={adjustAcc.id} name={adjustAcc.name} balance={adjustAcc.balance} onClose={() => setAdjustAcc(null)} />
      )}
      {archiveAcc && (
        <ConfirmSheet
          title={`Arsipkan ${archiveAcc.name}?`}
          message={`${archiveAcc.name} hilang dari pilihan saat mencatat. Riwayatnya tetap ada dan saldonya tetap masuk total saldo. Kamu bisa mengaktifkannya lagi dari Arsip.`}
          confirmLabel="Arsipkan"
          onConfirm={() => void doArchive(archiveAcc)}
          onClose={() => setArchiveAcc(null)}
        />
      )}
      {deleteAcc && (
        <ConfirmSheet
          title={`Hapus ${deleteAcc.name}?`}
          message="Akun ini belum punya transaksi, jadi bisa langsung dihapus permanen."
          confirmLabel="Hapus"
          onConfirm={() => void doDelete(deleteAcc)}
          onClose={() => setDeleteAcc(null)}
        />
      )}
    </>
  );
}

function WalletCard({
  a,
  slot,
  isDefault,
  menuOpen,
  onMenu,
}: {
  a: AccountOverviewItem;
  slot: number;
  isDefault: boolean;
  menuOpen: boolean;
  onMenu: (e: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  const to = `/akun/${a.id}`;
  return (
    <article className="acc-wallet">
      <div className={`acc-wallet-head chart-${slot}`}>
        <Link className="acc-wallet-title" to={to} draggable={false}>
          <span className="acc-wallet-name">{a.name}</span>
          {isDefault && (
            <span className="acc-wallet-star" title="Akun utama" aria-label="Akun utama">
              <Icon name="star" size={12} fill />
            </span>
          )}
        </Link>
        <button
          type="button"
          className={"kebab-btn on-card" + (menuOpen ? " active" : "")}
          aria-label={`Aksi untuk ${a.name}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={onMenu}
        >
          <Icon name="dots" size={18} />
        </button>
      </div>

      <Link className="acc-wallet-body" to={to} draggable={false}>
        <div>
          <span className="acc-wallet-type">
            {accountTypeLabel(a.type)}
            {a.archived ? " · Arsip" : ""}
          </span>
          <span className={"acc-wallet-bal tabular" + (a.balance < 0 ? " neg" : "")}>
            {rupiahSigned(a.balance)}
          </span>
        </div>

        <div className="acc-wallet-stats">
          <span className="acc-wallet-stat">
            <span className="acc-wallet-stat-label">Masuk</span>
            <span className={"acc-wallet-stat-val tabular" + (a.income > 0 ? " in" : "")}>
              {a.income > 0 ? `+${rupiah(a.income)}` : rupiah(0)}
            </span>
          </span>
          <span className="acc-wallet-stat">
            <span className="acc-wallet-stat-label">Keluar</span>
            <span className="acc-wallet-stat-val tabular">{rupiah(a.expense)}</span>
          </span>
        </div>
      </Link>
    </article>
  );
}

function ShareCard({ o, slots }: { o: AccountsOverview; slots: Map<number, number> }) {
  const [mode, setMode] = useState<ShareMode>("saldo");
  const navigate = useNavigate();

  const byName = new Map<string, number>();
  const slices: Slice[] = [];
  for (const a of o.accounts) {
    const value = mode === "saldo" ? a.balance : mode === "out" ? a.expense : a.income;
    if (value <= 0) continue;
    const slot = slots.get(a.id) ?? 1;
    const pct = mode === "saldo" ? a.balance_share_pct : mode === "out" ? a.share_pct : a.income_share_pct;
    byName.set(a.name, a.id);
    slices.push({ name: a.name, value, color: `var(--chart-${slot})`, slot, pct });
  }
  if (mode === "out" && o.unassigned && o.unassigned.expense > 0) {
    slices.push({ name: "Tanpa akun", value: o.unassigned.expense, color: "var(--chart-other)", slot: "other" });
  }
  if (mode === "in" && o.unassigned && o.unassigned.income > 0) {
    slices.push({ name: "Tanpa akun", value: o.unassigned.income, color: "var(--chart-other)", slot: "other" });
  }

  const total = mode === "saldo" ? o.positive_balance_total : mode === "out" ? o.total_out : o.total_in;
  const emptyMsg =
    mode === "saldo"
      ? "Belum ada akun dengan saldo positif."
      : mode === "out"
        ? "Belum ada pengeluaran di bulan ini."
        : "Belum ada pemasukan di bulan ini.";

  const hasNegative = mode === "saldo" && o.accounts.some((a) => a.balance < 0);

  return (
    <div className="card card-m">
      <div className="card-head">
        <h2 className="card-title">Porsi per akun</h2>
        <div className="mini-seg" role="tablist" aria-label="Mode porsi akun">
          <button type="button" role="tab" aria-selected={mode === "saldo"} className={mode === "saldo" ? "active" : ""} onClick={() => setMode("saldo")}>
            Saldo
          </button>
          <button type="button" role="tab" aria-selected={mode === "out"} className={mode === "out" ? "active" : ""} onClick={() => setMode("out")}>
            Keluar
          </button>
          <button type="button" role="tab" aria-selected={mode === "in"} className={mode === "in" ? "active" : ""} onClick={() => setMode("in")}>
            Masuk
          </button>
        </div>
      </div>

      {slices.length === 0 ? (
        <p className="hint">{emptyMsg}</p>
      ) : (
        <>
          <CategoryDonut
            slices={slices}
            total={total}
            ariaLabel={`Porsi ${mode} per akun`}
            onPick={(name) => {
              const id = byName.get(name);
              if (id !== undefined) navigate(`/akun/${id}`);
            }}
          />
          {hasNegative && (
            <p className="hint mt-2">Hanya menampilkan akun bersaldo positif.</p>
          )}
        </>
      )}
    </div>
  );
}

function TrendCard({ o, slots }: { o: AccountsOverview; slots: Map<number, number> }) {
  const [mode, setMode] = useState<TrendMode>("out");
  const sorted = [...o.accounts].sort((a, b) => a.id - b.id);
  const first = o.accounts[0]?.trend ?? [];
  const periods = first.map((t, i) => ({
    label: monthShort(t.month),
    parts: sorted.map((a) => ({
      key: a.id,
      name: a.name,
      value: mode === "out" ? (a.trend[i]?.expense ?? 0) : (a.trend[i]?.income ?? 0),
    })),
  }));
  const legend = sorted.map((a) => ({ id: a.id, name: a.name }));

  return (
    <div className="card card-m">
      <div className="card-head">
        <h2 className="card-title">Tren 6 bulan</h2>
        <div className="mini-seg" role="tablist" aria-label="Mode tren 6 bulan">
          <button type="button" role="tab" aria-selected={mode === "out"} className={mode === "out" ? "active" : ""} onClick={() => setMode("out")}>
            Keluar
          </button>
          <button type="button" role="tab" aria-selected={mode === "in"} className={mode === "in" ? "active" : ""} onClick={() => setMode("in")}>
            Masuk
          </button>
        </div>
      </div>

      {o.periods_with_data < 2 ? (
        <LowData shape="bars" action={{ label: "Catat transaksi", to: "/catat" }}>
          {`Muncul setelah 2 bulan punya catatan, kamu baru punya ${o.periods_with_data}.`}
        </LowData>
      ) : (
        <StackedBars
          periods={periods}
          slots={slots}
          legend={legend}
          ariaLabel={mode === "out" ? "Tren pengeluaran 6 bulan per akun" : "Tren pemasukan 6 bulan per akun"}
        />
      )}
    </div>
  );
}

function ArchiveSection({ accounts }: { accounts: Account[] }) {
  const save = useSaveAccount();
  const toast = useToast();
  const { refreshUser } = useAuth();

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
            <Link className="body" to={`/akun/${a.id}`}>
              <span className="desc">{a.name}</span>
              <span className="meta">{accountTypeLabel(a.type)}</span>
            </Link>
            <span className={"amt tabular" + (a.balance < 0 ? " neg" : "")}>{rupiahSigned(a.balance)}</span>
            <button className="btn btn-sm" disabled={save.isPending} onClick={() => restore(a)}>
              Aktifkan lagi
            </button>
          </div>
        ))}
      </div>
    </details>
  );
}
