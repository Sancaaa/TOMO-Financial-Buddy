import { useState } from "react";
import { ConfirmButton } from "./ConfirmSheet";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";
import { Tomato } from "./Tomato";
import { useToast } from "./Toast";
import { dateLabel, rupiah, shortDate } from "../lib/format";
import { GOAL_ICONS, KIND_LABEL, PRIORITY_LABEL, goalEtaLine, goalNeedLine } from "../lib/plan";
import { useAccounts, useAccountsAll, useContributeGoal, useDeleteGoal, useGoalDeposits, useGoals, useSaveGoal } from "../lib/queries";
import type { GoalKind, SavingGoal } from "../lib/types";

/** A ring that fills to the percentage the server sent (`pct`); the arc length is drawing, not money. */
export function GoalRing({ pct, size = 64, children }: { pct: number; size?: number; children?: React.ReactNode }) {
  const stroke = 7;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const shown = Math.min(100, Math.max(0, pct));
  return (
    <span className="goalring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${pct}% terkumpul`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-sunken)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--leaf-500)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(shown / 100) * c} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="goalring-in">{children ?? `${pct}%`}</span>
    </span>
  );
}

export function GoalIcon({ goal, size = 24 }: { goal: Pick<SavingGoal, "icon">; size?: number }) {
  return goal.icon ? <span className="goal-emoji" aria-hidden="true">{goal.icon}</span> : <Icon name="target" size={size} />;
}

/**
 * Target & dana sisihan (pages.md 3.6, 6.4): a grid of goal cards. The ring, "sisa", "perlu … per
 * periode" and "perkiraan tercapai" are the server's numbers and words. A card opens the goal's
 * detail with its deposit history; "Tambah tabungan" is on the card itself.
 */
export function PlanGoals() {
  const goals = useGoals();
  const [edit, setEdit] = useState<Partial<SavingGoal> | null>(null);
  const [detail, setDetail] = useState<number | null>(null);
  const [contribute, setContribute] = useState<{ goal: SavingGoal; mode: "add" | "withdraw" } | null>(null);

  const list = goals.data ?? [];
  const open = list.find((g) => g.id === detail) ?? null;

  return (
    <>
      <div className="toolbar">
        <button className="btn btn-primary btn-sm" onClick={() => setEdit({})}>Tambah target</button>
      </div>

      {goals.isLoading ? (
        <div className="skeleton skeleton-md" aria-busy="true" />
      ) : list.length === 0 ? (
        <div className="card empty-state">
          <Tomato size={72} />
          <p>Belum ada target atau dana sisihan.</p>
          <p className="hint">Target untuk laptop atau liburan, dana sisihan untuk Lebaran, uang sekolah, atau pajak motor.</p>
          <button className="btn btn-primary" onClick={() => setEdit({})}>Buat yang pertama</button>
        </div>
      ) : (
        <div className="goalgrid">
          {list.map((g) => (
            <GoalCard
              key={g.id}
              goal={g}
              onOpen={() => setDetail(g.id)}
              onAdd={() => setContribute({ goal: g, mode: "add" })}
              onEdit={() => setEdit(g)}
            />
          ))}
        </div>
      )}

      {open && (
        <GoalDetail
          goal={open}
          onClose={() => setDetail(null)}
          onContribute={(mode) => {
            setDetail(null);
            setContribute({ goal: open, mode });
          }}
          onEdit={() => {
            setDetail(null);
            setEdit(open);
          }}
        />
      )}
      {edit && <GoalSheet goal={edit} onClose={() => setEdit(null)} />}
      {contribute && <ContributeSheet goal={contribute.goal} initial={contribute.mode} onClose={() => setContribute(null)} />}
    </>
  );
}

function GoalCard({ goal: g, onOpen, onAdd, onEdit }: { goal: SavingGoal; onOpen: () => void; onAdd: () => void; onEdit: () => void }) {
  const save = useSaveGoal();
  const toast = useToast();
  const need = goalNeedLine(g);

  async function toggleReserve(on: boolean) {
    try {
      await save.mutateAsync({ id: g.id, body: { reserve_in_safe: on } });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : "Gagal mengubah" });
    }
  }

  return (
    <article className="card goalcard">
      <div className="goalcard-head">
        <GoalIcon goal={g} />
        <div className="goalcard-title">
          <h3>{g.name}</h3>
          <span className="hint">{PRIORITY_LABEL[g.priority]}</span>
        </div>
        {g.kind === "sisihan" && <span className="pill pill-quiet">{KIND_LABEL.sisihan}</span>}
      </div>

      <div className="goalcard-body">
        <GoalRing pct={g.pct} />
        <div className="goalcard-nums">
          <span className="stat-value row">{rupiah(g.saved_amount)}</span>
          <span className="hint">dari {rupiah(g.target_amount)}</span>
          {!g.achieved && <span className="stat-caption">sisa {rupiah(g.remaining)}</span>}
        </div>
      </div>

      <div className="stack-xs">
        {need && <span className="stat-caption">{need}</span>}
        <span className="stat-caption">{goalEtaLine(g)}</span>
        {g.target_date && <span className="hint">Target {shortDate(g.target_date)}</span>}
      </div>

      <label className="check goalcard-reserve">
        <input type="checkbox" checked={g.reserve_in_safe} disabled={save.isPending} onChange={(e) => toggleReserve(e.target.checked)} />
        Disisihkan dari sisa aman
      </label>

      <div className="actions goalcard-actions">
        <button className="btn btn-sm btn-primary" onClick={onAdd}>Tambah tabungan</button>
        <button className="btn btn-sm" onClick={onOpen}>Rincian</button>
        <button className="btn btn-sm btn-ghost" onClick={onEdit}>Ubah</button>
      </div>
    </article>
  );
}

function GoalDetail({
  goal: g,
  onClose,
  onContribute,
  onEdit,
}: {
  goal: SavingGoal;
  onClose: () => void;
  onContribute: (mode: "add" | "withdraw") => void;
  onEdit: () => void;
}) {
  const deposits = useGoalDeposits(g.id);
  const del = useDeleteGoal();
  const need = goalNeedLine(g);

  return (
    <Sheet title={g.name} onClose={onClose}>
      <div className="goalcard-body">
        <GoalRing pct={g.pct} size={84} />
        <div className="goalcard-nums">
          <span className="stat-value mid">{rupiah(g.saved_amount)}</span>
          <span className="hint">dari {rupiah(g.target_amount)}</span>
          <span className="pill pill-quiet">{KIND_LABEL[g.kind]}</span>
        </div>
      </div>
      <div className="stack-xs">
        {!g.achieved && <span>Sisa {rupiah(g.remaining)}</span>}
        {need && <span>{need}</span>}
        <span>{goalEtaLine(g)}</span>
        {g.target_date && <span className="hint">Target {shortDate(g.target_date)}</span>}
        <span className="hint">{PRIORITY_LABEL[g.priority]}</span>
      </div>

      <div className="actions">
        <button className="btn btn-primary btn-sm" onClick={() => onContribute("add")}>Tambah tabungan</button>
        <button className="btn btn-sm" onClick={() => onContribute("withdraw")} disabled={g.saved_amount <= 0}>Tarik</button>
        <button className="btn btn-sm btn-ghost" onClick={onEdit}>Ubah</button>
      </div>

      <h4 className="card-title">Riwayat</h4>
      {deposits.isLoading ? (
        <div className="skeleton skeleton-sm" aria-busy="true" />
      ) : (deposits.data ?? []).length === 0 ? (
        <p className="hint">Belum ada setoran yang tercatat. Setoran sebelum fitur ini tidak ikut tampil.</p>
      ) : (
        <ul className="deplist">
          {(deposits.data ?? []).map((d) => (
            <li key={d.id}>
              <span>{dateLabel(d.occurred_at)}</span>
              <span className="muted">{d.amount < 0 ? "Tarik" : "Tabung"}</span>
              <span className="tabular">{d.amount < 0 ? "−" : "+"}{rupiah(Math.abs(d.amount))}</span>
            </li>
          ))}
        </ul>
      )}

      <ConfirmButton
        title="Hapus target?"
        message={`Target "${g.name}" dihapus beserta riwayat setorannya. Uang yang sudah kamu pindahkan ke akun tabungan tetap di akunnya.`}
        confirmLabel="Hapus"
        onConfirm={async () => {
          await del.mutateAsync(g.id);
          onClose();
        }}
      >
        Hapus target
      </ConfirmButton>
    </Sheet>
  );
}

export function GoalSheet({ goal, onClose }: { goal: Partial<SavingGoal>; onClose: () => void }) {
  const save = useSaveGoal();
  const { data: accounts } = useAccountsAll();
  const toast = useToast();
  const [kind, setKind] = useState<GoalKind>(goal.kind ?? "tabungan");
  const [name, setName] = useState(goal.name ?? "");
  const [icon, setIcon] = useState(goal.icon ?? "");
  const [target, setTarget] = useState(goal.target_amount ? String(goal.target_amount) : "");
  const [date, setDate] = useState(goal.target_date ?? "");
  const [accountId, setAccountId] = useState(goal.account_id != null ? String(goal.account_id) : "");
  const [priority, setPriority] = useState(String(goal.priority ?? 2));
  // a dana sisihan holds money back by default, a plain tabungan does not (api.md); a change by hand sticks
  const [reserve, setReserve] = useState<boolean | null>(goal.reserve_in_safe ?? null);
  const reserveOn = reserve ?? kind === "sisihan";
  const [err, setErr] = useState("");

  // active accounts only; an archived one stays on a goal that already has it
  const accOptions = (accounts ?? []).filter((a) => !a.archived || a.id === goal.account_id);

  async function submit() {
    setErr("");
    try {
      await save.mutateAsync({
        id: goal.id,
        body: {
          kind,
          name: name.trim(),
          icon: icon || null,
          target_amount: Number(target),
          target_date: date || null,
          account_id: accountId ? Number(accountId) : null,
          priority: Number(priority),
          reserve_in_safe: reserveOn,
        },
      });
      toast({ message: goal.id ? "Target diperbarui" : "Target dibuat" });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan");
    }
  }

  return (
    <Sheet title={goal.id ? "Ubah target" : "Target baru"} onClose={onClose}>
      <div className="seg">
        <button className={kind === "tabungan" ? "active" : ""} onClick={() => setKind("tabungan")}>{KIND_LABEL.tabungan}</button>
        <button className={kind === "sisihan" ? "active" : ""} onClick={() => setKind("sisihan")}>{KIND_LABEL.sisihan}</button>
      </div>
      <p className="hint">
        {kind === "tabungan"
          ? "Menabung sampai jumlah tertentu, boleh dengan tanggal."
          : "Uang yang disisihkan untuk biaya yang sudah pasti, misalnya Lebaran, uang sekolah, atau pajak motor."}
      </p>
      <div className="field">
        <label htmlFor="g-name">Nama</label>
        <input id="g-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "sisihan" ? "mis. Lebaran" : "mis. Laptop baru"} maxLength={80} />
      </div>
      <div className="field">
        <span className="field-label">Ikon</span>
        <div className="chips" role="group" aria-label="Ikon">
          {GOAL_ICONS.map((i) => (
            <button key={i} type="button" className={"chip chip-btn" + (icon === i ? " active" : "")} aria-pressed={icon === i} onClick={() => setIcon(icon === i ? "" : i)}>
              {i}
            </button>
          ))}
        </div>
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="g-target">Target (Rp)</label>
          <input id="g-target" inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value.replace(/\D/g, ""))} />
        </div>
        <div className="field">
          <label htmlFor="g-date">Tanggal (opsional)</label>
          <input id="g-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="g-acc">Akun tabungan (opsional)</label>
          <select id="g-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">— hanya catatan —</option>
            {accOptions.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="g-prio">Prioritas</label>
          <select id="g-prio" value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="1">Tinggi</option>
            <option value="2">Sedang</option>
            <option value="3">Rendah</option>
          </select>
        </div>
      </div>
      <span className="hint">Kalau akun dipilih, uang beneran dipindah ke sana saat kamu menabung.</span>
      <label className="check">
        <input type="checkbox" checked={reserveOn} onChange={(e) => setReserve(e.target.checked)} />
        Disisihkan dari sisa aman
      </label>
      {err && <div className="err">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={submit} disabled={save.isPending || !name.trim() || !target}>Simpan</button>
    </Sheet>
  );
}

/** "Tambah tabungan" and "Tarik" (a negative contribution; the server caps it at what is saved). */
export function ContributeSheet({
  goal,
  initial = "add",
  onClose,
}: {
  goal: SavingGoal;
  initial?: "add" | "withdraw";
  onClose: () => void;
}) {
  const contribute = useContributeGoal();
  const { data: accounts } = useAccounts();
  const toast = useToast();
  const [mode, setMode] = useState(initial);
  const [amount, setAmount] = useState("");
  const [fromId, setFromId] = useState("");
  const [err, setErr] = useState("");
  const linked = goal.account_id != null;
  const savingsAcc = (accounts ?? []).find((a) => a.id === goal.account_id);
  // the source cannot be the savings account itself
  const sources = (accounts ?? []).filter((a) => a.id !== goal.account_id);

  async function go() {
    setErr("");
    const n = Number(amount);
    try {
      await contribute.mutateAsync({
        id: goal.id,
        amount: mode === "add" ? n : -n,
        from_account_id: linked && fromId ? Number(fromId) : null,
      });
      toast({ message: mode === "add" ? "Tabungan ditambah" : "Berhasil ditarik" });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal");
    }
  }

  return (
    <Sheet title={goal.name} onClose={onClose}>
      <div className="seg">
        <button className={mode === "add" ? "active" : ""} onClick={() => setMode("add")}>Tambah tabungan</button>
        <button className={mode === "withdraw" ? "active" : ""} onClick={() => setMode("withdraw")}>Tarik</button>
      </div>
      <p className="hint">Terkumpul {rupiah(goal.saved_amount)} dari {rupiah(goal.target_amount)}.</p>
      {linked ? (
        <div className="field">
          <label htmlFor="c-from">{mode === "add" ? "Ambil dari akun" : "Kembalikan ke akun"}</label>
          <select id="c-from" value={fromId} onChange={(e) => setFromId(e.target.value)}>
            <option value="">— pilih akun —</option>
            {sources.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <span className="hint">
            Uang dipindah {mode === "add" ? "ke" : "dari"} {savingsAcc ? savingsAcc.name : "akun tabungan"}.
          </span>
        </div>
      ) : (
        <p className="hint">Target ini belum terhubung ke akun tabungan, jadi hanya progresnya yang dicatat. Hubungkan lewat "Ubah" kalau mau memindah uang beneran.</p>
      )}
      <div className="field">
        <label htmlFor="c-amount">Jumlah (Rp)</label>
        <input id="c-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
      </div>
      {err && <div className="err">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={go} disabled={contribute.isPending || !amount || Number(amount) <= 0 || (linked && !fromId)}>
        {mode === "add" ? "Tambah" : "Tarik"}
      </button>
    </Sheet>
  );
}
