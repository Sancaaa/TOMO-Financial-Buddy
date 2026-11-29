import { useState } from "react";
import { ConfirmButton } from "../components/ConfirmSheet";
import { Sheet } from "../components/Sheet";
import { PageHead } from "../components/PageHead";
import { BudgetBar } from "../components/BudgetBar";
import { Tomato } from "../components/Tomato";
import { Icon } from "../components/Icon";
import { periodLabel, rupiah, shortDate } from "../lib/format";
import { usePeriod } from "../lib/period";
import {
  useAccounts,
  useBudgets,
  useCategories,
  useContributeGoal,
  useCycle,
  useSetCycle,
  useDeleteGoal,
  useDeleteRecurring,
  useGoals,
  useRecurring,
  useSaveGoal,
  useSaveRecurring,
  useSetBudget,
} from "../lib/queries";
import type { SavingGoal } from "../lib/types";

// "Rencana" = the planner half of the old Kelola page: budget, cycle, recurring, goals.
// The number that matters most here is the safe amount per day, so it leads the budget card.
export function Plan() {
  return (
    <>
      <PageHead title="Rencana" period strip />

      <div className="cols">
        <div className="col">
          <BudgetTotalCard />
          <CycleCard />
        </div>
        <div className="col">
          <RecurringCard />
        </div>
      </div>

      <GoalsCard />
    </>
  );
}

function BudgetTotalCard() {
  const { data: cycle } = useCycle();
  const { period: month } = usePeriod(); // the shared period; "Hanya periode ini" is that one
  const { data } = useBudgets(month);
  const set = useSetBudget();
  const [amount, setAmount] = useState("");
  const [scope, setScope] = useState<"default" | "month">("default");
  const current = data?.total_budget_explicit ? data.total_budget : null;

  async function save() {
    await set.mutateAsync({
      category_id: null,
      amount: Number(amount),
      period: scope === "month" ? (month ?? null) : null,
    });
    setAmount("");
  }

  return (
    <div className="card stack">
      <h2 className="card-title">Budget total bulanan</h2>
      {data?.safe_to_spend != null && data.total_budget != null && (
        <div className="stat">
          <div className="stat-label">Sisa aman per hari</div>
          <div className="stat-value hero">
            {rupiah(data.safe_to_spend)}
            <span className="stat-unit">/hari</span>
          </div>
          <div className="stat-caption">Dari budget total {rupiah(data.total_budget)}.</div>
        </div>
      )}
      {data?.safe_to_spend == null && (
        <p className="hint">
          Budget ini dipakai menghitung sisa aman per hari.{current ? ` Sekarang: ${rupiah(current)}.` : ""}
        </p>
      )}
      <div className="field">
        <label htmlFor="plan-fld1">Berlaku</label>
        <select id="plan-fld1" value={scope} onChange={(e) => setScope(e.target.value as "default" | "month")}>
          <option value="default">Seterusnya (tiap bulan)</option>
          <option value="month" disabled={!cycle}>
            Hanya {cycle && month ? periodLabel(month, cycle.cycle_start_day, month === cycle.current_period ? cycle : null) : "periode ini"}
          </option>
        </select>
      </div>
      <div className="row row-end">
        <div className="field grow">
          <input
            aria-label="Jumlah budget"
            inputMode="numeric"
            placeholder={current ? String(current) : "mis. 2000000"}
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
          />
        </div>
        <button className="btn btn-primary" onClick={save} disabled={set.isPending || !amount || (scope === "month" && !month)}>
          Simpan
        </button>
      </div>
      {scope === "month" && (
        <span className="hint">Override khusus bulan ini; default bulanan tidak berubah.</span>
      )}
    </div>
  );
}

function CycleCard() {
  const { data } = useCycle();
  const set = useSetCycle();
  const day = data?.cycle_start_day ?? 1;

  return (
    <div className="card stack">
      <h2 className="card-title">Siklus budget</h2>
      <p className="hint">
        Kalau uang masuk tiap tanggal tertentu (misalnya kiriman tanggal 5), atur di sini.
        "Bulan" di budget, sisa aman, peringatan, analitik, riwayat, dan ekspor ikut siklus ini,
        bukan tanggal 1.
      </p>
      <div className="field">
        <label htmlFor="plan-fld2">Mulai tiap tanggal</label>
        <select id="plan-fld2" value={day} onChange={(e) => set.mutate(Number(e.target.value))} disabled={set.isPending}>
          <option value={1}>1 — ikuti bulan kalender</option>
          {Array.from({ length: 27 }, (_, i) => i + 2).map((d) => (
            <option key={d} value={d}>Tanggal {d}</option>
          ))}
        </select>
        {data && <span className="hint">Siklus sekarang: {shortDate(data.start)} – {shortDate(data.end)}</span>}
      </div>
    </div>
  );
}

function RecurringCard() {
  const { data } = useRecurring();
  const del = useDeleteRecurring();
  const [open, setOpen] = useState(false);

  return (
    <div className="card">
      <div className="card-head">
        <h2 className="card-title">Transaksi berulang</h2>
        <button className="btn btn-sm" onClick={() => setOpen(true)}>Tambah</button>
      </div>
      <div className="txlist">
        {(data ?? []).map((r) => (
          <div key={r.id} className="tx">
            <span className="body">
              <span className="desc">{r.description || "(tanpa nama)"}</span>
              <span className="meta">Tiap tanggal {r.day_of_month}, berikutnya {shortDate(r.next_run)}</span>
            </span>
            <span className="amt tabular">{rupiah(r.amount)}</span>
            <ConfirmButton
              title="Hapus transaksi berulang?"
              message={`"${r.description || "Tanpa nama"}" tidak akan dicatat otomatis lagi. Transaksi yang sudah tercatat tetap ada.`}
              confirmLabel="Hapus"
              onConfirm={() => del.mutateAsync(r.id)}
            >
              Hapus
            </ConfirmButton>
          </div>
        ))}
        {(data ?? []).length === 0 && <p className="hint">Belum ada. Contohnya kos atau langganan.</p>}
      </div>
      {open && <RecurringSheet onClose={() => setOpen(false)} />}
    </div>
  );
}

function RecurringSheet({ onClose }: { onClose: () => void }) {
  const save = useSaveRecurring();
  const { data: categories } = useCategories();
  const { data: accounts } = useAccounts();
  const [amount, setAmount] = useState("");
  const [type, setType] = useState<"expense" | "income">("expense");
  const [categoryId, setCategoryId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [day, setDay] = useState("1");
  const [description, setDescription] = useState("");

  const catOptions = (categories ?? []).filter((c) => c.type === type);

  async function submit() {
    await save.mutateAsync({
      amount: Number(amount),
      type,
      category_id: categoryId ? Number(categoryId) : null,
      account_id: accountId ? Number(accountId) : null,
      description: description || null,
      day_of_month: Math.min(28, Math.max(1, Number(day) || 1)),
    });
    onClose();
  }

  return (
    <Sheet title="Transaksi berulang" onClose={onClose}>
      <div className="seg">
        <button className={type === "expense" ? "active" : ""} onClick={() => setType("expense")}>Pengeluaran</button>
        <button className={type === "income" ? "active" : ""} onClick={() => setType("income")}>Pemasukan</button>
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="plan-fld3">Jumlah (Rp)</label>
          <input id="plan-fld3" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
        </div>
        <div className="field">
          <label htmlFor="plan-fld4">Tiap tanggal (1–28)</label>
          <input id="plan-fld4" inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value.replace(/\D/g, ""))} />
        </div>
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="plan-fld5">Kategori</label>
          <select id="plan-fld5" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">— tanpa —</option>
            {catOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="plan-fld6">Akun</label>
          <select id="plan-fld6" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">— tanpa —</option>
            {(accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="plan-fld7">Deskripsi</label>
        <input id="plan-fld7" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="mis. Kos, Spotify" />
      </div>
      <button className="btn btn-primary btn-block" onClick={submit} disabled={save.isPending || !amount}>Simpan</button>
    </Sheet>
  );
}

function GoalsCard() {
  const { data } = useGoals();
  const del = useDeleteGoal();
  const [editGoal, setEditGoal] = useState<Partial<SavingGoal> | null>(null);
  const [contribute, setContribute] = useState<SavingGoal | null>(null);

  return (
    <div className="card">
      <div className="card-head">
        <h2 className="card-title">Target nabung</h2>
        <button className="btn btn-sm" onClick={() => setEditGoal({})}>Tambah</button>
      </div>
      {(data ?? []).length === 0 && <p className="hint">Belum ada target. Contohnya laptop atau liburan.</p>}
      <div className="bbars">
        {(data ?? []).map((g) => (
          <div key={g.id} className="stack-xs">
            <BudgetBar
              label={g.name}
              spent={g.saved_amount}
              budget={g.target_amount}
              pct={g.pct}
              status="ok"
              statusLabel="terkumpul"
            />
            <div className="actions">
              {g.achieved && <Tomato size={22} />}
              {g.achieved && <span className="pill ico-txt"><Icon name="trophy" size={13} /> Tercapai</span>}
              {g.target_date && <span className="hint">Target {shortDate(g.target_date)}</span>}
              <span className="grow-space" />
              <button className="btn btn-sm" onClick={() => setContribute(g)}>Nabung</button>
              <button className="btn btn-sm" onClick={() => setEditGoal(g)}>Edit</button>
              <ConfirmButton
                title="Hapus target?"
                message={`Target "${g.name}" dihapus. Uang yang sudah kamu pindahkan ke akun tabungan tetap di akunnya.`}
                confirmLabel="Hapus"
                onConfirm={() => del.mutateAsync(g.id)}
              >
                Hapus
              </ConfirmButton>
            </div>
          </div>
        ))}
      </div>
      {editGoal && <GoalSheet goal={editGoal} onClose={() => setEditGoal(null)} />}
      {contribute && <ContributeSheet goal={contribute} onClose={() => setContribute(null)} />}
    </div>
  );
}

function GoalSheet({ goal, onClose }: { goal: Partial<SavingGoal>; onClose: () => void }) {
  const save = useSaveGoal();
  const { data: accounts } = useAccounts();
  const [name, setName] = useState(goal.name ?? "");
  const [target, setTarget] = useState(goal.target_amount ? String(goal.target_amount) : "");
  const [date, setDate] = useState(goal.target_date ?? "");
  const [accountId, setAccountId] = useState(goal.account_id != null ? String(goal.account_id) : "");

  async function submit() {
    await save.mutateAsync({
      id: goal.id,
      body: {
        name,
        target_amount: Number(target),
        target_date: date || null,
        account_id: accountId ? Number(accountId) : null,
      },
    });
    onClose();
  }

  return (
    <Sheet title={goal.id ? "Ubah target" : "Target baru"} onClose={onClose}>
      <div className="field">
        <label htmlFor="plan-fld8">Nama</label>
        <input id="plan-fld8" value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Laptop baru" />
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="plan-fld9">Target (Rp)</label>
          <input id="plan-fld9" inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value.replace(/\D/g, ""))} />
        </div>
        <div className="field">
          <label htmlFor="plan-fld10">Tenggat (opsional)</label>
          <input id="plan-fld10" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label htmlFor="plan-fld11">Akun tabungan (opsional)</label>
        <select id="plan-fld11" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          <option value="">— hanya catatan —</option>
          {(accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <span className="hint">Kalau dipilih, uang beneran dipindah ke sini saat nabung.</span>
      </div>
      <button className="btn btn-primary btn-block" onClick={submit} disabled={save.isPending || !name || !target}>Simpan</button>
    </Sheet>
  );
}

function ContributeSheet({ goal, onClose }: { goal: SavingGoal; onClose: () => void }) {
  const contribute = useContributeGoal();
  const { data: accounts } = useAccounts();
  const [amount, setAmount] = useState("");
  const [err, setErr] = useState("");
  // sumber tidak boleh sama dengan akun tabungan target
  const sources = (accounts ?? []).filter((a) => a.id !== goal.account_id);
  const [fromId, setFromId] = useState("");
  const linked = goal.account_id != null;
  const savingsAcc = (accounts ?? []).find((a) => a.id === goal.account_id);

  async function go(sign: number) {
    setErr("");
    try {
      await contribute.mutateAsync({
        id: goal.id,
        amount: sign * Number(amount),
        from_account_id: linked && fromId ? Number(fromId) : null,
      });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal");
    }
  }

  return (
    <Sheet title={`Nabung: ${goal.name}`} onClose={onClose}>
      <p className="hint">Terkumpul {rupiah(goal.saved_amount)} dari {rupiah(goal.target_amount)}.</p>
      {linked ? (
        <div className="field">
          <label htmlFor="plan-fld12">Ambil dari akun</label>
          <select id="plan-fld12" value={fromId} onChange={(e) => setFromId(e.target.value)}>
            <option value="">— hanya catat progres —</option>
            {sources.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <span className="hint">Uang dipindah {savingsAcc ? `ke ${savingsAcc.name}` : "ke akun tabungan"}.</span>
        </div>
      ) : (
        <p className="hint">Target ini belum terhubung akun tabungan — progres cuma dicatat. Hubungkan lewat "Edit" untuk memindah uang beneran.</p>
      )}
      <div className="field">
        <label htmlFor="plan-fld13">Jumlah (Rp)</label>
        <input id="plan-fld13" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
      </div>
      {err && <div className="err">{err}</div>}
      <div className="row">
        <button className="btn btn-primary" onClick={() => go(1)} disabled={contribute.isPending || !amount}>+ Nabung</button>
        <button className="btn" onClick={() => go(-1)} disabled={contribute.isPending || !amount}>− Tarik</button>
      </div>
    </Sheet>
  );
}
