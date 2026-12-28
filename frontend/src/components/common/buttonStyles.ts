export type ButtonVariant = 'primary' | 'secondary' | 'ghost';

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-brand text-white shadow-glow hover:bg-brand-strong focus-visible:outline-brand',
  secondary:
    'border border-line bg-surface text-ink hover:border-brand/30 hover:bg-brand-tint focus-visible:outline-brand',
  ghost:
    'text-muted hover:bg-brand-tint hover:text-brand focus-visible:outline-brand',
};

const baseClasses =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-semibold leading-5 transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100 [&_svg]:size-4 [&_svg]:shrink-0';

export function buttonClassName(
  variant: ButtonVariant = 'primary',
  className = '',
) {
  return `${baseClasses} ${variantClasses[variant]} ${className}`;
}
