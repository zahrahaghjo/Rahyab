interface PlateNumberProps {
  value: string;
  className?: string;
}

export function PlateNumber({ value, className = '' }: PlateNumberProps) {
  return (
    <bdi dir="auto" className={`inline-block whitespace-nowrap ${className}`}>
      {value}
    </bdi>
  );
}
