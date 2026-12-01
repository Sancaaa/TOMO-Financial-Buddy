import { useState } from "react";
import { Sheet } from "./Sheet";
import { useToast } from "./Toast";
import { rupiahSigned } from "../lib/format";
import { useAdjustAccount, useSaveAccount } from "../lib/queries";
import type { Account } from "../lib/types";

/**
 * New account (name, type, opening saldo) or rename / retype an existing one. An existing
 * account has no saldo field here: a saldo is changed with "Sesuaikan saldo", which leaves a
 * visible adjustment row (D-48), never silently.
 */
export function AccountSheet({ acc, onClose }: { acc: Partial<Account>; onClose: () => void }) {
  const save = useSaveAccount();
  const [name, setName] = useState(acc.name ?? "");
  const [type, setType] = useState<Account["type"]>(acc.type ?? "cash");
  const [balance, setBalance] = useState("");
  const [err, setErr] = useState("");

  async function submit() {
    setErr("");
    try {
      await save.mutateAsync({
        id: acc.id,
        body: acc.id ? { name, type } : { name, type, balance: balance ? Number(balance) : 0 },
      });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Belum tersimpan. Coba lagi ya.");
    }
  }

  return (
    <Sheet title={acc.id ? "Ubah akun" : "Akun baru"} onClose={onClose}>
      <div className="field">
        <label htmlFor="a-name">Nama</label>
        <input id="a-name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="a-type">Jenis</label>
        <select id="a-type" value={type} onChange={(e) => setType(e.target.value as Account["type"])}>
          <option value="cash">Cash</option>
          <option value="bank">Bank</option>
          <option value="ewallet">E-wallet</option>
        </select>
      </div>
      {!acc.id && (
        <div className="field">
          <label htmlFor="a-balance">Saldo awal (Rp)</label>
          <input id="a-balance" inputMode="numeric" value={balance} onChange={(e) => setBalance(e.target.value.replace(/\D/g, ""))} />
        </div>
      )}
      {err && <div className="err">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={submit} disabled={save.isPending || !name.trim()}>
        Simpan
      </button>
    </Sheet>
  );
}

/**
 * "Sesuaikan saldo": user enters the real saldo shown in their bank/e-wallet app; the server
 * records the difference as a visible adjustment row (neither income nor expense, D-48).
 */
export function AdjustSheet({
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
        penyesuaian tanpa mengubah laporan pemasukan/pengeluaran.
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
