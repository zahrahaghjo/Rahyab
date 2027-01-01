import { Check, ChevronDown } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export interface SelectFieldOption {
  value: string;
  label: string;
  icon?: LucideIcon;
}

interface SelectFieldProps {
  value: string;
  options: SelectFieldOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  searchAriaLabel?: string;
}

interface DropdownPosition {
  placement: 'top' | 'bottom';
  maxHeight: number;
}

const VIEWPORT_MARGIN = 16;
const TRIGGER_GAP = 8;
const PREFERRED_PANEL_HEIGHT = 220;
const MAX_PANEL_HEIGHT = 320;
const MIN_PANEL_HEIGHT = 120;

function measureDropdown(button: HTMLButtonElement): DropdownPosition {
  const rect = button.getBoundingClientRect();
  const spaceBelow = Math.max(
    0,
    window.innerHeight - rect.bottom - VIEWPORT_MARGIN - TRIGGER_GAP,
  );
  const spaceAbove = Math.max(0, rect.top - VIEWPORT_MARGIN - TRIGGER_GAP);
  const placement: DropdownPosition['placement'] =
    spaceBelow < PREFERRED_PANEL_HEIGHT && spaceAbove > spaceBelow
      ? 'top'
      : 'bottom';
  const available = placement === 'top' ? spaceAbove : spaceBelow;
  return {
    placement,
    maxHeight: Math.max(
      MIN_PANEL_HEIGHT,
      Math.min(MAX_PANEL_HEIGHT, available),
    ),
  };
}

export function SelectField({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
  className = '',
  searchable = false,
  searchPlaceholder = 'جست‌وجو…',
  searchAriaLabel = `جست‌وجو در ${ariaLabel}`,
}: SelectFieldProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [dropdownPosition, setDropdownPosition] = useState<DropdownPosition>({
    placement: 'bottom',
    maxHeight: MAX_PANEL_HEIGHT,
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selected = options.find((option) => option.value === value);
  const SelectedIcon = selected?.icon;
  const normalizedSearch = normalizeSearch(search);
  const visibleOptions =
    searchable && normalizedSearch
      ? options.filter((option) =>
          normalizeSearch(option.label).includes(normalizedSearch),
        )
      : options;

  function updateDropdownPosition() {
    const button = buttonRef.current;
    if (!button) return;
    const next = measureDropdown(button);
    setDropdownPosition((current) =>
      current.placement === next.placement &&
      current.maxHeight === next.maxHeight
        ? current
        : next,
    );
  }

  function openDropdown() {
    updateDropdownPosition();
    setSearch('');
    setOpen(true);
  }

  function closeDropdown() {
    setOpen(false);
    setSearch('');
  }

  useEffect(() => {
    if (!open) return;

    if (searchable) searchRef.current?.focus();

    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setSearch('');
      }
    }

    function handleViewportChange() {
      const button = buttonRef.current;
      if (!button) return;
      const next = measureDropdown(button);
      setDropdownPosition((current) =>
        current.placement === next.placement &&
        current.maxHeight === next.maxHeight
          ? current
          : next,
      );
    }

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [open, searchable]);

  function choose(nextValue: string) {
    onChange(nextValue);
    closeDropdown();
    buttonRef.current?.focus();
  }

  return (
    <div
      ref={rootRef}
      dir="rtl"
      className={`relative ${className}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          closeDropdown();
          buttonRef.current?.focus();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (open) {
            closeDropdown();
          } else {
            openDropdown();
          }
        }}
        onKeyDown={(event) => {
          if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            openDropdown();
          }
        }}
        className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 py-1.5 text-sm text-ink transition-colors hover:border-brand/40 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          {SelectedIcon && (
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
              <SelectedIcon size={16} aria-hidden="true" />
            </span>
          )}
          <span
            className="truncate font-medium"
            title={selected?.label ?? value}
          >
            {selected?.label ?? value}
          </span>
        </span>
        <ChevronDown
          size={18}
          aria-hidden="true"
          className={`shrink-0 text-muted transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      <select
        value={value}
        disabled={disabled}
        tabIndex={-1}
        aria-label={ariaLabel}
        onChange={(event) => {
          onChange(event.target.value);
          closeDropdown();
        }}
        className="sr-only"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>

      {open && (
        <div
          style={{ maxHeight: dropdownPosition.maxHeight }}
          className={`absolute inset-x-0 z-30 flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card ${
            dropdownPosition.placement === 'top'
              ? 'bottom-full mb-2'
              : 'top-full mt-2'
          }`}
        >
          {searchable && (
            <div className="shrink-0 border-b border-line p-2">
              <input
                ref={searchRef}
                type="search"
                value={search}
                aria-label={searchAriaLabel}
                placeholder={searchPlaceholder}
                autoComplete="off"
                onChange={(event) => setSearch(event.target.value)}
                className="min-h-10 w-full rounded-lg border border-line bg-page px-3 text-right text-sm text-ink outline-none placeholder:text-muted focus:border-brand focus:ring-4 focus:ring-brand/10"
              />
            </div>
          )}
          <ul
            role="listbox"
            aria-label={ariaLabel}
            className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-1.5"
          >
            {visibleOptions.length ? (
              visibleOptions.map((option) => {
                const OptionIcon = option.icon;
                const isSelected = option.value === value;
                return (
                  <li key={option.value} role="presentation">
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => choose(option.value)}
                      className={`flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-right text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand ${
                        isSelected
                          ? 'bg-brand-soft/70 font-semibold text-brand'
                          : 'text-ink hover:bg-page'
                      }`}
                    >
                      {OptionIcon && (
                        <span
                          className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${
                            isSelected
                              ? 'bg-surface text-brand'
                              : 'bg-page text-muted'
                          }`}
                        >
                          <OptionIcon size={16} aria-hidden="true" />
                        </span>
                      )}
                      <span className="min-w-0 flex-1 text-right leading-5 [overflow-wrap:anywhere]">
                        {option.label}
                      </span>
                      {isSelected && (
                        <Check
                          size={16}
                          aria-hidden="true"
                          className="text-brand"
                        />
                      )}
                    </button>
                  </li>
                );
              })
            ) : (
              <li
                role="presentation"
                className="px-3 py-3 text-center text-sm text-muted"
              >
                خودرویی با این شماره پلاک پیدا نشد.
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

function normalizeSearch(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\s\-–—ـ]/g, '')
    .toLocaleLowerCase();
}
