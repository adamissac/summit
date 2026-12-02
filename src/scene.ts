// The descent: a climber walks to the canyon rim, leans out over the lip and
// rappels down the wall. Each project is a bolted anchor that lights up as he
// passes it; the canyon floor is the overview. The world is drawn live on one
// canvas: night sky, sedimentary walls, a headlamp beam with dust in it, and
// a rope tail simulated with verlet physics so it swings as he moves.

export const FLOOR_M = 2029; // class of 2029
// where each checkpoint sits along the descent (0..1); the floor is last
export const CAMP_AT = [0.12, 0.27, 0.42, 0.57, 0.72, 0.86, 1];

const S0 = -170; // start: standing on the plateau, back to the canyon
const LIP = 100; // end of the drop-in over the lip
const DEPTH = 5200; // rappel length, world px
const HIP_RAP = 64; // hip distance from the wall while rappelling
const L = 34; // thigh / shin length

const INK = '213, 224, 228';
const BODY = '#0d1416';
const ORANGE = '#f0703a';
const ANCHOR = { x: 150, y: -6 }; // bolt on the plateau the rope runs from
const LIPPT = { x: 2, y: 0 };

type P = { x: number; y: number };
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpP = (a: P, b: P, t: number): P => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });
const add = (a: P, x: number, y: number): P => ({ x: a.x + x, y: a.y + y });

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

/** x of the canyon wall face at depth y (rock is to the right of it) */
const wallX = (y: number) => (y < 0 ? 0 : 7 * Math.sin(y * 0.013) + 5 * Math.sin(y * 0.031 + 1) + 3 * Math.sin(y * 0.077));
const sAt = (p: number) => LIP + p * DEPTH;
const HIP_TOP = 22; // hip depth when the rappel starts
const FLOOR_Y = HIP_TOP + DEPTH + 62;

type Camp = { el: HTMLElement; id: string; name: string; depth: number };

export function startScene(reduced: boolean) {
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const hudName = document.getElementById('sceneCamp')!;
  const hudDepth = document.getElementById('alti')!;
  const base = document.getElementById('base')!;
  const ctx = canvas.getContext('2d')!;
  const camps: Camp[] = Array.from(document.querySelectorAll<HTMLElement>('main [data-camp]')).map((el) => ({
    el, id: el.id, name: el.dataset.camp || '', depth: Number((el.dataset.elevM || '0').replace(/,/g, '')),
  }));
  camps.forEach((c) => c.el.querySelectorAll('[data-elev]').forEach((s) => (s.textContent = `−${c.depth.toLocaleString('en-US')} m`)));
  const n = camps.length;

  const r0 = rng(5);
  const stars = Array.from({ length: 110 }, () => ({ x: r0(), y: r0(), r: 0.4 + r0() * 1.1, a: 0.25 + r0() * 0.6 }));
  const dust = Array.from({ length: 70 }, () => ({ x: r0(), y: r0(), z: 0.4 + r0() * 0.8, v: 0.15 + r0() * 0.35 }));
  // rope tail: verlet chain hanging from the brake hand
  const SEG = 9, NSEG = 24;
  let tail: Array<{ x: number; y: number; px: number; py: number }> = [];

  let W = 0, H = 0, dpr = 1, k = 1, narrow = false;
  let target = S0, shown = S0, time = 0, last = 0, raf = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    narrow = W < 900;
    k = Math.max(0.1, narrow ? Math.min(H / 820, W / 440) : Math.min(H / 500, W / 820));
  }

  /* ---------- climber pose ---------- */
  function pose(s: number) {
    const stride = (s / 40) * Math.PI;
    // standing on the plateau, facing the anchor, backing toward the lip
    const hxStand = s < 0 ? 40 + -s * 0.55 : 40;
    const stand = {
      hip: { x: hxStand, y: -62 },
      f1: { x: hxStand - 8 + Math.sin(stride) * 9, y: -Math.max(0, Math.cos(stride)) * 5 },
      f2: { x: hxStand + 9 - Math.sin(stride) * 9, y: -Math.max(0, -Math.cos(stride)) * 5 },
    };
    // rappelling: feet on the wall, body out in the air
    const depth = s < LIP ? 0 : s - LIP;
    const hy = HIP_TOP + depth;
    const sway = reduced ? 0 : Math.sin(time * 0.0009) * 2.2;
    const hipR = { x: wallX(hy) - HIP_RAP + sway, y: hy };
    const fy1 = hy + 8 + Math.sin(stride) * 12, fy2 = hy + 8 - Math.sin(stride) * 12;
    const rap = {
      hip: hipR,
      f1: { x: wallX(fy1) - Math.max(0, Math.cos(stride)) * 9, y: fy1 },
      f2: { x: wallX(fy2) - Math.max(0, -Math.cos(stride)) * 9, y: fy2 },
    };
    // drop-in: blend stand -> rappel, with a small lift as he leans out
    const b = s <= 0 ? 0 : smooth(s / LIP);
    let hip = lerpP(stand.hip, rap.hip, b);
    hip.y -= Math.sin(Math.PI * b) * 16;
    let f1 = lerpP(stand.f1, rap.f1, b), f2 = lerpP(stand.f2, rap.f2, b);
    // touch-down on the floor at the very end
    const land = smooth((s - (sAt(1) - 150)) / 150);
    if (land > 0) {
      const hipF = { x: wallX(FLOOR_Y) - 74, y: FLOOR_Y - 62 };
      hip = lerpP(hip, hipF, land);
      f1 = lerpP(f1, { x: hipF.x - 10, y: FLOOR_Y }, land);
      f2 = lerpP(f2, { x: hipF.x + 12, y: FLOOR_Y }, land);
    }
    const lean = b * (1 - land); // 0 upright, 1 leaning back off the wall
    const sh = add(hip, lerp(-2, -15, lean), -45);
    const head = add(sh, lerp(1, -3, lean), -16);
    const dev = add(hip, 7, -3);
    const brake = add(hip, -4, 26);
    return { hip, f1, f2, sh, head, dev, brake, lean, b, land };
  }
  type Pose = ReturnType<typeof pose>;

  function knee(h: P, f: P, prefer: P): P {
    const d = Math.min(Math.hypot(f.x - h.x, f.y - h.y), 2 * L - 0.5);
    const off = Math.sqrt(Math.max(0, L * L - (d / 2) ** 2));
    let px = -(f.y - h.y), py = f.x - h.x;
    const pl = Math.hypot(px, py) || 1; px /= pl; py /= pl;
    if (px * prefer.x + py * prefer.y < 0) { px = -px; py = -py; }
    return { x: (h.x + f.x) / 2 + px * off, y: (h.y + f.y) / 2 + py * off };
  }

  /* ---------- drawing ---------- */
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(48, now - (last || now)) || 16.7;
    last = now;
    time += reduced ? 0 : dt;
    const d = target - shown;
    // eased toward the scroll, never faster than a steady descent
    const step = Math.sign(d) * Math.min(Math.abs(d) * 0.085, 15 * (dt / 16.7));
    shown = Math.abs(d) < 0.3 ? target : shown + step;
    draw(dt);
  }

  function draw(dt: number) {
    if (!W || !H || !Number.isFinite(shown)) { if (!Number.isFinite(shown)) shown = target; return; } // hidden or zero-size viewport
    const s = shown;
    const P = pose(s);
    // at the rim the camera frames the plateau; it pans to the wall as he drops in
    const camX = -(W * lerp(narrow ? 0.3 : 0.6, narrow ? 0.86 : 0.8, smooth(P.b * 1.25))) / k;
    const camY = Math.min(P.hip.y - (H * (narrow ? 0.58 : 0.5)) / k, FLOOR_Y + 40 - H / k);
    const sx = (x: number) => (x - camX) * k, sy = (y: number) => (y - camY) * k;
    const top = camY, bot = camY + H / k, xR = camX + W / k;
    const skyAmt = clamp(1 - camY / 1600 - 0.15);
    const px1 = 1 / k; // one screen pixel in world units

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // air: night sky at the rim, darkening with depth
    const g = ctx.createLinearGradient(0, sy(-700), 0, sy(1800));
    g.addColorStop(0, '#13283a'); g.addColorStop(0.35, '#0d1922'); g.addColorStop(1, '#070b0d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (skyAmt > 0) {
      ctx.fillStyle = `rgb(${INK})`;
      const rimY = sy(0);
      for (const st of stars) {
        const y = st.y * H * 1.2 - camY * k * 0.12 - H * 0.55;
        if (y < 0 || y > rimY - 6) continue;
        ctx.globalAlpha = st.a * skyAmt;
        ctx.beginPath(); ctx.arc(st.x * W, y, st.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    ctx.setTransform(dpr * k, 0, 0, dpr * k, -camX * dpr * k, -camY * dpr * k);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // far wall: faint sediment lines that slide slower than the near rock
    const par = 0.55;
    ctx.strokeStyle = `rgba(${INK}, .055)`;
    ctx.lineWidth = px1;
    ctx.beginPath();
    const j0 = Math.floor((top * par) / 30), j1 = Math.ceil((bot * par) / 30) + 1;
    for (let j = Math.max(1, j0); j <= j1; j++) {
      const yy = top + (j * 30 - top * par); // slides at `par` of the camera speed
      for (let x = camX; x <= 0; x += 24) {
        const y = yy + 5 * Math.sin(x * 0.011 + j * 1.7) + 3 * Math.sin(x * 0.03 + j);
        x === camX ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
    }
    ctx.stroke();

    // left wall: a dark mass at the screen edge, frames the canyon
    const leftX = (y: number) => camX + (narrow ? -40 : 26) + 34 * Math.sin(y * 0.0031) + 18 * Math.sin(y * 0.011 + 2);
    const ly0 = Math.max(top, 0);
    ctx.fillStyle = '#081013';
    ctx.beginPath();
    ctx.moveTo(camX - 10, ly0);
    for (let y = ly0; y <= bot + 20; y += 16) ctx.lineTo(leftX(y), y);
    ctx.lineTo(camX - 10, bot + 20);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `rgba(${INK}, .16)`;
    ctx.lineWidth = px1;
    ctx.beginPath();
    for (let y = ly0; y <= bot + 20; y += 16) y === ly0 ? ctx.moveTo(leftX(y), y) : ctx.lineTo(leftX(y), y);
    ctx.stroke();

    // right wall: the rock he's on
    const y0 = Math.max(0, top - 20), y1 = Math.min(bot + 20, FLOOR_Y + 200);
    if (y1 > y0) {
      ctx.fillStyle = '#0f191c';
      ctx.beginPath();
      ctx.moveTo(wallX(y0), y0);
      for (let y = y0; y <= y1; y += 8) ctx.lineTo(wallX(y), y);
      ctx.lineTo(xR + 10, y1); ctx.lineTo(xR + 10, y0); ctx.closePath();
      ctx.fill();
      // sediment layers in the rock, with the odd crack
      ctx.save();
      ctx.clip();
      ctx.lineWidth = px1;
      ctx.beginPath();
      for (let j = Math.floor(y0 / 18); j * 18 < y1; j++) {
        const wy = j * 18, xs = wallX(wy) - 4;
        for (let x = xs; x <= xR + 10; x += 20) {
          const y = wy + 3 * Math.sin(x * 0.03 + j * 0.9) + x * 0.04;
          x === xs ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = 'rgba(156, 187, 199, .09)';
      ctx.stroke();
      ctx.beginPath();
      for (let j = Math.floor(y0 / 18); j * 18 < y1; j++) {
        if (hash(j) > 0.32) continue;
        const wy = j * 18, x = wallX(wy) + 6 + hash(j + 9) * 60;
        ctx.moveTo(x, wy); ctx.lineTo(x + 3, wy + 10 + hash(j + 3) * 14);
      }
      ctx.strokeStyle = `rgba(${INK}, .12)`;
      ctx.stroke();
      ctx.restore();
      // wall face edge: two loose pencil passes
      for (let pass = 0; pass < 2; pass++) {
        ctx.beginPath();
        for (let y = y0; y <= y1; y += 8) {
          const x = wallX(y) + (pass ? 1.4 * Math.sin(y * 0.2) : 0);
          y === y0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(${INK}, ${pass ? 0.22 : 0.6})`;
        ctx.lineWidth = (pass ? 0.9 : 1.8) * px1;
        ctx.stroke();
      }
    }
    // plateau top + the far rim on the left
    if (top < 20) {
      ctx.fillStyle = '#0f191c';
      ctx.fillRect(0, Math.min(0, y0), xR + 10, Math.max(0, -top) + 2);
      ctx.strokeStyle = `rgba(${INK}, .6)`;
      ctx.lineWidth = 1.8 * px1;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(xR + 10, 0); ctx.stroke();
      ctx.fillStyle = '#081013';
      ctx.fillRect(camX - 10, 0, leftX(0) - camX + 10, 40);
      ctx.beginPath(); ctx.moveTo(camX - 10, 0); ctx.lineTo(leftX(0), 0); ctx.stroke();
    }
    // canyon floor
    if (bot > FLOOR_Y - 10) {
      ctx.fillStyle = '#0c1417';
      ctx.fillRect(camX - 10, FLOOR_Y, W / k + 20, 400);
      ctx.strokeStyle = `rgba(${INK}, .55)`;
      ctx.lineWidth = 1.8 * px1;
      ctx.beginPath(); ctx.moveTo(camX - 10, FLOOR_Y); ctx.lineTo(xR + 10, FLOOR_Y); ctx.stroke();
      ctx.fillStyle = '#121d21';
      for (let i = 0; i < 9; i++) {
        const bx = -120 - i * 90 - hash(i) * 40, r = 6 + hash(i + 4) * 14;
        ctx.beginPath(); ctx.ellipse(bx, FLOOR_Y, r * 1.5, r, 0, Math.PI, 0); ctx.fill();
      }
    }

    // anchor bolt on the plateau
    ctx.strokeStyle = `rgba(${INK}, .8)`;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(ANCHOR.x, ANCHOR.y, 3.5, 0, Math.PI * 2); ctx.stroke();

    // checkpoints: a bolt and quickdraw on the wall; it glows once passed
    const lamp = clamp((P.hip.y - 40) / 90) * (1 - P.land * 0.3);
    const reachedAt = (i: number) => s >= sAt(CAMP_AT[i]) - 2;
    const boltY = (i: number) => HIP_TOP + sAt(CAMP_AT[i]) - LIP - 40;
    let cur = -1;
    CAMP_AT.forEach((_, i) => {
      if (reachedAt(i)) cur = i;
      if (i === n - 1) return; // the floor itself is the last checkpoint
      const by = boltY(i);
      if (by < top - 60 || by > bot + 60) return;
      const bx = wallX(by) - 1;
      const on = reachedAt(i);
      if (on) {
        const pulse = reduced ? 1 : 0.85 + 0.15 * Math.sin(time * 0.003 + i);
        const gl = ctx.createRadialGradient(bx, by, 0, bx, by, 46);
        gl.addColorStop(0, `rgba(240, 112, 58, ${0.5 * pulse})`); gl.addColorStop(1, 'rgba(240, 112, 58, 0)');
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(bx, by, 46, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.strokeStyle = on ? ORANGE : `rgba(${INK}, .55)`;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(bx, by, 3.6, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx - 2, by + 3); ctx.lineTo(bx - 5, by + 15); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(bx - 5.5, by + 19, 2.6, 4.4, 0.2, 0, Math.PI * 2); ctx.stroke();
    });

    // headlamp: a cone toward the wall
    const lampPt = add(P.head, 5, -2);
    const ang = 0.22;
    if (lamp > 0.01) {
      ctx.globalCompositeOperation = 'lighter';
      const beam = ctx.createRadialGradient(lampPt.x, lampPt.y, 4, lampPt.x, lampPt.y, 230);
      beam.addColorStop(0, `rgba(255, 220, 180, ${0.2 * lamp})`); beam.addColorStop(1, 'rgba(255, 220, 180, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(lampPt.x, lampPt.y);
      ctx.lineTo(lampPt.x + Math.cos(ang - 0.34) * 240, lampPt.y + Math.sin(ang - 0.34) * 240);
      ctx.lineTo(lampPt.x + Math.cos(ang + 0.34) * 240, lampPt.y + Math.sin(ang + 0.34) * 240);
      ctx.closePath(); ctx.fill();
      const wy = lampPt.y + (wallX(lampPt.y) - lampPt.x) * Math.tan(ang);
      const spot = ctx.createRadialGradient(wallX(wy), wy, 0, wallX(wy), wy, 80);
      spot.addColorStop(0, `rgba(255, 214, 170, ${0.14 * lamp})`); spot.addColorStop(1, 'rgba(255, 214, 170, 0)');
      ctx.fillStyle = spot; ctx.beginPath(); ctx.arc(wallX(wy), wy, 80, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }

    drawRope(P, dt);
    drawClimber(P, lamp);

    // dust motes drifting in the air, bright only inside the beam
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const lx = sx(lampPt.x), ly = sy(lampPt.y);
    for (const m of dust) {
      if (!reduced) {
        m.y -= m.v * 0.00004 * dt * (1 + m.z);
        m.x += Math.sin(time * 0.0004 + m.z * 9) * 0.00002 * dt;
        if (m.y < -0.02) m.y = 1.02;
      }
      const x = m.x * W, y = m.y * H;
      const dxl = x - lx, dyl = y - ly;
      const dist = Math.hypot(dxl, dyl);
      const inBeam = dxl > 0 && Math.abs(Math.atan2(dyl, dxl) - ang) < 0.36 && dist < 240 * k;
      const a = (inBeam ? 0.6 * lamp * (1 - dist / (240 * k)) : 0) + 0.05 * (1 - skyAmt * 0.6);
      if (a < 0.02) continue;
      ctx.fillStyle = `rgba(255, 236, 214, ${a.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, m.z * 1.1, 0, Math.PI * 2); ctx.fill();
    }

    // checkpoint labels, set into the rock (screen space, so text stays crisp)
    CAMP_AT.forEach((_, i) => {
      if (i === n - 1) return;
      const by = boltY(i);
      const X = sx(wallX(by)) + 16, Y = sy(by);
      if (Y < -30 || Y > H + 30) return;
      const on = reachedAt(i);
      ctx.font = '500 11px "IBM Plex Mono", monospace';
      ctx.fillStyle = on ? ORANGE : `rgba(${INK}, .45)`;
      ctx.fillText(String(i + 1).padStart(2, '0'), X, Y - 4);
      if (narrow) return;
      ctx.font = '600 14px "Inter Variable", sans-serif';
      ctx.fillStyle = `rgba(${INK}, ${on ? 0.95 : 0.5})`;
      ctx.fillText(camps[i]?.name ?? '', X + 24, Y - 4);
      ctx.font = '400 11px "IBM Plex Mono", monospace';
      ctx.fillStyle = `rgba(${INK}, .4)`;
      ctx.fillText(`−${(camps[i]?.depth ?? 0).toLocaleString('en-US')} m`, X + 24, Y + 12);
    });

    // HUD
    const p = (s - LIP) / DEPTH;
    let depth = 0;
    if (p > 0) {
      if (p <= CAMP_AT[0]) depth = camps[0].depth * (p / CAMP_AT[0]);
      else {
        let i = 0;
        while (i < n - 1 && p > CAMP_AT[i + 1]) i++;
        depth = i >= n - 1 ? camps[n - 1].depth : camps[i].depth + (camps[i + 1].depth - camps[i].depth) * ((p - CAMP_AT[i]) / (CAMP_AT[i + 1] - CAMP_AT[i]));
      }
    }
    const shownDepth = p >= 0.999 ? FLOOR_M : Math.round(depth);
    const txt = shownDepth === 0 ? '0' : `−${shownDepth.toLocaleString('en-US')}`;
    if (hudDepth.textContent !== txt) hudDepth.textContent = txt;
    const nm = cur < 0 ? (s < LIP ? 'The rim' : 'Descending') : camps[cur].id === 'top' ? 'Canyon floor' : `Checkpoint ${String(cur + 1).padStart(2, '0')} · ${camps[cur].name}`;
    if (hudName.textContent !== nm) hudName.textContent = nm;
  }

  function drawRope(P: Pose, dt: number) {
    // upper rope: anchor -> over the lip -> belay device
    ctx.strokeStyle = `rgba(${INK}, .85)`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(ANCHOR.x, ANCHOR.y);
    if (P.dev.x < LIPPT.x - 2) ctx.lineTo(LIPPT.x, LIPPT.y);
    ctx.lineTo(P.dev.x, P.dev.y);
    ctx.stroke();

    // tail: verlet chain from the brake hand
    const root = P.brake;
    if (!tail.length) tail = Array.from({ length: NSEG }, (_, i) => {
      const air = root.x < wallX(Math.max(0, root.y)) - 4;
      const x = air ? root.x : root.x + Math.max(0, i * SEG - 26) * 0.95, y = air ? root.y + i * SEG : Math.min(root.y + i * SEG, -1);
      return { x, y, px: x, py: y };
    });
    const steps = Math.max(1, Math.round(dt / 16.7));
    for (let st = 0; st < steps; st++) {
      const wind = reduced ? 0 : Math.sin(time * 0.0012) * 0.02;
      for (let i = 1; i < NSEG; i++) {
        const t = tail[i];
        const vx = (t.x - t.px) * 0.97, vy = (t.y - t.py) * 0.97;
        t.px = t.x; t.py = t.y;
        t.x += vx + wind; t.y += vy + 0.32;
      }
      tail[0].x = root.x; tail[0].y = root.y; tail[0].px = root.x; tail[0].py = root.y;
      for (let it = 0; it < 6; it++) {
        for (let i = 1; i < NSEG; i++) {
          const a = tail[i - 1], b = tail[i];
          const dx = b.x - a.x, dy = b.y - a.y, dl = Math.hypot(dx, dy) || 1;
          const diff = (dl - SEG) / dl;
          if (i === 1) { b.x -= dx * diff; b.y -= dy * diff; }
          else { a.x += dx * diff * 0.5; a.y += dy * diff * 0.5; b.x -= dx * diff * 0.5; b.y -= dy * diff * 0.5; }
        }
        for (let i = 1; i < NSEG; i++) {
          const t = tail[i];
          // rock is solid: near the top, rest on the plateau; lower down, lie against the face
          if (t.y > -1 && t.x > wallX(Math.max(0, t.y)) - 1) {
            if (t.y < 40 && t.x > 3) t.y = -1;
            else t.x = wallX(t.y) - 1;
          }
          if (t.y > FLOOR_Y - 1) t.y = FLOOR_Y - 1;
        }
      }
    }
    // if he moved a long way at once, re-hang the rope instead of whipping it
    if (Math.hypot(tail[1].x - root.x, tail[1].y - root.y) > SEG * 8) {
      // hang straight down into the air if there is air below; otherwise lay it along the plateau
      const air = root.x < wallX(Math.max(0, root.y)) - 4;
      tail = tail.map((_, i) => {
        const x = air ? root.x : root.x + i * SEG * 0.95, y = air ? root.y + i * SEG : Math.min(root.y + i * SEG, -1);
        return { x, y, px: x, py: y };
      });
    }
    ctx.beginPath();
    ctx.moveTo(tail[0].x, tail[0].y);
    for (let i = 1; i < NSEG - 1; i++) {
      const mx = (tail[i].x + tail[i + 1].x) / 2, my = (tail[i].y + tail[i + 1].y) / 2;
      ctx.quadraticCurveTo(tail[i].x, tail[i].y, mx, my);
    }
    ctx.strokeStyle = `rgba(${INK}, .7)`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  function drawClimber(P: Pose, lamp: number) {
    const prefer = { x: lerp(1, 0.15, P.lean), y: lerp(0, -1, P.lean) };
    const k1 = knee(P.hip, P.f1, prefer), k2 = knee(P.hip, P.f2, prefer);
    const ropeUp = P.dev.x < LIPPT.x - 2 ? LIPPT : ANCHOR;
    const ux = ropeUp.x - P.dev.x, uy = ropeUp.y - P.dev.y, ul = Math.hypot(ux, uy) || 1;
    const handU = { x: P.dev.x + (ux / ul) * 44, y: P.dev.y + (uy / ul) * 44 };
    const elbowU = { x: (P.sh.x + handU.x) / 2 + 5, y: (P.sh.y + handU.y) / 2 + 6 };
    const elbowB = add(P.sh, -10, 24);

    // outlined silhouette: a light rim stroke under a dark body stroke
    const path = (pts: P[]) => { ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); };
    const limb = (pts: P[], w: number, al = 1) => {
      ctx.globalAlpha = al;
      ctx.strokeStyle = `rgba(${INK}, .9)`; ctx.lineWidth = w + 2.6; path(pts); ctx.stroke();
      ctx.strokeStyle = BODY; ctx.lineWidth = w; path(pts); ctx.stroke();
      ctx.globalAlpha = 1;
    };
    const boot = (f: P, kn: P) => {
      // sole flat against whatever the foot is on: wall while rappelling, ground otherwise
      const a = lerp(Math.atan2(f.y - kn.y, f.x - kn.x) * 0, -Math.PI / 2, P.lean);
      ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(a);
      ctx.fillStyle = BODY; ctx.strokeStyle = `rgba(${INK}, .9)`; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.roundRect(-3, -6, 12, 7, 2.5); ctx.fill(); ctx.stroke();
      ctx.restore();
    };

    // far side first
    limb([P.hip, k2, P.f2], 8, 0.75); boot(P.f2, k2);
    limb([P.sh, elbowB, P.brake], 6, 0.75);

    // backpack on his back (he faces the wall, so his back is to the left)
    const tx = P.sh.x - P.hip.x, ty = P.sh.y - P.hip.y, tl = Math.hypot(tx, ty);
    const ax = tx / tl, ay = ty / tl, nx = ay, ny = -ax; // n points to his back
    const packC = { x: P.hip.x + tx * 0.62 + nx * 11, y: P.hip.y + ty * 0.62 + ny * 11 };
    ctx.save(); ctx.translate(packC.x, packC.y); ctx.rotate(Math.atan2(ty, tx) + Math.PI / 2);
    ctx.fillStyle = ORANGE; ctx.strokeStyle = BODY; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-8, -13, 16, 26, 5); ctx.fill(); ctx.stroke();
    ctx.restore();

    // torso
    ctx.fillStyle = BODY; ctx.strokeStyle = `rgba(${INK}, .9)`; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(P.hip.x + nx * 7, P.hip.y + ny * 7);
    ctx.lineTo(P.sh.x + nx * 9, P.sh.y + ny * 9);
    ctx.quadraticCurveTo(P.sh.x + ax * 6, P.sh.y + ay * 6, P.sh.x - nx * 8, P.sh.y - ny * 8);
    ctx.lineTo(P.hip.x - nx * 7, P.hip.y - ny * 7);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // harness + belay device
    ctx.strokeStyle = ORANGE; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(P.hip.x + nx * 7, P.hip.y + ny * 7 - 4); ctx.lineTo(P.hip.x - nx * 7, P.hip.y - ny * 7 - 4); ctx.stroke();
    ctx.fillStyle = `rgba(${INK}, .95)`;
    ctx.beginPath(); ctx.arc(P.dev.x, P.dev.y, 2.6, 0, Math.PI * 2); ctx.fill();

    // near side
    limb([P.hip, k1, P.f1], 9); boot(P.f1, k1);

    // head, helmet, lamp
    ctx.fillStyle = BODY; ctx.strokeStyle = `rgba(${INK}, .9)`; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(P.head.x, P.head.y, 7.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = ORANGE;
    ctx.beginPath(); ctx.ellipse(P.head.x, P.head.y - 2.5, 9.5, 7.5, 0.15, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = BODY;
    ctx.fillRect(P.head.x + 6, P.head.y - 5, 4, 4);
    if (lamp > 0.01) {
      ctx.globalCompositeOperation = 'lighter';
      const lg = ctx.createRadialGradient(P.head.x + 9, P.head.y - 3, 0, P.head.x + 9, P.head.y - 3, 10);
      lg.addColorStop(0, `rgba(255, 230, 200, ${0.9 * lamp})`); lg.addColorStop(1, 'rgba(255, 230, 200, 0)');
      ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(P.head.x + 9, P.head.y - 3, 10, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }

    // guide arm reaching up the rope
    limb([P.sh, elbowU, handU], 6.5);
    ctx.fillStyle = BODY; ctx.strokeStyle = `rgba(${INK}, .9)`; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(handU.x, handU.y, 3.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  /* ---------- scroll -> position ---------- */
  function read() {
    const vh = window.innerHeight;
    const y = window.scrollY + vh * 0.5;
    const ys = [vh * 0.5, base.offsetTop + base.offsetHeight - vh * 0.25];
    const ss = [S0, LIP + 40];
    camps.forEach((c, i) => { ys.push(c.el.getBoundingClientRect().top + window.scrollY); ss.push(sAt(CAMP_AT[i])); });
    let t = ss[ss.length - 1];
    if (y <= ys[0]) t = ss[0];
    else for (let i = 0; i < ys.length - 1; i++) {
      if (y < ys[i + 1]) { t = ss[i] + (ss[i + 1] - ss[i]) * ((y - ys[i]) / Math.max(1, ys[i + 1] - ys[i])); break; }
    }
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) t = ss[ss.length - 1];
    if (Number.isFinite(t)) target = t;
    if (reduced) shown = target;
    // hero copy steps aside as he goes over the edge
    const hp = clamp(window.scrollY / Math.max(1, base.offsetHeight - vh));
    base.style.setProperty('--hero-out', smooth((hp - 0.55) / 0.4).toFixed(3));
    document.body.classList.toggle('is-below', window.scrollY > base.offsetHeight - vh * 0.5);
    const floor = document.getElementById('summit');
    document.body.classList.toggle('is-floor', !!floor && floor.getBoundingClientRect().top < vh * 0.55);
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
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
    else if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
  });
  resize();
  read();
  shown = target;
  raf = requestAnimationFrame(frame);
}
