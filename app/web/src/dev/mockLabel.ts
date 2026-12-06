/**
 * Stand-in label renderer for hi-fi screens until @p1l/core's render lands.
 * Draws with Canvas 2D at dot resolution and thresholds to 1-bit, so thumbnails look like paper.
 */
export interface MockLabel {
  w: number;
  h: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

export function renderMock({ w, h, draw }: MockLabel): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return c;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  draw(ctx, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * (d[i] ?? 255) + 0.587 * (d[i + 1] ?? 255) + 0.114 * (d[i + 2] ?? 255);
    const v = lum < 128 ? 17 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const font = (px: number, weight = 700, family = 'Inter Variable, Inter, sans-serif') => `${weight} ${px}px ${family}`;

/** A few realistic labels for screens and the gallery. */
export const MOCK_LABELS: Record<string, MockLabel> = {
  pantry: {
    w: 384,
    h: 240,
    draw(ctx, w) {
      ctx.fillRect(0, 0, w, 64);
      ctx.fillStyle = '#fff';
      ctx.font = font(36, 800);
      ctx.textBaseline = 'middle';
      ctx.fillText('PANTRY', 20, 34);
      ctx.fillStyle = '#000';
      ctx.font = font(52, 800);
      ctx.fillText('Basmati rice', 20, 118);
      ctx.font = font(22, 500);
      ctx.fillText('Opened  05 Dec 2026', 20, 180);
      ctx.fillText('Best by  05 Jun 2027', 20, 212);
    },
  },
  bin: {
    w: 384,
    h: 240,
    draw(ctx, w, h) {
      ctx.lineWidth = 4;
      ctx.strokeRect(6, 6, w - 12, h - 12);
      ctx.font = font(26, 600);
      ctx.textBaseline = 'top';
      ctx.fillText('BIN A-14', 24, 24);
      ctx.font = font(44, 800);
      ctx.fillText('M3 screws', 24, 70);
      ctx.font = font(22, 500);
      ctx.fillText('Hex socket · 8 mm', 24, 128);
      // fake QR block
      const s = 6;
      for (let y = 0; y < 17; y++)
        for (let x = 0; x < 17; x++) if ((x * 7 + y * 13 + x * y) % 3 === 0) ctx.fillRect(268 + x * s, 120 + y * s, s, s);
      ctx.fillRect(268, 120, 24, 24);
      ctx.fillRect(268 + 78, 120, 24, 24);
      ctx.fillRect(268, 120 + 78, 24, 24);
    },
  },
  cable: {
    w: 384,
    h: 240,
    draw(ctx, w, h) {
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.setLineDash([12, 8]);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = font(40, 800);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('NAS → SW-2', w / 2, h / 4);
      ctx.fillText('NAS → SW-2', w / 2, (3 * h) / 4);
    },
  },
  warning: {
    w: 384,
    h: 240,
    draw(ctx, w, h) {
      ctx.beginPath();
      ctx.moveTo(70, 30);
      ctx.lineTo(126, 130);
      ctx.lineTo(14, 130);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = font(64, 900);
      ctx.textAlign = 'center';
      ctx.fillText('!', 70, 124);
      ctx.fillStyle = '#000';
      ctx.textAlign = 'left';
      ctx.font = font(40, 900);
      ctx.fillText('HIGH', 148, 72);
      ctx.fillText('VOLTAGE', 148, 120);
      ctx.fillRect(0, h - 64, w, 64);
      ctx.fillStyle = '#fff';
      ctx.font = font(24, 700);
      ctx.fillText('Isolate before opening', 20, h - 24);
    },
  },
  spool: {
    w: 384,
    h: 640,
    draw(ctx, w) {
      ctx.fillRect(0, 0, w, 120);
      ctx.fillStyle = '#fff';
      ctx.font = font(64, 900);
      ctx.textBaseline = 'middle';
      ctx.fillText('PETG', 24, 62);
      ctx.fillStyle = '#000';
      ctx.font = font(44, 800);
      ctx.fillText('Galaxy Black', 24, 190);
      ctx.font = font(28, 500);
      ctx.fillText('1.75 mm · 1 kg', 24, 250);
      ctx.fillText('Nozzle  235–245 °C', 24, 330);
      ctx.fillText('Bed  75–85 °C', 24, 380);
      ctx.fillText('Opened  05 Dec 2026', 24, 460);
      ctx.lineWidth = 3;
      ctx.strokeRect(24, 520, w - 48, 90);
      ctx.font = font(24, 600);
      ctx.fillText('Dry 65 °C · 4 h', 44, 566);
    },
  },
};
