import { BusFront, FileText } from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';

import wordmark from '../../assets/rahyab-wordmark-ink.svg';

const navItems = [
  { to: '/trips', label: 'سفرهای من', icon: BusFront },
  { to: '/cases', label: 'پرونده‌ها', icon: FileText },
];

export function AppLayout() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-line/70 bg-surface/80 backdrop-blur-xl">
        <div className="mx-auto flex min-h-16 w-full max-w-5xl items-center justify-between gap-2 px-3 sm:px-4 md:px-6">
          <NavLink
            to="/trips"
            className="flex shrink-0 items-center gap-2 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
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
            className="flex items-center gap-1 sm:gap-2"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `group inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:px-3 sm:text-sm ${
                      isActive ? 'text-brand' : 'text-muted hover:text-ink'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        size={16}
                        aria-hidden="true"
                        className={
                          isActive
                            ? 'text-brand'
                            : 'text-muted transition-colors group-hover:text-ink'
                        }
                      />
                      <span>{item.label}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>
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
