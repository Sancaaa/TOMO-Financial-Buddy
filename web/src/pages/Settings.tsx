import { useState } from "react";
import { Link } from "react-router-dom";
import { ConfirmButton } from "../components/ConfirmSheet";
import { Sheet } from "../components/Sheet";
import { PageHead } from "../components/PageHead";
import { Icon, categoryIcon } from "../components/Icon";
import { categoryTone } from "../lib/colors";
import { dateTimeLabel, rupiah } from "../lib/format";
import { useAuth } from "../lib/auth";
import { useToast } from "../components/Toast";
import {
  useAccounts,
  useCategories,
  useChangePassword,
  useDeleteCategory,
  useLinkCode,
  useLogoutAll,
  useSaveCategory,
  useSessions,
  useSetDefaultAccount,
  useUnlinkTelegram,
} from "../lib/queries";
import type { Category } from "../lib/types";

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

// "Akun utama untuk catat cepat" (FR-6.8): the account Catat Cepat, the bot and the receipt
// flow use when none is named. The select shows what /auth/me resolved (the chosen account,
// else the first one), so it is never blank while there are accounts.
function DefaultAccountCard() {
  const { user, refreshUser } = useAuth();
  const { data: accounts } = useAccounts();
  const setDefault = useSetDefaultAccount();
  const toast = useToast();
  const [err, setErr] = useState("");

  if (!accounts || accounts.length === 0) return null;

  async function change(id: number) {
    setErr("");
    try {
      await setDefault.mutateAsync(id);
      refreshUser();
      toast({ message: "Tersimpan" });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Belum tersimpan. Coba lagi ya.");
    }
  }

  return (
    <div className="card stack">
      <h2 className="card-title">Catat cepat</h2>
      <div className="field">
        <label htmlFor="default-account">Akun utama untuk catat cepat</label>
        <select
          id="default-account"
          value={user?.default_account_id ?? ""}
          disabled={setDefault.isPending}
          onChange={(e) => void change(Number(e.target.value))}
        >
          {(accounts ?? []).map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
        <span className="hint">Dipakai kalau kamu tidak memilih akun, juga oleh bot Telegram dan foto struk.</span>
      </div>
      {err && <div className="err">{err}</div>}
    </div>
  );
}

function SecurityCard() {
  const { user } = useAuth();
  const { data: sessions } = useSessions();
  const logoutAll = useLogoutAll();
  const changePw = useChangePassword();
  const toast = useToast();
  const [oldPw, setOldPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [err, setErr] = useState("");

  async function savePw(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await changePw.mutateAsync({ old_password: oldPw, new_password: newPw });
      setOldPw("");
      setNewPw("");
      toast({ message: "Password diperbarui. Perangkat lain otomatis keluar." });
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Belum berhasil mengganti password.");
    }
  }

  async function endOthers() {
    await logoutAll.mutateAsync();
    toast({ message: "Semua perangkat lain sudah dikeluarkan" });
  }

  const otherCount = (sessions ?? []).filter((s) => !s.current).length;

  return (
    <div className="card stack">
      <div className="card-head">
        <h2 className="card-title">Profil &amp; keamanan</h2>
        <span className="pill">{user?.is_admin ? "Admin" : "Anggota"}</span>
      </div>
      <p className="muted">Masuk sebagai <strong>{user?.username}</strong>.</p>

      <form className="stack-xs" onSubmit={savePw}>
        <div className="field">
          <label htmlFor="pw-old">Password lama</label>
          <input id="pw-old" type="password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="pw-new">Password baru (min. 8 karakter)</label>
          <input id="pw-new" type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} minLength={8} required />
        </div>
        {err && <div className="err">{err}</div>}
        <button className="btn btn-sm self-start" disabled={changePw.isPending || newPw.length < 8}>
          {changePw.isPending ? "Menyimpan…" : "Ganti password"}
        </button>
      </form>

      {sessions && sessions.length > 0 && (
        <div className="stack-xs mt-2">
          <span className="stat-label">Perangkat yang sedang masuk ({sessions.length})</span>
          <ul className="notif-list">
            {sessions.map((s) => (
              <li key={s.id} className="notif-static">
                <span className="notif-title">
                  {s.user_agent ? s.user_agent.slice(0, 64) : "Perangkat tidak dikenal"}
                  {s.current && <span className="pill ml">Perangkat ini</span>}
                </span>
                <span className="hint">Masuk {dateTimeLabel(s.created_at)}</span>
              </li>
            ))}
          </ul>
          {otherCount > 0 && (
            <ConfirmButton
              className="btn btn-danger btn-sm self-start"
              title="Keluar dari semua perangkat lain?"
              message={`${otherCount} perangkat lain harus masuk ulang. Perangkat ini tetap masuk.`}
              confirmLabel="Keluar semua"
              onConfirm={endOthers}
              disabled={logoutAll.isPending}
            >
              Keluar dari semua perangkat
            </ConfirmButton>
          )}
        </div>
      )}
    </div>
  );
}

function DataCard() {
  const { data: accounts } = useAccounts();
  const { data: categories } = useCategories();
  return (
    <div className="card stack">
      <h2 className="card-title">Data &amp; versi</h2>
      <div className="row wrap gap-2">
        <a className="btn btn-sm" href="/export" download>Ekspor transaksi (CSV)</a>
        <a className="btn btn-sm" href="/export/all" download>Ekspor semua data (JSON)</a>
      </div>
      <p className="hint">
        TOMO v0.6.0 · {accounts?.length ?? 0} akun aktif · {categories?.length ?? 0} kategori.
      </p>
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

// "Pengaturan" = what you set once (categories, Telegram, users). Accounts moved to /akun.
// What you plan every month (budget, cycle, recurring, goals) is on /rencana.
export function Settings() {
  const { logout } = useAuth();
  const { data: categories } = useCategories();
  const [editCat, setEditCat] = useState<Partial<Category> | null>(null);

  return (
    <>
      <PageHead title="Pengaturan" />

      <div className="cols">
        <div className="col">
          <AdminLinkCard />
          <SecurityCard />
          <DefaultAccountCard />
          <TelegramLinkCard />
          <DataCard />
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
