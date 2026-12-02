import { createNoise3D } from 'simplex-noise';

// Seeded so the terrain is the same mountain on every visit.
function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const noise3 = createNoise3D(mulberry32(2029));

export function terrain(x: number, y: number, t: number) {
  return 0.62 * noise3(x, y, t) + 0.28 * noise3(x * 2.1, y * 2.1, t * 1.3 + 7) + 0.1 * noise3(x * 4.3, y * 4.3, t * 1.7 + 19);
}

/**
 * Marching squares over a scalar grid; appends contour segments to ctx (a context or Path2D).
 * v is (cols+1)*(rows+1) values, row-major.
 */
export function contours(
  v: Float32Array, cols: number, rows: number, cell: number, level: number,
  ctx: CanvasPath, ox = 0, oy = 0,
) {
  const w = cols + 1;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = v[j * w + i], b = v[j * w + i + 1], c = v[(j + 1) * w + i + 1], d = v[(j + 1) * w + i];
      const idx = (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (d > level ? 1 : 0);
      if (idx === 0 || idx === 15) continue;
      const x = ox + i * cell, y = oy + j * cell;
      // edge crossings: top, right, bottom, left
      const top = () => [x + cell * ((level - a) / (b - a)), y];
      const right = () => [x + cell, y + cell * ((level - b) / (c - b))];
      const bottom = () => [x + cell * ((level - d) / (c - d)), y + cell];
      const left = () => [x, y + cell * ((level - a) / (d - a))];
      const line = (p: number[], q: number[]) => { ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); };
      switch (idx) {
        case 1: case 14: line(left(), bottom()); break;
        case 2: case 13: line(bottom(), right()); break;
        case 3: case 12: line(left(), right()); break;
        case 4: case 11: line(top(), right()); break;
        case 6: case 9: line(top(), bottom()); break;
        case 7: case 8: line(left(), top()); break;
        case 5: line(top(), right()); line(left(), bottom()); break; // saddle: b and d high
        case 10: line(left(), top()); line(bottom(), right()); break; // saddle: a and c high
      }
    }
  }
}

/** Static paper background: faint contour lines, drawn once per resize. */
export function startPaper(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  function draw() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth, H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const cell = W < 700 ? 14 : 12;
    const cols = Math.ceil(W / cell) + 1, rows = Math.ceil(H / cell) + 1;
    const field = new Float32Array((cols + 1) * (rows + 1));
    const s = 1 / 640;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) field[j * (cols + 1) + i] = terrain(i * cell * s + 3, j * cell * s + 9, 0.7);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    for (let k = -14; k <= 14; k++) {
      ctx.beginPath();
      contours(field, cols, rows, cell, k * 0.075, ctx);
      ctx.lineWidth = k % 5 === 0 ? 0.9 : 0.6;
      ctx.strokeStyle = k % 5 === 0 ? 'rgba(236, 230, 218, .075)' : 'rgba(236, 230, 218, .035)';
      ctx.stroke();
    }
  }
  let t = 0;
  let lastW = 0;
  window.addEventListener('resize', () => {
    // mobile URL-bar show/hide changes height only; don't redraw for that
    if (window.innerWidth === lastW && Math.abs(canvas.height / (window.devicePixelRatio || 1) - window.innerHeight) < 140) return;
    clearTimeout(t); t = window.setTimeout(() => { lastW = window.innerWidth; draw(); }, 150);
  });
  lastW = window.innerWidth;
  draw();
}
