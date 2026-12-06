import type { ShapeKind } from '@p1l/core';

/** Points of a regular n-gon in a 24-unit box, first vertex at the top. */
export function regularPolygon(n: number, r = 9.5, cx = 12, cy = 12.5): string {
  return Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
}

/** A five-point star alternating outer and inner radius. */
function star(outer = 10, inner = 4.2): string {
  return Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    return `${(12 + r * Math.cos(a)).toFixed(1)},${(12.8 + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
}

const POLYGONS: Partial<Record<ShapeKind, string>> = {
  triangle: '12,3 21.5,20.5 2.5,20.5',
  diamond: '12,2 22,12 12,22 2,12',
  pentagon: regularPolygon(5),
  hexagon: regularPolygon(6),
  octagon: regularPolygon(8),
  star: star(),
  chevron: '3,5 15,5 21,12 15,19 3,19 9,12',
  arrow: '2,9 13,9 13,4 22,12 13,20 13,15 2,15',
  parallelogram: '7,6 22,6 17,18 2,18',
  trapezoid: '7,6 17,6 22,18 2,18',
  polygon: regularPolygon(7),
};

/** Small 1-bit-looking preview of a preset shape: black stroke, square joins, no anti-aliasing. */
export function ShapePreview({ kind }: { kind: ShapeKind }) {
  const pts = POLYGONS[kind];
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="miter" shapeRendering="crispEdges">
      {pts !== undefined && <polygon points={pts} />}
      {kind === 'warning' && (
        <>
          <polygon points="12,2.5 22,20.5 2,20.5" />
          <path d="M12 9v5M12 16.5v2" />
        </>
      )}
      {kind === 'flag' && <path d="M4 22V3M4 4h16l-4 5 4 5H4" />}
      {kind === 'checkbox' && (
        <>
          <rect x="3" y="3" width="18" height="18" />
          <path d="M7 12l4 4 6-8" />
        </>
      )}
    </svg>
  );
}
