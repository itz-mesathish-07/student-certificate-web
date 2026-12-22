import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from './api';
import { FacultyDashboard } from './components/FacultyDashboard';
import {
  FacultyLoginPage,
  ForcedPasswordChangePage,
  StudentLoginPage,
} from './components/LoginPages';
import { StudentPortal } from './components/StudentPortal';
import { ToastContainer, type ToastItem } from './components/Ui';
import type { SessionUser, SystemStatus } from './types';

function extractViewCertId(pathname: string): string | null {
  const match = pathname.match(/^\/faculty\/certificates\/([^/]+)\/view\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [pendingCertId, setPendingCertId] = useState<string | null>(() =>
    extractViewCertId(window.location.pathname || '/')
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const navigate = useCallback((to: string, replace = false) => {
    if (replace) {
      window.history.replaceState({}, '', to);
    } else {
      window.history.pushState({}, '', to);
    }
    setPathname(to.split('?')[0] || '/');
  }, []);

  const notify = useCallback((kind: ToastItem['kind'], message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      const s = await apiRequest<SystemStatus>('/api/status');
      setStatus(s);
    } catch {
      // handled gracefully
    }
  }, []);

  const checkSession = useCallback(async () => {
    try {
      const res = await apiRequest<{ user: SessionUser }>('/api/auth/me');
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
    checkSession();
  }, [loadStatus, checkSession]);

  useEffect(() => {
    const onPop = () => {
      const next = window.location.pathname || '/';
      setPathname(next);
      const certId = extractViewCertId(next);
      if (certId) setPendingCertId(certId);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const handleLogout = async () => {
    const wasFaculty = user && user.role !== 'student';
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on sign out
    }
    setUser(null);
    setPendingCertId(null);
    navigate(wasFaculty ? '/faculty/login' : '/student/login', true);
    notify('info', 'You have been signed out.');
  };

  const todayIst = status?.todayIst || new Date().toISOString().slice(0, 10);

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#F6F8FB] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-sm text-[#475569]">
          <div className="w-7 h-7 border-2 border-[#E2E8F0] border-t-[#1E4D92] rounded-full animate-spin" />
          <span>Loading portal...</span>
        </div>
      </div>
    );
  }

  let view: React.ReactNode;

  if (user) {
    if (user.mustChangePassword) {
      view = (
        <ForcedPasswordChangePage
          user={user}
          onChanged={async () => {
            await checkSession();
            notify('success', 'Password updated. Welcome to the portal.');
          }}
          onLogout={handleLogout}
        />
      );
    } else if (user.role === 'student') {
      view = (
        <StudentPortal
          user={user}
          todayIst={todayIst}
          onLogout={handleLogout}
          onNotify={notify}
        />
      );
    } else {
      view = (
        <FacultyDashboard
          user={user}
          todayIst={todayIst}
          initialViewCertId={pendingCertId}
          onClearInitialViewCert={() => {
            setPendingCertId(null);
            if (extractViewCertId(pathname)) {
              navigate('/faculty', true);
            }
          }}
          onLogout={handleLogout}
          onNotify={notify}
        />
      );
    }
  } else {
    const isFacultyRoute = pathname.startsWith('/faculty');
    if (isFacultyRoute) {
      view = (
        <FacultyLoginPage
          status={status}
          onSignedIn={(signedIn) => {
            setUser(signedIn);
            notify('success', `Welcome, ${signedIn.name}.`);
            if (!pendingCertId) {
              navigate('/faculty', true);
            }
          }}
          onSwitchToStudent={() => navigate('/student/login')}
          onStatusChanged={loadStatus}
        />
      );
    } else {
      view = (
        <StudentLoginPage
          status={status}
          onSignedIn={(signedIn) => {
            setUser(signedIn);
            notify('success', `Welcome, ${signedIn.name}.`);
            navigate('/student', true);
          }}
          onSwitchToFaculty={() => navigate('/faculty/login')}
        />
      );
    }
  }

  return (
    <>
      {view}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
