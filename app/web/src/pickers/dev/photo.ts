/** A synthetic "photo" (sky gradient, sun, hills, a sign) so the importer can be shown without a real file. */
export function makePhoto(): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = 1600;
  c.height = 1200;
  const ctx = c.getContext('2d');
  if (!ctx) return Promise.reject(new Error('no 2d context'));
  const sky = ctx.createLinearGradient(0, 0, 0, 1200);
  sky.addColorStop(0, '#5b8fd6');
  sky.addColorStop(1, '#f3d9a8');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1600, 1200);
  ctx.fillStyle = '#ffd34d';
  ctx.beginPath();
  ctx.arc(1180, 330, 150, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3d6b3a';
  ctx.beginPath();
  ctx.moveTo(0, 900);
  ctx.quadraticCurveTo(400, 620, 800, 860);
  ctx.quadraticCurveTo(1200, 1050, 1600, 780);
  ctx.lineTo(1600, 1200);
  ctx.lineTo(0, 1200);
  ctx.fill();
  ctx.fillStyle = '#6b4a2b';
  ctx.fillRect(420, 640, 36, 360);
  ctx.fillStyle = '#f5f1e8';
  ctx.fillRect(280, 520, 320, 160);
  ctx.fillStyle = '#222';
  ctx.font = '700 72px sans-serif';
  ctx.fillText('SHED', 340, 625);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'));
}
