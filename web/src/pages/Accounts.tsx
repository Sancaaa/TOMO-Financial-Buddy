import { useState } from "react";
import { ConfirmButton } from "../components/ConfirmSheet";
import { Sheet } from "../components/Sheet";
import { PageHead } from "../components/PageHead";
import { useAuth } from "../lib/auth";
import { rupiah, rupiahSigned } from "../lib/format";
import { useAccounts, useDeleteAccount, useNetWorth, useSaveAccount } from "../lib/queries";
import type { Account } from "../lib/types";

// "Akun" (pages.md 3.5, first step): the accounts card that used to sit in Pengaturan, with the
// total saldo above it. The analysis blocks of 3.5 come in a later milestone.
export function Accounts() {
  const { data: accounts } = useAccounts();
  const netWorth = useNetWorth();
  const { user } = useAuth();
  const [editAcc, setEditAcc] = useState<Partial<Account> | null>(null);

  return (
    <>
      <PageHead title="Akun" period strip />

      <div className="card-grid">
        <div className="card card-l">
          <h2 className="card-title">Saldo</h2>
          {netWorth.data ? (
            <div className="stat">
              <div className="stat-label">Total semua akun</div>
              <div className="stat-value hero">{rupiahSigned(netWorth.data.total)}</div>
              <div className="stat-caption">Dijumlah dari {netWorth.data.accounts.length} akun di bawah.</div>
            </div>
          ) : (
            <div className="skeleton skeleton-sm" aria-hidden="true" />
          )}
        </div>

        <div className="card card-l">
          <div className="card-head">
            <h2 className="card-title">Akun</h2>
            <button className="btn btn-sm" onClick={() => setEditAcc({ type: "cash" })}>Tambah</button>
          </div>
          <div className="txlist">
            {(accounts ?? []).map((a) => (
              <button key={a.id} className="tx" onClick={() => setEditAcc(a)}>
                <span className="body">
                  <span className="desc">
                    {a.name}
                    {a.id === user?.default_account_id && <span className="pill ml">utama</span>}
                  </span>
                  <span className="meta">{a.type === "ewallet" ? "E-wallet" : a.type === "bank" ? "Bank" : "Cash"}</span>
                </span>
                <span className="amt tabular">{rupiah(a.balance)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {editAcc && <AccountSheet acc={editAcc} onClose={() => setEditAcc(null)} />}
    </>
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
