import { Link } from 'react-router-dom';

import { buttonClassName } from '../components/common/buttonStyles';
import { Card } from '../components/common/Card';
import { useAuth } from '../features/auth/useAuth';
import { getRoleHomePath } from '../routes/authRoutes';

export function UnauthorizedPage() {
  const { user } = useAuth();
  const fallbackPath = user ? getRoleHomePath(user.role) : '/login';

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md items-center px-4 py-10">
      <Card className="w-full p-6 text-center sm:p-8">
        <p className="text-sm font-semibold text-brand">RahYab</p>
        <h1 className="mt-3 text-2xl font-extrabold text-ink">
          دسترسی به این صفحه مجاز نیست
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          این حساب اجازه مشاهده این بخش را ندارد.
        </p>
        <Link to={fallbackPath} className={`${buttonClassName()} mt-6`}>
          بازگشت به صفحه مجاز
        </Link>
      </Card>
    </main>
  );
}
