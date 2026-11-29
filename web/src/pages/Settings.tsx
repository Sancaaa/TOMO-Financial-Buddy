import { useState } from "react";
import { Link } from "react-router-dom";
import { ConfirmButton } from "../components/ConfirmSheet";
import { Sheet } from "../components/Sheet";
import { PageHead } from "../components/PageHead";
import { Icon, categoryIcon } from "../components/Icon";
import { categoryTone } from "../lib/colors";
import { rupiah } from "../lib/format";
import { useAuth } from "../lib/auth";
import {
  useAccounts,
  useCategories,
  useDeleteAccount,
  useDeleteCategory,
  useLinkCode,
  useSaveAccount,
  useSaveCategory,
  useUnlinkTelegram,
} from "../lib/queries";
import type { Account, Category } from "../lib/types";

function TelegramLinkCard() {
  const { user, refreshUser } = useAuth();
  const linkCode = useLinkCode();
  const unlink = useUnlinkTelegram();
  const [code, setCode] = useState<string | null>(null);

  const linked = Boolean(user?.telegram_chat_id);

  async function makeCode() {
    const r = await linkCode.mutateAsync();
    setCode(r.code);
  }
  async function doUnlink() {
    await unlink.mutateAsync();
    setCode(null);
    refreshUser();
  }

  return (
    <div className="card stack">
      <div className="card-head">
        <h2 className="card-title">Tautkan Telegram</h2>
        {linked && <span className="pill ico-txt"><Icon name="check" size={13} /> Tertaut</span>}
      </div>
      {linked ? (
        <>
          <p className="muted">Bot Telegram terhubung ke akun ini. Kamu bisa mencatat lewat chat.</p>
          <ConfirmButton
            className="btn btn-danger btn-sm self-start"
            title="Putuskan tautan Telegram?"
            message="Bot tidak akan bisa mencatat atau mengirim ringkasan ke akun ini lagi. Kamu bisa menautkannya kembali kapan saja."
            confirmLabel="Putuskan"
            onConfirm={doUnlink}
            disabled={unlink.isPending}
          >
            Putuskan tautan
          </ConfirmButton>
        </>
      ) : code ? (
        <>
          <p className="muted">Buka tautan ini untuk menghubungkan akun lewat Telegram:</p>
          <a
            href={`https://t.me/TOMOFinance_BOT?start=${code}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary"
          >
            Buka Telegram
          </a>
          <p className="hint">
            Atau kirim kode ini ke bot: <strong className="select-all">/link {code}</strong>.
            Kode berlaku 15 menit. Setelah terkirim, buka ulang halaman ini.
          </p>
        </>
      ) : (
        <>
          <p className="muted">Hubungkan Telegram supaya bisa mencatat transaksi dan menerima ringkasan harian lewat chat.</p>
          <button className="btn btn-primary self-start" onClick={makeCode} disabled={linkCode.isPending}>
            {linkCode.isPending ? "Membuat kode…" : "Buat kode tautan"}
          </button>
        </>
      )}
    </div>
  );
}

function AdminLinkCard() {
  const { user } = useAuth();
  if (!user?.is_admin) return null;
  return (
    <Link to="/admin" className="card pad-sm between link-card">
      <span className="ico-txt"><Icon name="award" size={18} /> Kelola user</span>
      <span className="hint">Buka</span>
    </Link>
  );
}

// "Pengaturan" = what you set once (categories, accounts, Telegram, users).
// What you plan every month (budget, cycle, recurring, goals) is on /rencana.
export function Settings() {
  const { logout } = useAuth();
  const { data: categories } = useCategories();
  const { data: accounts } = useAccounts();
  const [editCat, setEditCat] = useState<Partial<Category> | null>(null);
  const [editAcc, setEditAcc] = useState<Partial<Account> | null>(null);

  return (
    <>
      <PageHead title="Pengaturan" />

      <div className="cols">
        <div className="col">
          <AdminLinkCard />
          <TelegramLinkCard />
          <div className="card">
            <div className="card-head">
              <h2 className="card-title">Akun</h2>
              <button className="btn btn-sm" onClick={() => setEditAcc({ type: "cash" })}>Tambah</button>
            </div>
            <div className="txlist">
              {(accounts ?? []).map((a) => (
                <button key={a.id} className="tx" onClick={() => setEditAcc(a)}>
                  <span className="body">
                    <span className="desc">{a.name}</span>
                    <span className="meta">{a.type === "ewallet" ? "E-wallet" : a.type === "bank" ? "Bank" : "Cash"}</span>
                  </span>
                  <span className="amt tabular">{rupiah(a.balance)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="col">
          <div className="card">
            <div className="card-head">
              <h2 className="card-title">Kategori</h2>
              <button className="btn btn-sm" onClick={() => setEditCat({ type: "expense" })}>Tambah</button>
            </div>
            <div className="txlist">
              {(categories ?? []).map((c) => {
                const tone = categoryTone(c.name, c.type === "income");
                return (
                  <button key={c.id} className="tx" onClick={() => setEditCat(c)}>
                    <span className="cat-badge" style={{ "--tile-bg": tone.bg, "--tile-fg": tone.fg } as React.CSSProperties}>
                      <Icon name={categoryIcon(c.icon, c.name)} size={20} />
                    </span>
                    <span className="body">
                      <span className="desc">{c.name}</span>
                      <span className="meta">
                        {c.type === "income" ? "Pemasukan" : "Pengeluaran"}
                        {c.monthly_budget ? `, budget ${rupiah(c.monthly_budget)}` : ""}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* the sidebar has Keluar from 768 px up; on mobile this is the only place */}
      <button className="btn btn-block show-mobile" onClick={logout}>
        <Icon name="logout" size={18} /> Keluar
      </button>

      {editCat && <CategorySheet cat={editCat} onClose={() => setEditCat(null)} />}
      {editAcc && <AccountSheet acc={editAcc} onClose={() => setEditAcc(null)} />}
    </>
  );
}

function CategorySheet({ cat, onClose }: { cat: Partial<Category>; onClose: () => void }) {
  const save = useSaveCategory();
  const remove = useDeleteCategory();
  const [name, setName] = useState(cat.name ?? "");
  const [type, setType] = useState<"expense" | "income">(cat.type ?? "expense");
  const [budget, setBudget] = useState(cat.monthly_budget ? String(cat.monthly_budget) : "");
  const [rollover, setRollover] = useState(cat.budget_rollover ?? false);

  async function submit() {
    await save.mutateAsync({
      id: cat.id,
      body: {
        name,
        type,
        monthly_budget: budget ? Number(budget) : null,
        budget_rollover: rollover,
      },
    });
    onClose();
  }

  return (
    <Sheet title={cat.id ? "Ubah kategori" : "Kategori baru"} onClose={onClose}>
      <div className="field">
        <label htmlFor="c-name">Nama</label>
        <input id="c-name" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="seg">
        <button className={type === "expense" ? "active" : ""} onClick={() => setType("expense")}>Pengeluaran</button>
        <button className={type === "income" ? "active" : ""} onClick={() => setType("income")}>Pemasukan</button>
      </div>
      <div className="field">
        <label htmlFor="c-budget">Budget bulanan (Rp, boleh kosong)</label>
        <input id="c-budget" inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value.replace(/\D/g, ""))} />
      </div>
      {type === "expense" && (
        <label className="check">
          <input type="checkbox" checked={rollover} onChange={(e) => setRollover(e.target.checked)} />
          Sisa budget bulan lalu ditambahkan ke bulan ini
        </label>
      )}
      <button className="btn btn-primary btn-block" onClick={submit} disabled={save.isPending || !name}>Simpan</button>
      {cat.id && (
        <ConfirmButton
          className="btn btn-danger btn-block"
          title="Hapus kategori?"
          message={`Kategori "${cat.name}" dihapus. Transaksi lama tetap ada tanpa kategori, tetapi budget dan aturan tebakan kategori ini ikut terhapus.`}
          confirmLabel="Hapus"
          onConfirm={async () => {
            await remove.mutateAsync(cat.id!);
            onClose();
          }}
        >
          Hapus
        </ConfirmButton>
      )}
    </Sheet>
  );
}

function AccountSheet({ acc, onClose }: { acc: Partial<Account>; onClose: () => void }) {
  const save = useSaveAccount();
  const remove = useDeleteAccount();
  const [name, setName] = useState(acc.name ?? "");
  const [type, setType] = useState<Account["type"]>(acc.type ?? "cash");
  const [balance, setBalance] = useState(acc.balance ? String(acc.balance) : "");

  async function submit() {
    await save.mutateAsync({
      id: acc.id,
      body: { name, type, balance: balance ? Number(balance) : 0 },
    });
    onClose();
  }

  return (
    <Sheet title={acc.id ? "Ubah akun" : "Akun baru"} onClose={onClose}>
      <div className="field">
        <label htmlFor="a-name">Nama</label>
        <input id="a-name" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="a-type">Jenis</label>
        <select id="a-type" value={type} onChange={(e) => setType(e.target.value as Account["type"])}>
          <option value="cash">Cash</option>
          <option value="bank">Bank</option>
          <option value="ewallet">E-wallet</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="a-balance">Saldo (Rp)</label>
        <input id="a-balance" inputMode="numeric" value={balance} onChange={(e) => setBalance(e.target.value.replace(/\D/g, ""))} />
      </div>
      <button className="btn btn-primary btn-block" onClick={submit} disabled={save.isPending || !name}>Simpan</button>
      {acc.id && (
        <ConfirmButton
          className="btn btn-danger btn-block"
          title="Hapus akun?"
          message={`Akun "${acc.name}" dihapus. Transaksi di akun ini ikut kehilangan akunnya, jadi saldo total bisa berubah.`}
          confirmLabel="Hapus"
          onConfirm={async () => {
            await remove.mutateAsync(acc.id!);
            onClose();
          }}
        >
          Hapus
        </ConfirmButton>
      )}
    </Sheet>
  );
}
