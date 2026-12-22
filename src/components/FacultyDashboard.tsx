import React, { useCallback, useEffect, useState } from 'react';
import {
  FileText,
  HardDrive,
  History,
  KeyRound,
  LogOut,
  Shield,
  Users,
} from 'lucide-react';
import { apiRequest } from '../api';
import { VCET_LOGO_PATH, type PortalSettings, type SessionUser } from '../types';
import { ChangePasswordModal } from './Ui';
import { CertificatesTab } from './faculty/CertificatesTab';
import { StudentsTab } from './faculty/StudentsTab';
import { DriveStorageTab } from './faculty/DriveStorageTab';
import { AuditLogTab } from './faculty/AuditLogTab';
import { AdminSettingsTab } from './faculty/AdminSettingsTab';

type TabKey = 'certificates' | 'students' | 'drive' | 'logs' | 'admin';

export function FacultyDashboard({
  user,
  todayIst,
  initialViewCertId,
  onClearInitialViewCert,
  onLogout,
  onNotify,
}: {
  user: SessionUser;
  todayIst: string;
  initialViewCertId: string | null;
  onClearInitialViewCert: () => void;
  onLogout: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const isAdmin = user.role === 'admin';
  const [activeTab, setActiveTab] = useState<TabKey>('certificates');
  const [settings, setSettings] = useState<PortalSettings | null>(null);
  const [showChangePw, setShowChangePw] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const data = await apiRequest<PortalSettings>('/api/settings');
      setSettings(data);
    } catch {
      // handled gracefully by tabs
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const navItems: Array<{ key: TabKey; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'certificates', label: 'Certificates', shortLabel: 'Certs', icon: FileText },
    { key: 'students', label: 'Students & Import', shortLabel: 'Students', icon: Users },
    { key: 'drive', label: 'Drive & Classes', shortLabel: 'Drive', icon: HardDrive },
    { key: 'logs', label: 'Change Log', shortLabel: 'Logs', icon: History },
    ...(isAdmin ? [{ key: 'admin' as TabKey, label: 'Admin Settings', shortLabel: 'Admin', icon: Shield }] : []),
  ];

  const activeTitle = navItems.find((n) => n.key === activeTab)?.label || 'Certificates';

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col lg:flex-row">
      {/* Desktop 240px Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 bg-white border-r border-[#E2E8F0] sticky top-0 h-screen">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-[#E2E8F0]">
          <img
            src={VCET_LOGO_PATH}
            alt="VCET"
            referrerPolicy="no-referrer"
            className="w-8 h-8 object-contain shrink-0"
          />
          <span className="font-semibold text-sm text-[#0F172A] leading-tight">
            VCET Certificate Portal
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 min-h-[42px] rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#EEF4FC] text-[#1E4D92]'
                    : 'text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#E2E8F0] space-y-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#0F172A] truncate">{user.name}</p>
            <p className="text-xs text-[#64748B] truncate font-mono">
              {user.subjectId} · <span className="font-sans capitalize">{user.role}</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowChangePw(true)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 min-h-[36px] text-xs font-medium text-[#475569] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Password
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 min-h-[36px] text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-lg cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-10">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 backdrop-blur-sm border-b border-[#E2E8F0] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={VCET_LOGO_PATH}
              alt="VCET"
              referrerPolicy="no-referrer"
              className="w-7 h-7 object-contain lg:hidden shrink-0"
            />
            <h1 className="text-base sm:text-lg font-bold text-[#0F172A] truncate">{activeTitle}</h1>
          </div>

          <div className="flex items-center gap-1.5 lg:hidden shrink-0">
            <button
              type="button"
              onClick={() => setShowChangePw(true)}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[#475569] hover:bg-[#F1F5F9] cursor-pointer"
              aria-label="Change password"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-6 animate-page-enter" key={activeTab}>
          {activeTab === 'certificates' && (
            <CertificatesTab
              settings={settings}
              todayIst={todayIst}
              initialViewCertId={initialViewCertId}
              onClearInitialViewCert={onClearInitialViewCert}
              onNotify={onNotify}
            />
          )}
          {activeTab === 'students' && (
            <StudentsTab settings={settings} onNotify={onNotify} />
          )}
          {activeTab === 'drive' && (
            <DriveStorageTab
              isAdmin={isAdmin}
              settings={settings}
              onSettingsChanged={loadSettings}
              onNotify={onNotify}
            />
          )}
          {activeTab === 'logs' && <AuditLogTab onNotify={onNotify} />}
          {activeTab === 'admin' && isAdmin && (
            <AdminSettingsTab
              currentUser={user}
              settings={settings}
              onSettingsChanged={loadSettings}
              onNotify={onNotify}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E2E8F0] h-14 grid"
        style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setActiveTab(item.key)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
                active ? 'text-[#1E4D92]' : 'text-[#64748B]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      <ChangePasswordModal
        open={showChangePw}
        onClose={() => setShowChangePw(false)}
        onSuccess={(msg) => onNotify('success', msg)}
      />
    </div>
  );
}
