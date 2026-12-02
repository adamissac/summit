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
 * Marching squares over a scalar grid. Calls seg() once per contour segment.
 * v is (cols+1)*(rows+1) values, row-major.
 */
export function contours(
  v: Float32Array, cols: number, rows: number, cell: number, level: number,
  ctx: CanvasRenderingContext2D, ox = 0, oy = 0,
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

export function startTopo(canvas: HTMLCanvasElement, reduced: boolean) {
  const ctx = canvas.getContext('2d')!;
  let W = 0, H = 0, dpr = 1, cell = 12, cols = 0, rows = 0;
  let field = new Float32Array(0);
  const mouse = { x: -9999, y: -9999, sx: -9999, sy: -9999, amp: 0, target: 0 };
  let scrollY = 0, progress = 0, t = Math.random() * 10, last = 0, raf = 0, dirty = true;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    cell = W < 700 ? 16 : 12;
    cols = Math.ceil(W / cell) + 1; rows = Math.ceil(H / cell) + 1;
    field = new Float32Array((cols + 1) * (rows + 1));
    dirty = true;
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    // ~30fps is plenty for drifting terrain and halves the work
    if (!dirty && now - last < 33) return;
    const dt = Math.min(now - last, 60);
    last = now;
    if (!reduced) t += dt * 0.000035;

    mouse.amp += (mouse.target - mouse.amp) * 0.06;
    if (mouse.sx < -9000) { mouse.sx = mouse.x; mouse.sy = mouse.y; }
    mouse.sx += (mouse.x - mouse.sx) * 0.12;
    mouse.sy += (mouse.y - mouse.sy) * 0.12;
    draw();
    dirty = false;
  }

  function draw() {
    const s = 1 / 520;
    const shift = scrollY * 0.22; // terrain slides slower than the page: parallax
    const sig2 = 2 * 130 * 130;
    const w = cols + 1;
    for (let j = 0; j <= rows; j++) {
      const y = j * cell;
      for (let i = 0; i <= cols; i++) {
        const x = i * cell;
        let h = terrain(x * s, (y + shift) * s, t);
        if (mouse.amp > 0.01) {
          const dx = x - mouse.sx, dy = y - mouse.sy;
          h += 0.85 * mouse.amp * Math.exp(-(dx * dx + dy * dy) / sig2);
        }
        field[j * w + i] = h;
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const step = 0.085;
    // contour levels creep upward as you climb, so the map "passes" beneath you
    const off = (progress * 3.4) % step;
    const base = Math.floor(-1.3 / step);
    // thinner, fainter air near the summit
    const fade = 1 - progress * 0.35;
    for (let k = 0; k < 36; k++) {
      const n = base + k;
      const lvl = n * step + off;
      const index = n % 5 === 0;
      ctx.beginPath();
      contours(field, cols, rows, cell, lvl, ctx);
      ctx.lineWidth = index ? 1.1 : 0.7;
      ctx.strokeStyle = index
        ? `rgba(168,196,206,${0.25 * fade})`
        : `rgba(150,180,192,${0.115 * fade})`;
      ctx.stroke();
    }
  }

  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.target = 1;
  }, { passive: true });
  document.addEventListener('pointerleave', () => { mouse.target = 0; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelAnimationFrame(raf);
    else { last = performance.now(); raf = requestAnimationFrame(frame); }
  });

  if (reduced) {
    // one still frame, redrawn only when the page actually moves
    const still = () => { draw(); };
    still();
    window.addEventListener('resize', still);
    return { setScroll(y: number, p: number) { scrollY = y; progress = p; still(); } };
  }
  raf = requestAnimationFrame(frame);
  return { setScroll(y: number, p: number) { scrollY = y; progress = p; dirty = true; } };
}
