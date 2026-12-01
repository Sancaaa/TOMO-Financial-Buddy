import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmSheet } from "./ConfirmSheet";
import { Icon, type IconName } from "./Icon";
import { Sheet } from "./Sheet";
import { Tomato } from "./Tomato";
import { useToast } from "./Toast";
import { dateLabel, rupiah, shortDate } from "../lib/format";
import { GOAL_ICONS, PRIORITY_LABEL, goalEtaLine, goalNeedLine, sortGoalsByPriority } from "../lib/plan";
import { useAccounts, useAccountsAll, useContributeGoal, useDeleteGoal, useGoalDeposits, useGoals, useSaveGoal } from "../lib/queries";
import type { SavingGoal } from "../lib/types";

const KNOWN_ICONS = new Set<string>(GOAL_ICONS);

/** A ring that fills to the percentage the server sent (`pct`); the arc length is drawing, not money. */
export function GoalRing({ pct, size = 64, children }: { pct: number; size?: number; children?: React.ReactNode }) {
  const stroke = 6;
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
      <span className="goalring-in tabular">{children ?? `${pct}%`}</span>
    </span>
  );
}

/** Stroke icon for a goal; gracefully renders any legacy emoji saved earlier. */
export function GoalIcon({ goal, size = 20 }: { goal: Pick<SavingGoal, "icon">; size?: number }) {
  if (goal.icon && KNOWN_ICONS.has(goal.icon)) {
    return <Icon name={goal.icon as IconName} size={size} />;
  }
  if (goal.icon) {
    return <span className="goal-emoji" aria-hidden="true">{goal.icon}</span>;
  }
  return <Icon name="target" size={size} />;
}

/**
 * Target (pages.md 3.6, 6.4): calm grid of saving goals ordered by Priority (Tinggi -> Sedang ->
 * Rendah). Each card highlights progress ring, saved/target, ETA/date, one primary "Tabung" button,
 * and a seamless kebab menu (Tarik, Riwayat setoran, Ubah, Hapus).
 */
export function PlanGoals() {
  const goals = useGoals();
  const del = useDeleteGoal();
  const toast = useToast();
  const [edit, setEdit] = useState<Partial<SavingGoal> | null>(null);
  const [detail, setDetail] = useState<number | null>(null);
  const [contribute, setContribute] = useState<{ goal: SavingGoal; mode: "add" | "withdraw" } | null>(null);
  const [deleting, setDeleting] = useState<SavingGoal | null>(null);

  const list = useMemo(() => sortGoalsByPriority(goals.data ?? []), [goals.data]);
  const open = list.find((g) => g.id === detail) ?? null;

  return (
    <>
      <div className="between">
        <p className="hint">Diurutkan sesuai prioritas — ubah prioritas di menu target untuk mengatur urutan.</p>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setEdit({})}>
          <Icon name="plus" size={16} />
          <span>Tambah target</span>
        </button>
      </div>

      {goals.isLoading ? (
        <div className="skeleton skeleton-md" aria-busy="true" />
      ) : list.length === 0 ? (
        <div className="card empty-state">
          <Tomato size={84} />
          <p>Belum ada target tabungan.</p>
          <p className="hint">Contohnya dana darurat, laptop baru, liburan, atau pajak tahunan.</p>
          <button type="button" className="btn btn-primary" onClick={() => setEdit({})}>Buat yang pertama</button>
        </div>
      ) : (
        <div className="goalgrid">
          {list.map((g) => (
            <GoalCard
              key={g.id}
              goal={g}
              onAdd={() => setContribute({ goal: g, mode: "add" })}
              onWithdraw={() => setContribute({ goal: g, mode: "withdraw" })}
              onOpen={() => setDetail(g.id)}
              onEdit={() => setEdit(g)}
              onDelete={() => setDeleting(g)}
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
      {deleting && (
        <ConfirmSheet
          title="Hapus target?"
          message={`Target "${deleting.name}" dihapus beserta riwayat setorannya. Uang yang sudah dipindah ke akun tabungan tetap aman di akunnya.`}
          confirmLabel="Hapus"
          onConfirm={async () => {
            await del.mutateAsync(deleting.id);
            toast({ message: "Target dihapus" });
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
}

function GoalCard({
  goal: g,
  onAdd,
  onWithdraw,
  onOpen,
  onEdit,
  onDelete,
}: {
  goal: SavingGoal;
  onAdd: () => void;
  onWithdraw: () => void;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pos) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setPos(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setPos(null);
    const close = () => setPos(null);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [pos]);

  function toggleMenu() {
    if (pos) {
      setPos(null);
      return;
    }
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const estH = 168;
    const top = r.bottom + 6 + estH > window.innerHeight ? Math.max(8, r.top - estH - 6) : r.bottom + 6;
    setPos({ top, right: Math.max(8, window.innerWidth - r.right) });
  }

  const need = goalNeedLine(g);
  const prioShort = g.priority === 1 ? "Tinggi" : g.priority === 2 ? "Sedang" : "Rendah";

  return (
    <article className="card goalcard">
      <div className="goalcard-head">
        <span className="goal-ic-tile">
          <GoalIcon goal={g} size={18} />
        </span>
        <div className="goalcard-title">
          <h3>{g.name}</h3>
          <span className={"prio-pill" + (g.priority === 1 ? " prio-pill-high" : "")}>{prioShort}</span>
        </div>
        <div className="kebab-wrap">
          <button
            ref={btnRef}
            type="button"
            className={"kebab-btn" + (pos ? " active" : "")}
            aria-label={`Aksi ${g.name}`}
            aria-expanded={pos !== null}
            onClick={toggleMenu}
          >
            <Icon name="dots" size={18} />
          </button>
          {pos &&
            createPortal(
              <div
                ref={popRef}
                className="kebab-pop kebab-fixed"
                style={{ top: pos.top, right: pos.right }}
                role="menu"
              >
                <button type="button" className="kebab-item" role="menuitem" onClick={() => { setPos(null); onOpen(); }}>Riwayat setoran</button>
                <button type="button" className="kebab-item" role="menuitem" disabled={g.saved_amount <= 0} onClick={() => { setPos(null); onWithdraw(); }}>Tarik</button>
                <button type="button" className="kebab-item" role="menuitem" onClick={() => { setPos(null); onEdit(); }}>Ubah</button>
                <button type="button" className="kebab-item danger" role="menuitem" onClick={() => { setPos(null); onDelete(); }}>Hapus</button>
              </div>,
              document.body,
            )}
        </div>
      </div>

      <div className="goalcard-body">
        <GoalRing pct={g.pct} size={60} />
        <div className="goalcard-nums">
          <span className="stat-value mid tabular">{rupiah(g.saved_amount)}</span>
          <span className="hint tabular">dari {rupiah(g.target_amount)}</span>
        </div>
      </div>

      <div className="goalcard-stats">
        <div className="goalcard-stat">
          <span className="hint">{g.achieved ? "Status" : "Sisa"}</span>
          <span className={"goalcard-stat-val tabular" + (g.achieved ? " inc" : "")}>
            {g.achieved ? "Tercapai" : rupiah(g.remaining)}
          </span>
        </div>
        <div className="goalcard-stat">
          <span className="hint">{g.target_date ? "Target" : "Estimasi"}</span>
          <span className="goalcard-stat-val">
            {g.target_date ? shortDate(g.target_date) : g.eta_label || "Belum ada"}
          </span>
        </div>
      </div>

      {need && <span className="hint">{need}</span>}

      <div className="goalcard-actions">
        <button type="button" className="btn btn-sm btn-primary btn-block" onClick={onAdd}>
          Tambah tabungan
        </button>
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
  const need = goalNeedLine(g);

  return (
    <Sheet title={g.name} onClose={onClose}>
      <div className="goalcard-body">
        <GoalRing pct={g.pct} size={76} />
        <div className="goalcard-nums">
          <span className="stat-value mid tabular">{rupiah(g.saved_amount)}</span>
          <span className="hint tabular">dari {rupiah(g.target_amount)}</span>
          <span className="hint">{PRIORITY_LABEL[g.priority]}</span>
        </div>
      </div>
      <div className="stack-xs">
        {!g.achieved && <span className="hint">Sisa {rupiah(g.remaining)}{need ? ` · ${need}` : ""}</span>}
        <span className="hint">{goalEtaLine(g)}{g.target_date ? ` · Target ${shortDate(g.target_date)}` : ""}</span>
      </div>

      <div className="actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onContribute("add")}>Tambah tabungan</button>
        <button type="button" className="btn btn-sm" onClick={() => onContribute("withdraw")} disabled={g.saved_amount <= 0}>Tarik</button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onEdit}>Ubah</button>
      </div>

      <h4 className="card-title">Riwayat setoran</h4>
      {deposits.isLoading ? (
        <div className="skeleton skeleton-sm" aria-busy="true" />
      ) : (deposits.data ?? []).length === 0 ? (
        <p className="hint">Belum ada setoran yang tercatat.</p>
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
    </Sheet>
  );
}

export function GoalSheet({ goal, onClose }: { goal: Partial<SavingGoal>; onClose: () => void }) {
  const save = useSaveGoal();
  const { data: accounts } = useAccountsAll();
  const toast = useToast();
  const [name, setName] = useState(goal.name ?? "");
  const [icon, setIcon] = useState(goal.icon ?? "target");
  const [target, setTarget] = useState(goal.target_amount ? String(goal.target_amount) : "");
  const [date, setDate] = useState(goal.target_date ?? "");
  const [accountId, setAccountId] = useState(goal.account_id != null ? String(goal.account_id) : "");
  const [priority, setPriority] = useState(String(goal.priority ?? 2));
  const [err, setErr] = useState("");

  const accOptions = (accounts ?? []).filter((a) => !a.archived || a.id === goal.account_id);

  async function submit() {
    setErr("");
    try {
      await save.mutateAsync({
        id: goal.id,
        body: {
          kind: goal.kind ?? "tabungan",
          name: name.trim(),
          icon: icon || "target",
          target_amount: Number(target),
          target_date: date || null,
          account_id: accountId ? Number(accountId) : null,
          priority: Number(priority),
          reserve_in_safe: false,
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
      <div className="field">
        <label htmlFor="g-name">Nama target</label>
        <input id="g-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Dana darurat, Laptop baru" maxLength={80} />
      </div>
      <div className="field">
        <span className="field-label">Ikon</span>
        <div className="icon-pick" role="group" aria-label="Pilih ikon">
          {GOAL_ICONS.map((ic) => (
            <button
              key={ic}
              type="button"
              className={"icon-pick-btn" + (icon === ic ? " active" : "")}
              aria-pressed={icon === ic}
              aria-label={ic}
              onClick={() => setIcon(ic)}
            >
              <Icon name={ic} size={18} />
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
          <label htmlFor="g-date">Tanggal target (opsional)</label>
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
          <label htmlFor="g-prio">Prioritas (urutan)</label>
          <select id="g-prio" value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="1">Tinggi (paling depan)</option>
            <option value="2">Sedang</option>
            <option value="3">Rendah</option>
          </select>
        </div>
      </div>
      <span className="hint">Kalau akun dipilih, uang beneran dipindah ke sana saat kamu menabung.</span>
      {err && <div className="err">{err}</div>}
      <button type="button" className="btn btn-primary btn-block" onClick={submit} disabled={save.isPending || !name.trim() || !target}>
        Simpan
      </button>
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
      <div className="seg seg-sm">
        <button type="button" className={mode === "add" ? "active" : ""} onClick={() => setMode("add")}>Tambah tabungan</button>
        <button type="button" className={mode === "withdraw" ? "active" : ""} onClick={() => setMode("withdraw")}>Tarik</button>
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
        <p className="hint">Target ini belum terhubung ke akun tabungan, jadi hanya progresnya yang dicatat.</p>
      )}
      <div className="field">
        <label htmlFor="c-amount">Jumlah (Rp)</label>
        <input id="c-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
      </div>
      {err && <div className="err">{err}</div>}
      <button type="button" className="btn btn-primary btn-block" onClick={go} disabled={contribute.isPending || !amount || Number(amount) <= 0 || (linked && !fromId)}>
        {mode === "add" ? "Tambah" : "Tarik"}
      </button>
    </Sheet>
  );
}
