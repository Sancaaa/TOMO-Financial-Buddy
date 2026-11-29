import { Link } from "react-router-dom";
import { ForecastChart } from "./ForecastChart";
import { LowData } from "./LowData";
import { monthsLabel, rupiah } from "../lib/format";
import { forecastSentence } from "../lib/plan";
import { useEmergency, useForecast } from "../lib/queries";
import type { Emergency } from "../lib/types";

const DAYS = 90;

/**
 * Perkiraan (pages.md 6.5, 6.6): the saldo of the next 90 days with the sentence that matters
 * ("di bawah nol pada …" or "cukup sampai gajian …"), then the emergency fund. It is a
 * "perkiraan": drawn dashed and called that. All numbers and dates come from the server.
 */
export function PlanForecast() {
  const forecast = useForecast(DAYS);
  const emergency = useEmergency();
  const f = forecast.data;

  return (
    <>
      <div className="card">
        <div className="card-head">
          <h2 className="card-title">Saldo {DAYS} hari ke depan</h2>
          <span className="pill pill-quiet">perkiraan</span>
        </div>

        {!f ? (
          <div className="skeleton skeleton-md" aria-busy="true" aria-label="Memuat perkiraan" />
        ) : f.periods_used === 0 ? (
          <LowData shape="bars">
            Perkiraan muncul setelah satu periode lengkap, karena pengeluaran harianmu dihitung dari rata-ratanya. Kamu belum punya satu.
          </LowData>
        ) : (
          <div className="stack">
            <div className="stat">
              <p className={"forecast-line" + (f.first_below_zero ? " bad" : "")}>{forecastSentence(f, DAYS)}</p>
              <p className="stat-caption">
                Pengeluaran fleksibel rata-rata {rupiah(f.flexible_per_day)}/hari ({f.periods_used} periode).
                Budget tidak ikut dihitung: ini perkiraan dari kebiasaanmu.
              </p>
            </div>
            {!f.has_recurring_income && (
              <p className="hint">
                Tambahkan gaji sebagai pemasukan berulang supaya perkiraannya lebih tepat.{" "}
                <Link to="/rencana/tagihan">Buka Tagihan</Link>
              </p>
            )}
            <ForecastChart past={f.past} points={f.points} />
            <p className="hint">Lingkaran kecil menandai hari dengan tagihan atau pemasukan. Garis putus-putus adalah perkiraan.</p>
          </div>
        )}
      </div>

      <div className="card">
        <h2 className="card-title">Dana darurat</h2>
        {!emergency.data ? (
          <div className="skeleton skeleton-sm" aria-busy="true" />
        ) : (
          <EmergencyLine e={emergency.data} />
        )}
      </div>
    </>
  );
}

/** "Saldomu cukup untuk 2,3 bulan pengeluaran", or a neutral line saying why there is no number yet. */
export function EmergencyLine({ e }: { e: Emergency }) {
  if (e.months_tenths !== null) {
    return (
      <div className="stat">
        <p className="forecast-line">Saldomu cukup untuk {monthsLabel(e.months_tenths)} pengeluaran</p>
        <p className="stat-caption">
          Saldo {rupiah(e.balance)} dibanding rata-rata pengeluaran {rupiah(e.usual_monthly_expense)} per periode ({e.periods_used} periode).
        </p>
      </div>
    );
  }
  return (
    <p className="muted">
      {e.usual_monthly_expense === 0
        ? "Belum bisa dihitung: belum ada pengeluaran dari periode lengkap untuk dibandingkan."
        : "Belum bisa dihitung: saldo semua akunmu belum di atas nol."}
    </p>
  );
}
