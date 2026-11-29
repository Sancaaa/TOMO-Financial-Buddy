import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, login as apiLogin, logout as apiLogout, onUnauthorized } from "./api";
import type { CurrentUser } from "./types";

interface AuthCtx {
  // JS cannot read the HttpOnly cookie, so the first answer comes from /auth/me.
  checking: boolean;
  authed: boolean;
  user: CurrentUser | null;
  login: (username: string, password: string) => Promise<void>;
  refreshUser: () => void;
  logout: () => void;
}

const Ctx = createContext<AuthCtx>({
  checking: true,
  authed: false,
  user: null,
  login: async () => {},
  refreshUser: () => {},
  logout: () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [checking, setChecking] = useState(true);
  const [user, setUser] = useState<CurrentUser | null>(null);

  // A 401 or a logout: forget the user and everything fetched for them, so the
  // next person on this device never sees it.
  function clearSession() {
    setUser(null);
    qc.clear();
  }

  async function loadUser() {
    try {
      setUser(await api.get<CurrentUser>("/auth/me"));
    } catch {
      setUser(null); // a 401 already went through onUnauthorized
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    void loadUser();
    return onUnauthorized(clearSession);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function login(username: string, password: string) {
    await apiLogin(username, password);
    await loadUser();
  }

  async function logout() {
    try {
      await apiLogout();
    } finally {
      clearSession();
    }
  }

  return (
    <Ctx.Provider
      value={{
        checking,
        authed: user !== null,
        user,
        login,
        refreshUser: () => void loadUser(),
        logout: () => void logout(),
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useAuth(): AuthCtx {
  return useContext(Ctx);
}
