interface LabRangeProps {
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
  valueText: string;
}

export function LabRange({ min, max, value, onChange, valueText }: LabRangeProps) {
  const progress = ((value - min) / (max - min)) * 100;
  return (
    <input
      type="range"
      min={min}
      max={max}
      value={value}
      aria-valuetext={valueText}
      style={{ backgroundSize: `${progress}% 3px, 100% 3px` }}
      onChange={(e) => onChange(e.target.valueAsNumber)}
    />
  );
}
