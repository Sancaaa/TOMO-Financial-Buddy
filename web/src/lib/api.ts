import { txQueryString, type TxFilters } from "./txFilter";

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "";

// Before D-30 the login token lived here. It is a dead JWT now; remove the junk.
try {
  localStorage.removeItem("tomo_token");
} catch {
  /* storage blocked: nothing to clean */
}

// The session is an HttpOnly cookie (D-30): JavaScript never sees it. Whoever
// needs to know it ended (the auth context) subscribes here.
const unauthorizedListeners = new Set<() => void>();

export function onUnauthorized(fn: () => void): () => void {
  unauthorizedListeners.add(fn);
  return () => unauthorizedListeners.delete(fn);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function req<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const headers = new Headers(opts.headers);
  if (opts.body && !(opts.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  // same-origin: send the session cookie to our own server, never to another site.
  const res = await fetch(BASE + path, { ...opts, headers, credentials: "same-origin" });
  if (res.status === 401) {
    unauthorizedListeners.forEach((fn) => fn());
    throw new ApiError(401, "Sesi berakhir, silakan login lagi.");
  }
  if (!res.ok) {
    let detail: string = res.statusText;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") detail = body.detail;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => req<T>(path),
  post: <T>(path: string, body?: unknown) =>
    req<T>(path, {
      method: "POST",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  postForm: <T>(path: string, form: FormData) =>
    req<T>(path, { method: "POST", body: form }),
  put: <T>(path: string, body: unknown) =>
    req<T>(path, { method: "PUT", body: JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) =>
    req<T>(path, { method: "PATCH", body: JSON.stringify(body) }),
  del: (path: string) => req<void>(path, { method: "DELETE" }),
};

// Export the rows the current Riwayat filter shows (same filter as the list, minus paging and sort).
export async function downloadCsv(filters: TxFilters = {}): Promise<void> {
  const { limit: _l, offset: _o, sort: _s, ...rest } = filters;
  const res = await fetch(BASE + `/export${txQueryString(rest)}`, { credentials: "same-origin" });
  if (res.status === 401) {
    unauthorizedListeners.forEach((fn) => fn());
    throw new ApiError(401, "Sesi berakhir, silakan login lagi.");
  }
  if (!res.ok) throw new ApiError(res.status, "Gagal export");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  // the server names the file after the filter (Content-Disposition); this is the fallback
  const named = /filename="?([^";]+)"?/.exec(res.headers.get("Content-Disposition") ?? "");
  a.download = named?.[1] ?? "tomo.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// The photo behind a receipt. Same origin, so the session cookie goes with a plain <img src>.
export function receiptImageUrl(id: number): string {
  return `${BASE}/receipts/${id}/image`;
}

export async function login(username: string, password: string): Promise<void> {
  const body = new URLSearchParams({ username, password });
  const res = await fetch(BASE + "/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    credentials: "same-origin",
  });
  // 204: the server set the session cookie; there is nothing to read.
  if (!res.ok) throw new ApiError(res.status, "Username atau password salah.");
}

export async function logout(): Promise<void> {
  const res = await fetch(BASE + "/auth/logout", {
    method: "POST",
    credentials: "same-origin",
  });
  // 401 = the session was already gone, which is what we wanted.
  if (!res.ok && res.status !== 401) throw new ApiError(res.status, "Gagal keluar.");
}
