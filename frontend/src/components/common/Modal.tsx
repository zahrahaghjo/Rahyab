import { X } from 'lucide-react';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
  ariaLabel: string;
  onClose: () => void;
  children: ReactNode;
  closeDisabled?: boolean;
  maxWidthClassName?: string;
}

export function Modal({
  ariaLabel,
  onClose,
  children,
  closeDisabled = false,
  maxWidthClassName = 'max-w-2xl',
}: ModalProps) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !closeDisabled) onClose();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [closeDisabled, onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex min-h-dvh overflow-y-auto bg-brand-darker/50 p-4 backdrop-blur-sm sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget && !closeDisabled) onClose();
      }}
    >
      <div
        dir="rtl"
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        className={`relative m-auto w-full ${maxWidthClassName} rounded-2xl shadow-2xl`}
      >
        <button
          type="button"
          aria-label="بستن پنجره"
          disabled={closeDisabled}
          onClick={onClose}
          className="absolute left-4 top-4 z-20 grid h-9 w-9 cursor-pointer place-items-center rounded-lg border border-line/70 bg-page text-muted transition-colors hover:border-brand/30 hover:bg-brand-soft hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60"
        >
          <X size={18} aria-hidden="true" />
        </button>
        {children}
      </div>
    </div>,
    document.body,
  );
}
