import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface BackLinkProps {
  to: string;
  children: ReactNode;
}

export function BackLink({ to, children }: BackLinkProps) {
  return (
    <Link
      to={to}
      className="mb-4 inline-flex items-center gap-1.5 rounded-lg text-sm font-medium leading-5 text-brand transition-colors hover:text-brand-strong focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand [&_svg]:size-4 [&_svg]:shrink-0"
    >
      <ArrowRight aria-hidden="true" />
      {children}
    </Link>
  );
}
