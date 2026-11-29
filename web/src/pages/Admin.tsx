import { useState } from "react";
import { ConfirmButton } from "../components/ConfirmSheet";
import { PageHead } from "../components/PageHead";
import { Icon } from "../components/Icon";
import { Sheet } from "../components/Sheet";
import { useToast } from "../components/Toast";
import {
  useAdminUsers,
  useCreateUser,
  useDeleteUser,
  useUpdateUser,
} from "../lib/queries";
import { useAuth } from "../lib/auth";
import type { AdminUser } from "../lib/types";

export function Admin() {
  const { user: me } = useAuth();
  const { data: users } = useAdminUsers();
  const create = useCreateUser();
  const toast = useToast();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await create.mutateAsync({ username, password, is_admin: isAdmin });
      toast({ message: `User "${username}" dibuat` });
      setUsername("");
      setPassword("");
      setIsAdmin(false);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "User belum bisa dibuat. Cek username dan passwordnya.");
    }
  }

  return (
    <>
      <PageHead title="Kelola user" />

      <div className="cols">
        <div className="col">
          <form className="card stack" onSubmit={submit}>
            <h2 className="card-title">Tambah user baru</h2>
            <div className="field">
              <label htmlFor="u-name">Username</label>
              <input
                id="u-name"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="off"
              />
            </div>
            <div className="field">
              <label htmlFor="u-pass">Password (minimal 8 karakter)</label>
              <input
                id="u-pass"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
              />
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={isAdmin}
                onChange={(e) => setIsAdmin(e.target.checked)}
              />
              Jadikan admin
            </label>
            {err && <div className="err">{err}</div>}
            <button
              className="btn btn-primary btn-block"
              disabled={create.isPending || !username || password.length < 8}
            >
              {create.isPending ? "Membuat…" : "Buat user"}
            </button>
          </form>
        </div>

        <div className="col">
          <div className="card">
            <h2 className="card-title">{(users ?? []).length} user</h2>
            <div className="txlist">
              {(users ?? []).map((u) => (
                <UserRow key={u.id} u={u} selfId={me?.id} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function UserRow({ u, selfId }: { u: AdminUser; selfId?: number }) {
  const remove = useDeleteUser();
  const [resetting, setResetting] = useState(false);

  return (
    <div className="tx static">
      <span className={"cat-badge " + (u.is_admin ? "admin" : "")}>
        <Icon name={u.is_admin ? "award" : "wallet"} size={20} />
      </span>
      <span className="body">
        <span className="desc">
          {u.username}
          {u.id === selfId && <span className="pill ml">Kamu</span>}
        </span>
        <span className="meta">
          {u.is_admin ? "Admin, " : ""}
          {u.tx_count} transaksi, Telegram {u.telegram_linked ? "tertaut" : "belum tertaut"}
        </span>
      </span>
      <span className="actions">
        <button className="btn btn-sm" onClick={() => setResetting(true)}>Reset password</button>
        {u.id !== selfId && (
          <ConfirmButton
            title="Hapus user?"
            message={`User "${u.username}" dihapus beserta semua datanya. Ini tidak bisa dibatalkan.`}
            confirmLabel="Hapus user"
            onConfirm={() => remove.mutateAsync(u.id)}
          >
            Hapus
          </ConfirmButton>
        )}
      </span>
      {resetting && <ResetPasswordSheet u={u} onClose={() => setResetting(false)} />}
    </div>
  );
}

// Replaces the browser's prompt()/alert(): a sheet in the app's own look, with the error shown
// where the user is looking.
function ResetPasswordSheet({ u, onClose }: { u: AdminUser; onClose: () => void }) {
  const update = useUpdateUser();
  const toast = useToast();
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await update.mutateAsync({ id: u.id, body: { password: pw } });
      toast({ message: `Password "${u.username}" sudah direset` });
      onClose();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Password belum bisa direset. Coba lagi ya.");
    }
  }

  return (
    <Sheet title={`Reset password ${u.username}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="field">
          <label htmlFor="rp">Password baru (minimal 8 karakter)</label>
          <input id="rp" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
        </div>
        {err && <div className="err">{err}</div>}
        <button className="btn btn-primary btn-block" disabled={update.isPending || pw.length < 8}>
          {update.isPending ? "Menyimpan…" : "Simpan password"}
        </button>
      </form>
    </Sheet>
  );
}
