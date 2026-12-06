import s from './misc.module.css';

export type LineStyle = 'solid' | 'dashed' | 'dotted' | 'double' | 'dash-dot';

const LABELS: Record<LineStyle, string> = {
  solid: 'Solid',
  dashed: 'Dashed',
  dotted: 'Dotted',
  double: 'Double',
  'dash-dot': 'Dash-dot',
};

function Preview({ style }: { style: LineStyle }) {
  const common = { stroke: 'currentColor', strokeWidth: 2, fill: 'none' } as const;
  switch (style) {
    case 'solid':
      return <line x1="0" y1="4" x2="28" y2="4" {...common} />;
    case 'dashed':
      return <line x1="0" y1="4" x2="28" y2="4" {...common} strokeDasharray="6 3" />;
    case 'dotted':
      return <line x1="1" y1="4" x2="28" y2="4" {...common} strokeDasharray="2 2" />;
    case 'double':
      return (
        <>
          <line x1="0" y1="2" x2="28" y2="2" {...common} strokeWidth={1.5} />
          <line x1="0" y1="6" x2="28" y2="6" {...common} strokeWidth={1.5} />
        </>
      );
    case 'dash-dot':
      return <line x1="0" y1="4" x2="28" y2="4" {...common} strokeDasharray="6 2 2 2" />;
  }
}

export function LineStylePicker({
  value,
  onChange,
  options = ['solid', 'dashed', 'dotted', 'double', 'dash-dot'],
}: {
  value: LineStyle | null;
  onChange: (v: LineStyle) => void;
  options?: LineStyle[];
}) {
  return (
    <div role="radiogroup" aria-label="Line style" className={s.lineStyles}>
      {options.map((o) => (
        <button key={o} type="button" role="radio" aria-checked={value === o} aria-label={LABELS[o]} title={LABELS[o]} className={s.lineStyle} onClick={() => onChange(o)}>
          <svg viewBox="0 0 28 8" aria-hidden>
            <Preview style={o} />
          </svg>
        </button>
      ))}
    </div>
  );
}
