// The climb: a hand-drawn figure pushing a boulder up a slope. Scroll moves
// him toward the next checkpoint (one per project). His progress eases toward
// the scroll position with a speed cap, so he trudges instead of teleporting.
// The pencil jitter is fixed (seeded), so lines stay put and motion stays smooth.

export const SUMMIT_M = 2029; // class of 2029
// where each checkpoint sits along the climb (0..1); summit last
export const CAMP_AT = [0.12, 0.27, 0.42, 0.57, 0.72, 0.86, 1];

const ANG = (25 * Math.PI) / 180;
const UX = Math.cos(ANG), UY = -Math.sin(ANG); // uphill direction (screen coords)
const NX = -Math.sin(ANG), NY = -Math.cos(ANG); // slope normal, pointing up
const LEN = 2300; // slope length to the summit, world px
const START = 120; // boulder start along the slope
const R = 44; // boulder radius: about the climber's height, like the drawing

const INK = '230, 237, 240';
const ORANGE = '#f0703a';

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** point on the ground: flat valley before 0, slope up to LEN, then a drop */
function ground(s: number) {
  if (s <= 0) return { x: s, y: 0 };
  if (s <= LEN) return { x: s * UX, y: s * UY };
  const d = s - LEN, a = (55 * Math.PI) / 180;
  return { x: LEN * UX + d * Math.cos(a), y: LEN * UY + d * Math.sin(a) };
}
const sOf = (p: number) => START + p * (LEN - START);

type Camp = { el: HTMLElement; id: string; name: string; elev: number };

export function startScene(reduced: boolean) {
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const hudName = document.getElementById('sceneCamp')!;
  const alti = document.getElementById('alti')!;
  const ctx = canvas.getContext('2d')!;
  const camps: Camp[] = Array.from(document.querySelectorAll<HTMLElement>('main [data-camp]')).map((el) => ({
    el, id: el.id, name: el.dataset.camp || '', elev: Number((el.dataset.elevM || '0').replace(/,/g, '')),
  }));
  camps.forEach((c) => c.el.querySelectorAll('[data-elev]').forEach((s) => (s.textContent = `${c.elev.toLocaleString('en-US')} m`)));
  const n = camps.length;

  // ground hatching and boulder scribbles are fixed shapes, drawn every frame
  const r0 = rng(7);
  const hatch = Array.from({ length: 520 }, () => {
    const s = -700 + r0() * (LEN + 1300);
    return { s, d: 4 + Math.pow(r0(), 1.7) * 170, l: 8 + r0() * 22, a: -0.12 + r0() * 0.24 };
  });
  const r1 = rng(11);
  const scribbles = Array.from({ length: 90 }, () => {
    const pick = () => { for (;;) { const x = (r1() * 2 - 1) * R, y = (r1() * 2 - 1) * R; if (x * x + y * y < R * R * 0.9) return [x, y]; } };
    const a = pick(), b = pick(), c = pick();
    return [...a, ...c, ...b];
  });

  let W = 0, H = 0, dpr = 1, k = 1;
  let target = 0, shown = 0, raf = 0;
  const seed = 1;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    k = Math.min(H / 470, W / 400);
    draw();
  }

  function draw() {
    const p = shown;
    const sb = sOf(p);
    const rand = rng(seed);
    const j = (m: number) => (reduced ? 0 : (rand() - 0.5) * m);

    // camera: hold the boulder at an anchor until the summit comes into frame
    const ax = (W * 0.36) / k, ay = (H * 0.6) / k;
    const sCam = Math.min(sb, LEN - (W * 0.36) / k / UX);
    const cb = ground(sCam);
    const camX = cb.x + NX * R - ax, camY = cb.y + NY * R - ay;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.setTransform(dpr * k, 0, 0, dpr * k, -camX * dpr * k, -camY * dpr * k);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // ground hatching (below the line, fading with depth), batched by shade
    ctx.lineWidth = 0.9;
    for (let band = 0; band < 5; band++) {
      ctx.beginPath();
      for (const h of hatch) {
        if (Math.min(4, Math.floor((h.d / 190) * 5)) !== band) continue;
        const g = ground(h.s);
        const x = g.x - NX * h.d, y = g.y - NY * h.d;
        const ang = (h.s > LEN ? (55 * Math.PI) / 180 : h.s <= 0 ? 0 : -ANG) + h.a;
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(ang) * h.l + j(1.5), y + Math.sin(ang) * h.l + j(1.5));
      }
      ctx.strokeStyle = `rgba(${INK}, ${(0.3 * (1 - (band + 0.5) / 5)).toFixed(3)})`;
      ctx.stroke();
    }

    // the slope: two loose passes, like a pencil going over it twice
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      for (let s = -800; s <= LEN + 700; s += 40) {
        const g = ground(s);
        const x = g.x + j(2.2), y = g.y + j(2.2) + pass * 1.2;
        s === -800 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.strokeStyle = `rgba(${INK}, ${pass ? 0.35 : 0.75})`;
      ctx.lineWidth = pass ? 0.8 : 1.4;
      ctx.stroke();
    }

    // trail walked so far, in orange
    ctx.beginPath();
    for (let s = START - 40; s <= sb; s += 10) {
      const g = ground(s);
      s === START - 40 ? ctx.moveTo(g.x + NX * 2.5, g.y + NY * 2.5) : ctx.lineTo(g.x + NX * 2.5, g.y + NY * 2.5);
    }
    ctx.strokeStyle = ORANGE;
    ctx.lineWidth = 2;
    ctx.stroke();

    // checkpoint flags
    let cur = -1;
    CAMP_AT.forEach((q, i) => {
      const reached = p >= q - 0.004;
      if (reached) cur = i;
      const g = ground(sOf(q) + R * 1.6);
      const top = i === CAMP_AT.length - 1 ? 112 : 96;
      ctx.strokeStyle = `rgba(${INK}, ${reached ? 0.9 : 0.4})`;
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.lineTo(g.x + j(1), g.y - top); ctx.stroke();
      ctx.fillStyle = reached ? ORANGE : `rgba(${INK}, .25)`;
      ctx.beginPath(); ctx.moveTo(g.x, g.y - top); ctx.lineTo(g.x + 18, g.y - top + 6.5); ctx.lineTo(g.x, g.y - top + 13); ctx.closePath(); ctx.fill();
    });

    // boulder: rolls as it climbs
    const gb = ground(sb);
    const cx = gb.x + NX * R, cy = gb.y + NY * R;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(sb / R);
    ctx.fillStyle = 'rgba(13, 21, 23, .92)';
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = `rgba(${INK}, .42)`;
    ctx.beginPath();
    for (const sc of scribbles) {
      ctx.moveTo(sc[0] + j(1.5), sc[1] + j(1.5));
      ctx.quadraticCurveTo(sc[2], sc[3], sc[4] + j(1.5), sc[5] + j(1.5));
    }
    ctx.stroke();
    for (let pass = 0; pass < 3; pass++) {
      ctx.beginPath();
      ctx.ellipse(j(1.5), j(1.5), R + j(2), R + j(2), rand() * 6, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${INK}, ${pass ? 0.4 : 0.8})`;
      ctx.lineWidth = pass ? 0.8 : 1.3;
      ctx.stroke();
    }
    ctx.restore();

    drawFigure(sb, cx, cy, j);

    // labels in screen space so text stays crisp at any scale
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    CAMP_AT.forEach((q, i) => {
      const g = ground(sOf(q) + R * 1.6);
      const top = i === CAMP_AT.length - 1 ? 112 : 96;
      const x = (g.x - camX) * k + 8, y = (g.y - top - camY) * k - 8;
      if (x < -200 || x > W + 50 || y < -20 || y > H + 20) return;
      const reached = p >= q - 0.004;
      const summit = i === CAMP_AT.length - 1;
      ctx.font = '500 13px "Inter Variable", sans-serif';
      if (x + 14 + ctx.measureText(camps[i]?.name ?? '').width > W - 4) return; // never clip a label at the edge
      ctx.font = '500 11px "IBM Plex Mono", monospace';
      ctx.fillStyle = reached ? ORANGE : `rgba(${INK}, .45)`;
      const num = summit ? '▲' : String(i + 1).padStart(2, '0');
      ctx.fillText(num, x - 8, y);
      ctx.font = '500 13px "Inter Variable", sans-serif';
      ctx.fillStyle = `rgba(${INK}, ${reached ? 0.95 : 0.5})`;
      ctx.fillText(camps[i]?.name ?? '', x + 14, y);
    });

    // HUD
    let e = 0;
    if (p <= CAMP_AT[0]) e = (camps[0]?.elev ?? 0) * (p / CAMP_AT[0]);
    else {
      let i = 0;
      while (i < n - 1 && p > CAMP_AT[i + 1]) i++;
      e = i >= n - 1 ? camps[n - 1].elev : camps[i].elev + (camps[i + 1].elev - camps[i].elev) * ((p - CAMP_AT[i]) / (CAMP_AT[i + 1] - CAMP_AT[i]));
    }
    alti.textContent = Math.round(p >= 0.999 ? SUMMIT_M : e).toLocaleString('en-US');
    hudName.textContent = cur < 0 ? 'Base camp' : camps[cur].id === 'top' ? 'Summit' : `Camp ${String(cur + 1).padStart(2, '0')} · ${camps[cur].name}`;
  }

  function drawFigure(sb: number, cx: number, cy: number, j: (m: number) => number) {
    type P = { x: number; y: number };
    const add = (a: P, x: number, y: number): P => ({ x: a.x + x, y: a.y + y });
    // pose, built back from where the hands meet the rock (screen coords, y down)
    const handA: P = { x: cx + Math.cos(3.36) * R, y: cy + Math.sin(3.36) * R }; // lower hand
    const handB: P = { x: cx + Math.cos(3.62) * R, y: cy + Math.sin(3.62) * R }; // upper hand
    const sh = add(handA, -21, 11);
    let head = add(sh, 7, -9);
    const hd = Math.hypot(head.x - cx, head.y - cy);
    if (hd < R + 8) head = { x: cx + ((head.x - cx) / hd) * (R + 8), y: cy + ((head.y - cy) / hd) * (R + 8) };
    const hip = add(sh, -31, 22);
    const groundAt = (x: number) => ground(x / UX).y; // slope only; figure never stands on the flat
    const stride = (sb / 26) * Math.PI;
    const footAt = (dx: number, lift: number): P => ({ x: hip.x + dx, y: groundAt(hip.x + dx) - lift });
    const swing = Math.sin(stride);
    const fFront = footAt(13 + swing * 8, Math.max(0, Math.cos(stride)) * 4);
    const fBack = footAt(-11 - swing * 8, Math.max(0, -Math.cos(stride)) * 4);
    const knee = (h: P, f: P): P => {
      const L = 34;
      const d = Math.min(Math.hypot(f.x - h.x, f.y - h.y), 2 * L - 0.5);
      const off = Math.sqrt(Math.max(0, L * L - (d / 2) ** 2));
      let px = -(f.y - h.y), py = f.x - h.x;
      const pl = Math.hypot(px, py) || 1; px /= pl; py /= pl;
      if (px < 0) { px = -px; py = -py; } // knees bend forward, uphill
      return { x: (h.x + f.x) / 2 + px * off, y: (h.y + f.y) / 2 + py * off };
    };
    const elbow = (h: P): P => ({ x: (sh.x + h.x) / 2 - 1, y: (sh.y + h.y) / 2 + 5 });

    const stroke = (pts: P[], w: number, al = 0.92) => {
      for (let pass = 0; pass < 2; pass++) {
        ctx.strokeStyle = `rgba(${INK}, ${pass ? al * 0.45 : al})`;
        ctx.lineWidth = pass ? w * 0.4 : w;
        ctx.beginPath();
        pts.forEach((q, i) => (i ? ctx.lineTo(q.x + j(pass ? 3 : 1), q.y + j(pass ? 3 : 1)) : ctx.moveTo(q.x + j(pass ? 3 : 1), q.y + j(pass ? 3 : 1))));
        ctx.stroke();
      }
    };

    // far limbs, fainter
    stroke([hip, knee(hip, fBack), fBack, add(fBack, 6, 0)], 5, 0.55);
    stroke([sh, elbow(handB), handB], 4, 0.55);
    // torso: a tapered scribbled mass
    ctx.fillStyle = `rgba(${INK}, .9)`;
    const tx = sh.x - hip.x, ty = sh.y - hip.y, tl = Math.hypot(tx, ty);
    const nx = -ty / tl, ny = tx / tl;
    ctx.beginPath();
    ctx.moveTo(hip.x + nx * 4.5 + j(1), hip.y + ny * 4.5 + j(1));
    ctx.lineTo(sh.x + nx * 7 + j(1), sh.y + ny * 7 + j(1));
    ctx.lineTo(sh.x - nx * 6 + j(1), sh.y - ny * 6 + j(1));
    ctx.lineTo(hip.x - nx * 5.5 + j(1), hip.y - ny * 5.5 + j(1));
    ctx.closePath();
    ctx.fill();
    for (let i = 0; i < 7; i++) {
      const t = i / 6, x = hip.x + tx * t, y = hip.y + ty * t;
      stroke([{ x: x - nx * 8, y: y - ny * 8 }, { x: x + nx * 8, y: y + ny * 8 }], 0.8, 0.4);
    }
    // near limbs
    stroke([hip, knee(hip, fFront), fFront, add(fFront, 7, 0)], 6);
    stroke([sh, elbow(handA), handA], 4.6);
    ctx.fillStyle = `rgba(${INK}, .92)`;
    ctx.beginPath(); ctx.ellipse(head.x + j(0.8), head.y + j(0.8), 7.5, 8.5, -0.5, 0, Math.PI * 2); ctx.fill();
  }

  function read() {
    const y = window.scrollY + window.innerHeight * 0.5;
    const ts = camps.map((c) => c.el.getBoundingClientRect().top + window.scrollY);
    const y0 = window.innerHeight * 0.5;
    let p: number;
    if (y < ts[0]) p = CAMP_AT[0] * Math.max(0, (y - y0) / Math.max(1, ts[0] - y0));
    else {
      let i = 0;
      while (i < n - 1 && y >= ts[i + 1]) i++;
      p = i === n - 1 ? 1 : CAMP_AT[i] + (CAMP_AT[i + 1] - CAMP_AT[i]) * ((y - ts[i]) / Math.max(1, ts[i + 1] - ts[i]));
    }
    target = Math.min(1, Math.max(0, p));
    if (reduced) { shown = target; draw(); return; }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function tick() {
    raf = 0;
    const d = target - shown;
    // eased, but never faster than a steady trudge
    const step = Math.sign(d) * Math.min(Math.abs(d) * 0.08, 0.0045);
    shown = Math.abs(d) < 0.0004 ? target : shown + step;
    draw();
    if (shown !== target) raf = requestAnimationFrame(tick);
  }

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== 'j' && e.key !== 'k')) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const y = window.scrollY + 8;
    const ts = camps.map((c) => c.el.getBoundingClientRect().top + window.scrollY - 80);
    const behavior = reduced ? 'auto' : 'smooth';
    if (e.key === 'j') {
      const next = ts.find((t) => t > y);
      if (next !== undefined) window.scrollTo({ top: next, behavior });
    } else {
      const prev = ts.filter((t) => t < y - 20).pop();
      window.scrollTo({ top: prev ?? 0, behavior });
    }
  });
  window.addEventListener('scroll', read, { passive: true });
  window.addEventListener('resize', () => { resize(); read(); });
  new ResizeObserver(() => { resize(); }).observe(canvas);
  document.fonts?.ready.then(draw);
  resize();
  read();
  shown = target;
  draw();
}
