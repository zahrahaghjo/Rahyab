interface LoadingStateProps {
  label?: string;
}

export function LoadingState({
  label = 'در حال بارگذاری...',
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-3.5 py-12 text-center"
    >
      <span
        aria-hidden="true"
        className="relative grid h-12 w-12 place-items-center"
      >
        <span className="absolute inset-0 rounded-full border-2 border-brand/15" />
        <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-brand border-r-brand/50 motion-reduce:animate-none" />
        <span className="h-2 w-2 rounded-full bg-brand shadow-glow" />
      </span>
      <span className="text-sm font-medium text-muted">{label}</span>
    </div>
  );
}
