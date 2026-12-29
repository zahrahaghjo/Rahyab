import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { itemTypeMeta, itemTypes } from './presentation';
import type { ItemType } from './types';

interface ItemTypeSelectProps {
  value: ItemType;
  onChange: (value: ItemType) => void;
  disabled?: boolean;
}

export function ItemTypeSelect({
  value,
  onChange,
  disabled = false,
}: ItemTypeSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const selectedMeta = itemTypeMeta[value];
  const SelectedIcon = selectedMeta.icon;

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  function choose(nextValue: ItemType) {
    onChange(nextValue);
    setOpen(false);
    buttonRef.current?.focus();
  }

  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          setOpen(false);
          buttonRef.current?.focus();
        }
      }}
    >
      <button
        ref={buttonRef}
        id="item_type"
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls="item_type-options"
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink transition-colors hover:border-brand/40 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
            <SelectedIcon size={16} aria-hidden="true" />
          </span>
          <span className="truncate font-medium">{selectedMeta.label}</span>
        </span>
        <ChevronDown
          size={18}
          aria-hidden="true"
          className={`shrink-0 text-muted transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <ul
          id="item_type-options"
          role="listbox"
          aria-label="نوع شیء"
          className="absolute inset-x-0 top-full z-20 mt-2 space-y-0.5 rounded-xl border border-line bg-surface p-1.5 shadow-card"
        >
          {itemTypes.map((type) => {
            const meta = itemTypeMeta[type.value];
            const OptionIcon = meta.icon;
            const selected = type.value === value;
            return (
              <li key={type.value} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => choose(type.value)}
                  className={`flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-right text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand ${
                    selected
                      ? 'bg-brand-soft/70 font-semibold text-brand'
                      : 'text-ink hover:bg-page'
                  }`}
                >
                  <span
                    className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${
                      selected ? 'bg-surface text-brand' : 'bg-page text-muted'
                    }`}
                  >
                    <OptionIcon size={16} aria-hidden="true" />
                  </span>
                  <span className="flex-1">{meta.label}</span>
                  {selected && (
                    <Check
                      size={16}
                      aria-hidden="true"
                      className="text-brand"
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
