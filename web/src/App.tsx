import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { Backdrop } from "./components/Backdrop";
import { Layout } from "./components/Layout";
import { Login } from "./pages/Login";
import { Dashboard } from "./pages/Dashboard";
import { History } from "./pages/History";
import { Add } from "./pages/Add";
import { Analytics } from "./pages/Analytics";
import { Accounts } from "./pages/Accounts";
import { AccountDetail } from "./pages/AccountDetail";
import { Plan } from "./pages/Plan";
import { Settings } from "./pages/Settings";
import { Admin } from "./pages/Admin";

export function App() {
  const { checking, authed, user } = useAuth();
  const { pathname } = useLocation();

  // Asking the server who we are takes a moment; show nothing rather than
  // flashing the login screen at someone who is logged in.
  if (checking) return null;

  if (!authed) {
    return (
      <>
        <Backdrop />
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </>
    );
  }

  return (
    <>
      <Backdrop hasSidebar hasRail={pathname === "/" || pathname === "/catat"} />
      <Routes>
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/riwayat" element={<History />} />
          <Route path="/catat" element={<Add />} />
          <Route path="/akun" element={<Accounts />} />
          <Route path="/akun/:id" element={<AccountDetail />} />
          <Route path="/rencana/*" element={<Plan />} />
          <Route path="/analitik/*" element={<Analytics />} />
          <Route path="/pengaturan" element={<Settings />} />
          <Route
            path="/admin"
            element={user?.is_admin ? <Admin /> : <Navigate to="/" replace />}
          />
          {/* old paths: bookmarks, the installed PWA and the Android wrapper may still use them */}
          <Route path="/tambah" element={<Navigate to="/catat" replace />} />
          <Route path="/kelola" element={<Navigate to="/pengaturan" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </>
  );
}
