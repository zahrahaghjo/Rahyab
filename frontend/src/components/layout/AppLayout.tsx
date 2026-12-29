import { BusFront, FileText, Headset, LogOut, UserRound } from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';

import wordmark from '../../assets/rahyab-wordmark-ink.svg';
import { useAuth } from '../../features/auth';

const passengerNavItems = [
  { to: '/trips', label: 'سفرهای من', icon: BusFront },
  { to: '/cases', label: 'پرونده‌ها', icon: FileText },
];

export function AppLayout() {
  const navigate = useNavigate();
  const { user, logout, isLoggingOut } = useAuth();
  const navItems =
    user?.role === 'agent'
      ? [
          ...passengerNavItems,
          { to: '/agent', label: 'پنل پشتیبانی', icon: Headset },
        ]
      : passengerNavItems;

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-line/70 bg-surface/80 backdrop-blur-xl">
        <div className="mx-auto grid min-h-16 w-full max-w-5xl grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-3 sm:gap-4 sm:px-4 md:px-6">
          <NavLink
            to="/trips"
            className="flex shrink-0 items-center justify-self-start gap-2 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
          >
            <img
              src="/favicon.svg"
              alt=""
              className="h-9 w-9 shrink-0 rounded-[8px] shadow-glow sm:h-10 sm:w-10 sm:rounded-[9px]"
            />
            <img src={wordmark} alt="ره‌یاب" className="h-5 w-auto sm:h-6" />
          </NavLink>

          <nav
            aria-label="ناوبری اصلی"
            className="flex items-center justify-center gap-3 sm:gap-6"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  aria-label={item.label}
                  className={({ isActive }) =>
                    `inline-flex min-h-11 min-w-11 items-center justify-center text-[13px] transition-colors sm:min-w-0 sm:px-0 sm:text-sm ${
                      isActive
                        ? 'font-semibold text-brand'
                        : 'font-medium text-muted hover:text-ink'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        size={18}
                        aria-hidden="true"
                        className={`sm:hidden ${
                          isActive ? 'text-brand' : 'text-muted'
                        }`}
                      />
                      <span className="hidden sm:inline">{item.label}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>

          {user && (
            <div className="flex items-center justify-self-end gap-2 sm:gap-3">
              <span className="hidden items-center gap-1.5 sm:inline-flex">
                <UserRound
                  size={15}
                  aria-hidden="true"
                  className="text-muted"
                />
                <span
                  dir="ltr"
                  className="max-w-28 truncate font-latin text-xs font-medium text-ink"
                >
                  {user.username}
                </span>
              </span>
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
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-7 md:px-6 md:py-10">
        <Outlet />
      </main>

      <footer className="mx-auto w-full max-w-5xl px-4 pb-6 pt-2 md:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-5 text-xs text-muted">
          <span>ره‌یاب · پیگیری آسان اشیای جاگذاشته‌شده</span>
          <span dir="ltr">RahYab Passenger Portal</span>
        </div>
      </footer>
    </div>
  );
}
