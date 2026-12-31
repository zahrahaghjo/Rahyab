import { Link } from 'react-router-dom';

import { buttonClassName } from '../components/common/buttonStyles';
import { EmptyState } from '../components/common/EmptyState';

export function NotFoundPage() {
  return (
    <EmptyState
      title="صفحه مورد نظر یافت نشد"
      description="نشانی وارد شده وجود ندارد یا جابه‌جا شده است."
      action={
        <Link to="/trips" className={buttonClassName('primary')}>
          بازگشت به سفرهای من
        </Link>
      }
    />
  );
}
