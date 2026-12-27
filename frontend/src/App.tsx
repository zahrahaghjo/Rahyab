import { useEffect, useState } from 'react';
const API = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1';
export default function App() {
  const [state, setState] = useState<'checking' | 'online' | 'offline'>(
    'checking',
  );
  useEffect(() => {
    fetch(`${API}/health`)
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then(() => setState('online'))
      .catch(() => setState('offline'));
  }, []);
  return (
    <main className="page">
      <section className="hero">
        <div className="mark">ر</div>
        <p className="eyebrow">RAHYAB · LOST & FOUND</p>
        <h1>ره یاب</h1>
        <div className="flex items-center justify-center bg-slate-100">
          <h1 className="text-3xl font-bold text-blue-600">
            Tailwind is working
          </h1>
        </div>
        <p className="sub">سامانه مدیریت و پیگیری اشیای گمشده</p>
        <div className={`status ${state}`}>
          <i />
          {state === 'checking'
            ? 'در حال بررسی سرور...'
            : state === 'online'
              ? 'ارتباط با API برقرار است'
              : 'ارتباط با API برقرار نشد'}
        </div>
      </section>
      <section className="info">
        <h2>پروژه آماده توسعه است</h2>
        <p>
          ماژول‌های احراز هویت، پرونده‌ها، چت هوشمند، وسایل پیدا شده و رزرو طبق
          قرارداد مشترک تیم توسعه داده می‌شوند.
        </p>
        <code>{API}</code>
      </section>
      <footer>RahYab · Team Starter v0.1.0</footer>
    </main>
  );
}
