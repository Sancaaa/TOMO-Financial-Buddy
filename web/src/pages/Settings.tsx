import { useState } from "react";
import { Link } from "react-router-dom";
import { ConfirmButton } from "../components/ConfirmSheet";
import { CATEGORY_ICONS, Icon, categoryIcon, type IconName } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { Sheet } from "../components/Sheet";
import { useToast } from "../components/Toast";
import { useAuth } from "../lib/auth";
import {
  CATEGORY_COLORS, categoryColorKey, categoryTone, slotTone, type CategoryColorKey,
} from "../lib/colors";
import { dateTimeLabel, rupiahShort } from "../lib/format";
import {
  useAccounts,
  useCategories,
  useChangePassword,
  useDeleteCategory,
  useLinkCode,
  useLogoutAll,
  useSaveCategory,
  useSessions,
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
    <section className="card stack">
      <div className="card-head">
        <h2 className="card-title">Telegram</h2>
        {linked && <span className="pill ico-txt"><Icon name="check" size={13} /> Tertaut</span>}
      </div>
      {linked ? (
        <>
          <p className="muted">Bot terhubung. Catat transaksi dan terima ringkasan langsung lewat chat.</p>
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
            className="btn btn-primary btn-sm self-start"
          >
            Buka Telegram
          </a>
          <p className="hint">
            Atau kirim <strong className="select-all">/link {code}</strong> ke bot (berlaku 15 menit).
          </p>
        </>
      ) : (
        <>
          <p className="muted">Hubungkan bot untuk mencatat transaksi dan menerima ringkasan harian lewat chat.</p>
          <button type="button" className="btn btn-primary btn-sm self-start" onClick={makeCode} disabled={linkCode.isPending}>
            {linkCode.isPending ? "Membuat kode…" : "Buat kode tautan"}
          </button>
        </>
      )}
    </section>
  );
}

function SecurityCard() {
  const { user } = useAuth();
  const { data: sessions } = useSessions();
  const logoutAll = useLogoutAll();
  const toast = useToast();
  const [pwOpen, setPwOpen] = useState(false);

  async function endOthers() {
    await logoutAll.mutateAsync();
    toast({ message: "Semua perangkat lain sudah dikeluarkan" });
  }

  const otherCount = (sessions ?? []).filter((s) => !s.current).length;

  return (
    <>
      <section className="card stack">
        <div className="card-head">
          <h2 className="card-title">Profil &amp; keamanan</h2>
          <span className="pill">{user?.is_admin ? "Admin" : "Anggota"}</span>
        </div>

        <div className="between wrap gap-2">
          <div className="stack-xs">
            <span className="hint">Masuk sebagai</span>
            <strong>{user?.username}</strong>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => setPwOpen(true)}>
            Ganti password
          </button>
        </div>

        {sessions && sessions.length > 0 && (
          <div className="settings-subsec stack-xs">
            <div className="between wrap gap-2">
              <span className="stat-label">Perangkat aktif ({sessions.length})</span>
              {otherCount > 0 && (
                <ConfirmButton
                  className="linkbtn danger-link"
                  title="Keluar dari semua perangkat lain?"
                  message={`${otherCount} perangkat lain harus masuk ulang. Perangkat ini tetap masuk.`}
                  confirmLabel="Keluar semua"
                  onConfirm={endOthers}
                  disabled={logoutAll.isPending}
                >
                  Keluar lainnya
                </ConfirmButton>
              )}
            </div>
            <ul className="notif-list">
              {sessions.map((s) => (
                <li key={s.id} className="notif-static">
                  <span className="notif-title">
                    {s.user_agent ? s.user_agent.slice(0, 56) : "Perangkat tidak dikenal"}
                    {s.current && <span className="pill ml">Perangkat ini</span>}
                  </span>
                  <span className="hint">Masuk {dateTimeLabel(s.created_at)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {pwOpen && <PasswordSheet onClose={() => setPwOpen(false)} />}
    </>
  );
}

function PasswordSheet({ onClose }: { onClose: () => void }) {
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
      toast({ message: "Password diperbarui. Perangkat lain otomatis keluar." });
      onClose();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Belum berhasil mengganti password.");
    }
  }

  return (
    <Sheet title="Ganti password" onClose={onClose}>
      <form className="stack" onSubmit={savePw}>
        <div className="field">
          <label htmlFor="pw-old">Password lama</label>
          <input id="pw-old" type="password" autoFocus value={oldPw} onChange={(e) => setOldPw(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="pw-new">Password baru (min. 8 karakter)</label>
          <input id="pw-new" type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} minLength={8} required />
        </div>
        {err && <div className="err">{err}</div>}
        <button type="submit" className="btn btn-primary btn-block" disabled={changePw.isPending || newPw.length < 8}>
          {changePw.isPending ? "Menyimpan…" : "Simpan password"}
        </button>
      </form>
    </Sheet>
  );
}

function DataCard() {
  const { data: accounts } = useAccounts();
  const { data: categories } = useCategories();
  return (
    <section className="card stack">
      <h2 className="card-title">Data &amp; ekspor</h2>
      <div className="row wrap gap-2">
        <a className="btn btn-sm ico-txt" href="/export" download>
          <Icon name="download" size={15} /> Transaksi (CSV)
        </a>
        <a className="btn btn-sm ico-txt" href="/export/all" download>
          <Icon name="download" size={15} /> Semua data (JSON)
        </a>
      </div>
      <p className="hint">
        TOMO v0.6.0 · {accounts?.length ?? 0} akun aktif · {categories?.length ?? 0} kategori
      </p>
    </section>
  );
}

/**
 * Pengaturan (D-57):
 *   - Header: "Pengaturan" on left; admin "Kelola user" button sits right beside NotificationBell.
 *   - Clean 2-column layout: Kategori (grouped Pengeluaran & Pemasukan with custom color & icon)
 *     on the left, Profil & keamanan + Telegram + Data & ekspor on the right.
 */
export function Settings() {
  const { user, logout } = useAuth();
  const { data: categories } = useCategories();
  const [editCat, setEditCat] = useState<Partial<Category> | null>(null);

  const expenseCats = (categories ?? []).filter((c) => c.type === "expense");
  const incomeCats = (categories ?? []).filter((c) => c.type === "income");

  function renderCatGrid(list: Category[]) {
    if (list.length === 0) return <p className="hint">Belum ada kategori.</p>;
    return (
      <div className="cat-manage-grid">
        {list.map((c) => {
          const tone = categoryTone(c.name, c.type === "income", c.color);
          return (
            <button
              key={c.id}
              type="button"
              className="cat-manage-item"
              onClick={() => setEditCat(c)}
            >
              <span
                className="cat-badge sm"
                style={{ "--tile-bg": tone.bg, "--tile-fg": tone.fg } as React.CSSProperties}
              >
                <Icon name={categoryIcon(c.icon, c.name)} size={18} />
              </span>
              <span className="cat-manage-body">
                <span className="cat-manage-name">{c.name}</span>
                {c.monthly_budget ? (
                  <span className="hint tabular">
                    {rupiahShort(c.monthly_budget)}/bln{c.budget_rollover ? " · rollover" : ""}
                  </span>
                ) : c.budget_rollover ? (
                  <span className="hint">Rollover aktif</span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <>
      <PageHead
        title="Pengaturan"
        right={
          user?.is_admin ? (
            <Link to="/admin" className="btn btn-sm ico-txt">
              <Icon name="users" size={16} />
              <span>Kelola user</span>
            </Link>
          ) : undefined
        }
      />

      <div className="settings-grid">
        <section className="card stack">
          <div className="card-head">
            <h2 className="card-title">Kategori</h2>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setEditCat({ type: "expense" })}
            >
              Tambah
            </button>
          </div>

          <div className="stack-xs">
            <span className="cat-group-label">Pengeluaran ({expenseCats.length})</span>
            {renderCatGrid(expenseCats)}
          </div>

          <div className="settings-subsec stack-xs">
            <span className="cat-group-label">Pemasukan ({incomeCats.length})</span>
            {renderCatGrid(incomeCats)}
          </div>
        </section>

        <div className="stack-md">
          <SecurityCard />
          <TelegramLinkCard />
          <DataCard />
        </div>
      </div>

      {/* the sidebar has Keluar from 768 px up; on mobile this is the only place */}
      <button type="button" className="btn btn-block show-mobile mt-3" onClick={logout}>
        <Icon name="logout" size={18} /> Keluar
      </button>

      {editCat && <CategorySheet cat={editCat} onClose={() => setEditCat(null)} />}
    </>
  );
}

function CategorySheet({ cat, onClose }: { cat: Partial<Category>; onClose: () => void }) {
  const save = useSaveCategory();
  const remove = useDeleteCategory();
  const toast = useToast();

  const [name, setName] = useState(cat.name ?? "");
  const [type, setType] = useState<"expense" | "income">(cat.type ?? "expense");
  const [icon, setIcon] = useState<IconName>(() => categoryIcon(cat.icon, cat.name));
  const [color, setColor] = useState<CategoryColorKey>(() =>
    categoryColorKey(cat.name, (cat.type ?? "expense") === "income", cat.color),
  );
  const [colorTouched, setColorTouched] = useState(Boolean(cat.id || cat.color));
  const [budget, setBudget] = useState(cat.monthly_budget ? String(cat.monthly_budget) : "");
  const [rollover, setRollover] = useState(cat.budget_rollover ?? false);

  const previewTone = slotTone(color);

  function switchType(next: "expense" | "income") {
    setType(next);
    if (!colorTouched) {
      setColor(next === "income" ? "income" : "makan");
    }
  }

  async function submit() {
    await save.mutateAsync({
      id: cat.id,
      body: {
        name: name.trim(),
        type,
        icon,
        color,
        monthly_budget: budget ? Number(budget) : null,
        budget_rollover: type === "expense" ? rollover : false,
      },
    });
    toast({ message: cat.id ? "Kategori diperbarui" : "Kategori ditambahkan" });
    onClose();
  }

  return (
    <Sheet title={cat.id ? "Ubah kategori" : "Kategori baru"} onClose={onClose}>
      <div className="cat-preview">
        <span
          className="cat-badge"
          style={{ "--tile-bg": previewTone.bg, "--tile-fg": previewTone.fg } as React.CSSProperties}
        >
          <Icon name={icon} size={22} />
        </span>
        <div className="stack-xs">
          <strong>{name.trim() || "Nama kategori"}</strong>
          <span className="hint">{type === "income" ? "Pemasukan" : "Pengeluaran"}</span>
        </div>
      </div>

      <div className="field">
        <label htmlFor="c-name">Nama</label>
        <input id="c-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Olahraga" />
      </div>

      <div className="seg seg-sm">
        <button type="button" className={type === "expense" ? "active" : ""} onClick={() => switchType("expense")}>
          Pengeluaran
        </button>
        <button type="button" className={type === "income" ? "active" : ""} onClick={() => switchType("income")}>
          Pemasukan
        </button>
      </div>

      <div className="field">
        <span className="field-label">Warna</span>
        <div className="color-pick" role="radiogroup" aria-label="Pilih warna kategori">
          {CATEGORY_COLORS.map((c) => {
            const t = slotTone(c.key);
            const active = color === c.key;
            return (
              <button
                key={c.key}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={c.label}
                title={c.label}
                className={"color-swatch-btn" + (active ? " active" : "")}
                style={{ "--tile-bg": t.bg, "--tile-fg": t.fg } as React.CSSProperties}
                onClick={() => {
                  setColor(c.key);
                  setColorTouched(true);
                }}
              >
                <span className="color-swatch-dot" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>

      <div className="field">
        <span className="field-label">Simbol</span>
        <div className="icon-pick" role="radiogroup" aria-label="Pilih simbol kategori">
          {CATEGORY_ICONS.map((ic) => {
            const active = icon === ic.key;
            return (
              <button
                key={ic.key}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={ic.label}
                title={ic.label}
                className={"icon-pick-btn" + (active ? " active" : "")}
                style={
                  active
                    ? ({ background: previewTone.bg, color: previewTone.fg, borderColor: previewTone.fg } as React.CSSProperties)
                    : undefined
                }
                onClick={() => setIcon(ic.key)}
              >
                <Icon name={ic.key} size={18} />
              </button>
            );
          })}
        </div>
      </div>

      <div className="field">
        <label htmlFor="c-budget">Budget bulanan (Rp, boleh kosong)</label>
        <input
          id="c-budget"
          inputMode="numeric"
          placeholder="0"
          value={budget}
          onChange={(e) => setBudget(e.target.value.replace(/\D/g, ""))}
        />
      </div>

      {type === "expense" && (
        <label className="check">
          <input type="checkbox" checked={rollover} onChange={(e) => setRollover(e.target.checked)} />
          Sisa budget bulan lalu ikut ke bulan ini
        </label>
      )}

      <div className="edit-actions">
        <button
          type="button"
          className="btn btn-primary edit-save"
          onClick={submit}
          disabled={save.isPending || !name.trim()}
        >
          Simpan
        </button>
        {cat.id && (
          <ConfirmButton
            className="btn btn-danger"
            title="Hapus kategori?"
            message={`Kategori "${cat.name}" dihapus. Transaksi lama tetap ada, tetapi budget dan aturan tebakan kategori ini ikut terhapus.`}
            confirmLabel="Hapus"
            onConfirm={async () => {
              await remove.mutateAsync(cat.id!);
              toast({ message: "Kategori dihapus" });
              onClose();
            }}
          >
            Hapus
          </ConfirmButton>
        )}
      </div>
    </Sheet>
  );
}
