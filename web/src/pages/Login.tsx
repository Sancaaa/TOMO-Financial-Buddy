import { useState } from "react";
import { useAuth } from "../lib/auth";
import { Tomato } from "../components/Tomato";

export function Login() {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Belum bisa masuk. Cek username dan passwordnya.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <div className="login-box">
        <div className="login-hero">
          <Tomato size={112} />
          <h1>Tomo di sini</h1>
          <p className="muted">Teman catat keuanganmu.</p>
        </div>
        <form className="card stack" onSubmit={submit}>
          <div className="field">
            <label htmlFor="l-user">Username</label>
            <input id="l-user" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
          </div>
          <div className="field">
            <label htmlFor="l-pass">Password</label>
            <input
              id="l-pass"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
          </div>
          {error && <div className="err" role="alert">{error}</div>}
          <button className="btn btn-primary btn-block" disabled={busy || !username || !password}>
            {busy ? "Masuk…" : "Masuk"}
          </button>
        </form>
      </div>
    </main>
  );
}
