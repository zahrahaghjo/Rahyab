import {
  LayoutDashboard,
  LogOut,
  PackageSearch,
  UserRound,
} from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';

import wordmark from '../../assets/rahyab-wordmark-ink.svg';
import { useAuth } from '../../features/auth';

const navigation = [
  { to: '/agent', label: 'پیشخوان', icon: LayoutDashboard, end: true },
  {
    to: '/agent/found-items',
    label: 'مدیریت اشیای پیداشده',
    icon: PackageSearch,
    end: false,
  },
];

export function AgentLayout() {
  const navigate = useNavigate();
  const { user, logout, isLoggingOut } = useAuth();

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div
      dir="rtl"
      lang="fa"
      data-testid="agent-layout"
      className="flex min-h-screen flex-col"
    >
      <header className="sticky top-0 z-20 border-b border-line/70 bg-surface/90 backdrop-blur-xl">
        <div className="mx-auto flex min-h-16 w-full max-w-7xl items-center justify-between gap-3 px-4 md:px-6">
          <NavLink
            to="/agent"
            aria-label="پیشخوان کارشناس"
            className="flex shrink-0 items-center gap-2 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
          >
            <img
              src="/favicon.svg"
              alt=""
              className="h-9 w-9 rounded-lg shadow-glow"
            />
            <img src={wordmark} alt="RahYab" className="h-5 w-auto sm:h-6" />
          </NavLink>

          <nav
            aria-label="ناوبری کارشناس"
            className="flex items-center gap-1 sm:gap-2"
          >
            {navigation.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                    isActive
                      ? 'bg-brand-tint text-brand'
                      : 'text-muted hover:bg-page hover:text-ink'
                  }`
                }
              >
                <Icon size={17} aria-hidden="true" />
                <span className="hidden sm:inline">{label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            {user && (
              <span className="hidden items-center gap-1.5 sm:inline-flex">
                <UserRound
                  size={15}
                  className="text-muted"
                  aria-hidden="true"
                />
                <span dir="ltr" className="max-w-28 truncate text-xs text-ink">
                  <bdi>{user.username}</bdi>
                </span>
              </span>
            )}
            <div className="group relative">
              <button
                type="button"
                onClick={handleLogout}
                disabled={isLoggingOut}
                aria-label="خروج از حساب"
                aria-describedby="logout-tooltip"
                className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
              >
                <LogOut size={18} aria-hidden="true" className="rotate-180" />
              </button>
              <span
                id="logout-tooltip"
                role="tooltip"
                className="pointer-events-none absolute left-0 top-full z-30 mt-1.5 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-[11px] font-medium leading-none text-white opacity-0 shadow-card transition duration-150 group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none"
              >
                {isLoggingOut ? 'در حال خروج...' : 'خروج از حساب'}
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-6 md:py-9">
        <Outlet />
      </main>
    </div>
  );
}
