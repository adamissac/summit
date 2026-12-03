// The descent. A climber stands at the canyon rim, drops in, and rappels from
// checkpoint to checkpoint (one per project) down to the floor.
//
// Movement is click-through, not scrubbed: scrolling only chooses which
// checkpoint is active. When it changes, he makes one slow, timed move in
// one smooth glide and then stays put, clipping in and doing small things
// (looking out, waving, fixing his lamp, kicking off the wall) until the next.

export const FLOOR_M = 2029; // class of 2029
// where each checkpoint sits along the descent (0..1), evenly spaced; the floor is last
export let CAMP_AT: number[] = [];
export function spaceCheckpoints(n: number) {
  CAMP_AT = Array.from({ length: n }, (_, i) => (i === n - 1 ? 1 : 0.07 + (i / (n - 1)) * 0.9));
  return CAMP_AT;
}

const S0 = -150; // standing on the plateau, back to the canyon
const LIP = 100; // end of the drop-in
const DEPTH = 5200; // rappel length, world px
const HIP_RAP = 62; // hip distance from the wall while hanging
const LEG = 34; // thigh / shin length
const HIP_TOP = 22;
const FLOOR_Y = HIP_TOP + DEPTH + 62;

const INK = '213, 224, 228';
const ORANGE = '#f0703a';
const GOLD = '#b3a369'; // Tech Gold
const ANCHOR = { x: 150, y: -6 };
const LIPPT = { x: -6, y: 2 };

type P = { x: number; y: number };
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const easeIO = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpP = (a: P, b: P, t: number): P => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });
const add = (a: P, x: number, y: number): P => ({ x: a.x + x, y: a.y + y });
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const vnoise = (y: number, f: number) => { const i = Math.floor(y * f), t = y * f - i; return lerp(hash(i), hash(i + 1), smooth(t)); };

/** canyon wall face x at depth y: overhanging lip, blocky ledges, small wobble */
function wallX(y: number) {
  if (y < 0) return 0;
  const lip = y < 70 ? -10 * (1 - y / 70) : 0;
  const blocks = (vnoise(y, 1 / 110) - 0.5) * 30;
  return lip + blocks + 5 * Math.sin(y * 0.031 + 1) + 2.5 * Math.sin(y * 0.09);
}
const sAt = (p: number) => LIP + p * DEPTH;

type Camp = { el: HTMLElement; id: string; name: string; depth: number };
type Action = { kind: string; t0: number; dur: number; arg?: number };
type Move = { from: number; to: number; s0: number; s1: number; t0: number; dur: number; kind: 'dropin' | 'climbout' | 'rap' | 'jumar' | 'slide' };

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
  spaceCheckpoints(n);

  // stations: 0 = the rim, 1 = just over the lip, 2.. = checkpoints, last = floor
  const stationS = [S0, LIP + 70, ...CAMP_AT.map(sAt)];
  const NST = stationS.length;
  const boltY = (i: number) => HIP_TOP + sAt(CAMP_AT[i]) - LIP - 46;
  const litAt: number[] = Array(n).fill(0);

  // fixed decorations
  let seed = 5;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const stars = Array.from({ length: 120 }, () => ({ x: rnd(), y: rnd(), r: 0.4 + rnd() * 1.2, a: 0.25 + rnd() * 0.65, tw: rnd() * 6 }));
  const dust = Array.from({ length: 80 }, () => ({ x: rnd(), y: rnd(), z: 0.4 + rnd() * 0.8, v: 0.15 + rnd() * 0.35 }));
  const drips = Array.from({ length: 7 }, (_, i) => ({ y0: 300 + i * 760 + rnd() * 300, ph: rnd(), v: 0.18 + rnd() * 0.08 }));
  const SEG = 9, NSEG = 24;
  let tail: Array<{ x: number; y: number; px: number; py: number }> = [];

  let W = 0, H = 0, dpr = 1, k = 1, narrow = false;
  let station = 0, targetStation = 0;
  let s = S0;
  let move: Move | null = null;
  let action: Action | null = null;
  let nextActionAt = 1800;
  let stride = 0, gait = 0, lastS = S0;
  let slideAmt = 0; // 0..1 how far he has let go of the wall during a fast drop // walking phase and how much he is walking (eased)
  let camX = 0, camY = 0, camInit = false;
  let time = 0, last = 0, raf = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    narrow = W < 900;
    k = Math.max(0.1, narrow ? Math.min(H / 980, W / 520) : Math.min(H / 720, W / 1180));
  }

  /* ---------------- movement ---------------- */
  function startMove(to: number) {
    const from = station;
    let kind: Move['kind'];
    if (from === 0) { kind = 'dropin'; to = 1; }
    else if (to === 0) { kind = from === 1 ? 'climbout' : 'jumar'; if (from !== 1) to = 1; }
    else kind = to > from ? (to - from >= 2 ? 'slide' : 'rap') : 'jumar';
    const dist = Math.abs(stationS[to] - s);
    const dur = kind === 'dropin' ? 4200 : kind === 'climbout' ? 3600 : kind === 'slide' ? Math.min(1500 + dist * 0.12, 3200) : Math.min(2800 + dist * 0.6, 7500);
    move = { from, to, s0: s, s1: stationS[to], t0: time, dur, kind };
    // let whatever he was doing ease out over ~0.5 s rather than snapping
    if (action) { const left = Math.min(500, action.dur * 0.2); action.t0 = time - (action.dur - left); }
  }

  function stepMove() {
    if (!move) return;
    const u = clamp((time - move.t0) / move.dur);
    const { s0, s1 } = move;
    if (move.kind === 'dropin' || move.kind === 'climbout') {
      const uu = move.kind === 'dropin' ? u : 1 - u;
      // walk back to the lip, then lean out and step over
      s = uu < 0.42 ? lerp(S0, 0, easeIO(uu / 0.42)) : lerp(0, stationS[1], easeIO((uu - 0.42) / 0.58));
    } else {
      if (move.kind === 'slide') {
        // big jump: let go of the wall, drop down the rope, brake hard, plant the feet
        const e = u < 0.75 ? 0.82 * Math.pow(u / 0.75, 2) : 0.82 + 0.18 * (1 - Math.pow(1 - (u - 0.75) / 0.25, 3));
        s = lerp(s0, s1, e);
        slideAmt = Math.sin(Math.PI * Math.min(1, u * 1.15));
      } else {
        // one continuous glide: slow start, steady middle, gentle stop
        s = lerp(s0, s1, easeIO(u));
      }
    }
    if (u >= 1) {
      station = move.to;
      s = stationS[station];
      slideAmt = 0;
      move = null;
      arrive();
    }
  }

  function arrive() {
    const ci = station - 2;
    if (ci >= 0 && ci < n - 1) {
      action = { kind: 'clip', t0: time, dur: 1900, arg: ci };
    } else if (ci === n - 1) {
      action = { kind: 'celebrate', t0: time, dur: 2400 };
    }
    nextActionAt = time + 4200 + Math.random() * 2000;
  }

  function pickAction() {
    const pool = station === 0 ? ['look', 'rope', 'helmet']
      : station === NST - 1 ? ['lookup', 'wave', 'look']
        : ['look', 'wave', 'lamp', 'kick', 'lookup'];
    const kind = pool[Math.floor(Math.random() * pool.length)];
    const dur = { look: 3600, rope: 2200, helmet: 1700, lookup: 3000, wave: 2600, lamp: 1900, kick: 2400 }[kind] ?? 2000;
    action = { kind, t0: time, dur };
    nextActionAt = time + dur + 3200 + Math.random() * 3800;
  }

  /* ---------------- pose ---------------- */
  type Pose = {
    hip: P; sh: P; head: P; f1: P; f2: P; dev: P; handN: P; handF: P;
    headAng: number; beam: number; lean: number; b: number; land: number; lamp: number; flip: number;
  };

  function computePose(): Pose {
    const breathe = reduced ? 0 : Math.sin(time * 0.0021) * 1.3;
    // standing at the rim, facing the anchor
    const hxStand = s < 0 ? 40 + -s * 0.6 : 40;
    const walking = s < 0 && gait > 0.02;
    const st = stride;
    const stand = {
      hip: { x: hxStand, y: -62 + breathe * 0.3 },
      f1: { x: hxStand - 9 + Math.sin(st) * 9 * gait, y: -Math.max(0, Math.cos(st)) * 5 * (walking ? gait : 0) },
      f2: { x: hxStand + 9 - Math.sin(st) * 9 * gait, y: -Math.max(0, -Math.cos(st)) * 5 * (walking ? gait : 0) },
    };
    // hanging on the wall
    const hy = HIP_TOP + Math.max(0, s - LIP);
    let pushOut = slideAmt * 26;
    if (action?.kind === 'kick') pushOut += Math.pow(Math.sin(Math.PI * clamp((time - action.t0) / action.dur)), 1.3) * 52;
    const hipR = { x: wallX(hy) - HIP_RAP - pushOut + breathe * 0.4, y: hy + breathe };
    // feet: planted on the wall; they leave it as he pushes out
    const off = Math.min(26, pushOut * 0.55);
    // feet walk down the wall: amplitude follows how fast he is moving
    const fy1 = hy + 10 + Math.sin(stride) * 11 * gait, fy2 = hy + 10 - Math.sin(stride) * 11 * gait;
    const lift1 = Math.max(0, Math.cos(stride)) * 7 * gait, lift2 = Math.max(0, -Math.cos(stride)) * 7 * gait;
    const rap = {
      hip: hipR,
      // while sliding, legs swing off the wall and hang below him
      f1: { x: lerp(wallX(fy1) - off - lift1, hipR.x + 14, slideAmt), y: lerp(fy1, hy + 58, slideAmt) },
      f2: { x: lerp(wallX(fy2) - off * 0.8 - lift2, hipR.x + 2, slideAmt), y: lerp(fy2, hy + 62, slideAmt) },
    };
    const b = s <= 0 ? 0 : smooth(s / LIP);
    let hip = lerpP(stand.hip, rap.hip, b);
    hip.y -= Math.sin(Math.PI * b) * 14;
    let f1 = lerpP(stand.f1, rap.f1, b), f2 = lerpP(stand.f2, rap.f2, b);
    // touch-down at the floor
    const land = smooth((s - (sAt(1) - 160)) / 160);
    if (land > 0) {
      const hipF = { x: wallX(FLOOR_Y - 60) - 84, y: FLOOR_Y - 62 + breathe * 0.3 };
      hip = lerpP(hip, hipF, land);
      f1 = lerpP(f1, { x: hipF.x - 9, y: FLOOR_Y }, land);
      f2 = lerpP(f2, { x: hipF.x + 11, y: FLOOR_Y }, land);
    }
    const lean = b * (1 - land);
    const sh = add(hip, lerp(-2, -15, lean), -45);
    let headAng = 0, flip = 0;
    let beam = 0.24;

    // arms: near hand guides the rope above the device, far hand brakes behind the hip
    const dev = add(hip, 7, -4);
    const ropeUp = dev.x < LIPPT.x - 2 && s > 0 ? LIPPT : ANCHOR;
    const ux = ropeUp.x - dev.x, uy = ropeUp.y - dev.y, ul = Math.hypot(ux, uy) || 1;
    let handN = { x: dev.x + (ux / ul) * 44, y: dev.y + (uy / ul) * 44 };
    let handF = add(hip, -6, 26);
    let lamp = clamp((hip.y - 30) / 80);
    if (move?.kind === 'dropin') lamp *= (time - move.t0) / move.dur > 0.72 && (time - move.t0) / move.dur < 0.78 ? 0.2 : 1; // click on
    if (move && move.kind !== 'dropin' && move.kind !== 'climbout') {
      // while moving, the brake hand lets rope out and the guide hand slides with it
      handN = add(handN, 0, gait * 5);
      handF = add(handF, -gait * 6, -gait * 3);
      // sliding: both hands up on the rope
      handN = lerpP(handN, add(sh, 6, -36), slideAmt);
      handF = lerpP(handF, add(sh, 2, -22), slideAmt);
    }

    if (action) {
      const t = clamp((time - action.t0) / action.dur);
      const env = smooth(t / 0.22) * smooth((1 - t) / 0.22);
      switch (action.kind) {
        case 'clip': {
          const i = action.arg ?? 0;
          const by = boltY(i), bx = wallX(by) - 2;
          handN = lerpP(handN, { x: bx - 4, y: by + 8 }, env);
          headAng = -0.18 * env;
          if (t > 0.55 && !litAt[i]) litAt[i] = time;
          break;
        }
        case 'look': {
          // turn to look out over the canyon: the beam sweeps down and across the void
          const e = smooth(t / 0.3) * smooth((1 - t) / 0.3);
          flip = e;
          beam = lerp(0.24, Math.PI - 0.35, e);
          headAng = 0.15 * e;
          break;
        }
        case 'lookup':
          headAng = -0.6 * env;
          beam = lerp(0.24, -1.05, env);
          break;
        case 'wave': {
          const w = Math.sin(t * Math.PI * 7) * 9 * env;
          handN = lerpP(handN, add(sh, -30 + w, -40), env);
          headAng = 0.1 * env;
          flip = env * 0.6;
          break;
        }
        case 'lamp':
          handN = lerpP(handN, add(sh, 14, -20), env);
          lamp *= t > 0.38 && t < 0.5 ? 0.15 : t > 0.55 && t < 0.6 ? 0.4 : 1;
          break;
        case 'rope':
          handN = lerpP(handN, { x: handN.x + 10 * Math.sin(t * Math.PI * 4), y: handN.y }, env);
          headAng = 0.35 * env;
          break;
        case 'helmet':
          handN = lerpP(handN, add(sh, 6, -26), env);
          break;
        case 'celebrate': {
          handN = lerpP(handN, add(sh, 6, -50 + Math.sin(t * Math.PI * 6) * 4), env);
          handF = lerpP(handF, add(sh, -14, -48), env * 0.9);
          headAng = -0.3 * env;
          beam = lerp(0.24, -0.6, env);
          break;
        }
      }
    }
    beam += headAng;
    const head = add(sh, lerp(1, -3, lean) + Math.sin(headAng) * 3, -16);
    return { hip, sh, head, f1, f2, dev, handN, handF, headAng, beam, lean, b, land, lamp, flip };
  }

  function knee(h: P, f: P, prefer: P): P {
    const d = Math.min(Math.hypot(f.x - h.x, f.y - h.y), 2 * LEG - 0.5);
    const off = Math.sqrt(Math.max(0, LEG * LEG - (d / 2) ** 2));
    let px = -(f.y - h.y), py = f.x - h.x;
    const pl = Math.hypot(px, py) || 1; px /= pl; py /= pl;
    if (px * prefer.x + py * prefer.y < 0) { px = -px; py = -py; }
    return { x: (h.x + f.x) / 2 + px * off, y: (h.y + f.y) / 2 + py * off };
  }
  function elbow(sh: P, hand: P, bendDown = 1): P {
    const LA = 22;
    const d = Math.min(Math.hypot(hand.x - sh.x, hand.y - sh.y), 2 * LA - 0.5);
    const off = Math.sqrt(Math.max(0, LA * LA - (d / 2) ** 2));
    let px = -(hand.y - sh.y), py = hand.x - sh.x;
    const pl = Math.hypot(px, py) || 1; px /= pl; py /= pl;
    if (py * bendDown < 0) { px = -px; py = -py; }
    return { x: (sh.x + hand.x) / 2 + px * off, y: (sh.y + hand.y) / 2 + py * off };
  }

  /* ---------------- frame ---------------- */
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(50, now - (last || now)) || 16.7;
    last = now;
    time += dt;
    if (!move && targetStation !== station) startMove(targetStation);
    stepMove();
    const ds = s - lastS; lastS = s;
    stride += (Math.abs(ds) / 30) * Math.PI;
    const want = slideAmt > 0.05 ? 0 : clamp(Math.abs(ds) / (dt * 0.12));
    gait += (want - gait) * Math.min(1, 0.08 * (dt / 16.7));
    if (!move && action && time - action.t0 > action.dur) action = null;
    if (!move && !action && time > nextActionAt && !reduced) pickAction();
    draw(dt);
  }

  function draw(dt: number) {
    if (!W || !H) return;
    const Pz = computePose();
    // camera eases after him (it lags a touch, like a follow cam)
    const tcx = -(W * lerp(narrow ? 0.3 : 0.68, narrow ? 0.88 : 0.85, smooth(Pz.b * 1.25))) / k;
    const tcy = Math.min(Pz.hip.y - (H * (narrow ? 0.58 : 0.5)) / k, FLOOR_Y + 90 - H / k);
    if (!camInit || reduced) { camX = tcx; camY = tcy; camInit = true; }
    camX += (tcx - camX) * Math.min(1, 0.06 * (dt / 16.7));
    camY += (tcy - camY) * Math.min(1, (0.07 + slideAmt * 0.3) * (dt / 16.7)); // keep up during a fast drop
    const sx = (x: number) => (x - camX) * k, sy = (y: number) => (y - camY) * k;
    const top = camY, bot = camY + H / k, xR = camX + W / k;
    const px1 = 1 / k;
    const skyAmt = clamp(1 - camY / 1500 - 0.12);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = ctx.createLinearGradient(0, sy(-700), 0, sy(1900));
    g.addColorStop(0, '#142a3c'); g.addColorStop(0.32, '#0d1a23'); g.addColorStop(1, '#060a0c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (skyAmt > 0) {
      const rimY = sy(0);
      ctx.fillStyle = `rgb(${INK})`;
      for (const st of stars) {
        const y = st.y * H * 1.2 - camY * k * 0.12 - H * 0.55;
        if (y < 0 || y > rimY - 8) continue;
        ctx.globalAlpha = st.a * skyAmt * (reduced ? 1 : 0.75 + 0.25 * Math.sin(time * 0.002 + st.tw));
        ctx.beginPath(); ctx.arc(st.x * W, y, st.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      // moon glow over the far rim
      const mg = ctx.createRadialGradient(W * 0.18, rimY - H * 0.42, 0, W * 0.18, rimY - H * 0.42, H * 0.5);
      mg.addColorStop(0, `rgba(170, 200, 215, ${0.16 * skyAmt})`); mg.addColorStop(1, 'rgba(170, 200, 215, 0)');
      ctx.fillStyle = mg; ctx.fillRect(0, 0, W, H);
    }

    // distant canyon layers (screen-space parallax): buttresses fading into the dark
    for (const layer of [{ par: 0.35, col: '#0b151a', amp: 0.16, seedOff: 3 }, { par: 0.6, col: '#09121a', amp: 0.1, seedOff: 11 }]) {
      const rimS = sy(0) * layer.par + H * (1 - layer.par) * 0.25;
      if (rimS > H) continue;
      ctx.fillStyle = layer.col;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W + 18; x += 18) {
        const edge = (vnoise(x + layer.seedOff * 100, 1 / 70) - 0.5) * H * layer.amp + Math.sin(x * 0.01 + layer.seedOff) * 14;
        ctx.lineTo(x, Math.max(-10, rimS + 40 + edge));
      }
      ctx.lineTo(W + 18, H);
      ctx.closePath();
      ctx.fill();
    }

    ctx.setTransform(dpr * k, 0, 0, dpr * k, -camX * dpr * k, -camY * dpr * k);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // left wall: dark mass framing the canyon
    const leftX = (y: number) => camX + (narrow ? -40 : 22) + 34 * Math.sin(y * 0.0031) + (vnoise(y, 1 / 90) - 0.5) * 30;
    const ly0 = Math.max(top, 0);
    ctx.fillStyle = '#071013';
    ctx.beginPath();
    ctx.moveTo(camX - 10, ly0);
    for (let y = ly0; y <= bot + 20; y += 12) ctx.lineTo(leftX(y), y);
    ctx.lineTo(camX - 10, bot + 20); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(${INK}, .14)`; ctx.lineWidth = px1;
    ctx.beginPath();
    for (let y = ly0; y <= bot + 20; y += 12) y === ly0 ? ctx.moveTo(leftX(y), y) : ctx.lineTo(leftX(y), y);
    ctx.stroke();

    // right wall: sediment bands of slightly different stone
    const y0 = Math.max(0, top - 30), y1 = Math.min(bot + 30, FLOOR_Y + 120);
    const BAND = 22;
    const tones = ['#0f1a1e', '#132227', '#0d171b', '#162730', '#111d21', '#0c1518'];
    const bandEdge = (j: number, x: number) => j * BAND + 4 * Math.sin(x * 0.025 + j * 0.8) + x * 0.05 + (hash(j) - 0.5) * 6;
    if (y1 > y0) {
      for (let j = Math.floor(y0 / BAND) - 1; j * BAND < y1 + BAND; j++) {
        const ya = j * BAND, yb = (j + 1) * BAND;
        ctx.fillStyle = tones[Math.floor(hash(j + 40) * tones.length)];
        ctx.beginPath();
        ctx.moveTo(wallX(Math.max(0, ya)) - 1, Math.max(0, ya));
        for (let x = wallX(Math.max(0, ya)); x <= xR + 20; x += 30) ctx.lineTo(x, Math.max(0, bandEdge(j, x)));
        for (let x = xR + 20; x >= wallX(Math.max(0, yb)) - 1; x -= 30) ctx.lineTo(x, Math.max(0, bandEdge(j + 1, x)));
        ctx.lineTo(wallX(Math.max(0, yb)) - 1, Math.max(0, yb));
        ctx.closePath();
        ctx.fill();
      }
      // band seams: a light line on top of each layer, a dark one under it
      ctx.lineWidth = px1;
      ctx.beginPath();
      for (let j = Math.floor(y0 / BAND); j * BAND < y1; j++) {
        const xs = wallX(j * BAND);
        for (let x = xs; x <= xR + 20; x += 30) { const y = bandEdge(j, x); x === xs ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
      }
      ctx.strokeStyle = 'rgba(156, 187, 199, .1)'; ctx.stroke();
      // fissures
      ctx.beginPath();
      for (let j = Math.floor(y0 / BAND); j * BAND < y1; j++) {
        if (hash(j + 7) > 0.28) continue;
        const wy = j * BAND, x = wallX(wy) + 8 + hash(j + 9) * 80;
        ctx.moveTo(x, wy); ctx.lineTo(x + 2 + hash(j) * 4, wy + 14 + hash(j + 3) * 26); ctx.lineTo(x + 1, wy + 30 + hash(j + 5) * 20);
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, .45)'; ctx.lineWidth = 1.6 * px1; ctx.stroke();
      // face shading: a shadow just inside the edge, a lit rim on the edge itself
      ctx.beginPath();
      for (let y = y0; y <= y1; y += 6) { const x = wallX(y) + 6; y === y0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
      ctx.strokeStyle = 'rgba(0, 0, 0, .35)'; ctx.lineWidth = 10 * px1; ctx.stroke();
      ctx.beginPath();
      for (let y = y0; y <= y1; y += 6) { const x = wallX(y); y === y0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
      ctx.strokeStyle = `rgba(${INK}, .55)`; ctx.lineWidth = 1.6 * px1; ctx.stroke();
      // ledges: little shelves that catch light
      for (let j = Math.floor(y0 / 110); j * 110 < y1; j++) {
        if (hash(j + 21) > 0.45) continue;
        const ly = j * 110 + 40, lx = wallX(ly);
        ctx.fillStyle = '#1a2b32';
        ctx.beginPath(); ctx.moveTo(lx + 2, ly); ctx.lineTo(lx - 7 - hash(j) * 6, ly + 2); ctx.lineTo(lx + 2, ly + 7); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = `rgba(${INK}, .4)`; ctx.lineWidth = px1;
        ctx.beginPath(); ctx.moveTo(lx + 2, ly); ctx.lineTo(lx - 7 - hash(j) * 6, ly + 2); ctx.stroke();
      }
      // roots and grass hanging from the top of the wall
      if (top < 400) {
        ctx.strokeStyle = 'rgba(150, 175, 160, .35)'; ctx.lineWidth = px1;
        for (let i = 0; i < 14; i++) {
          const ry = 6 + hash(i + 70) * 300, rx = wallX(ry);
          const len = 16 + hash(i + 71) * 40;
          const sway = reduced ? 0 : Math.sin(time * 0.0012 + i) * 3;
          ctx.beginPath(); ctx.moveTo(rx, ry);
          ctx.quadraticCurveTo(rx - 6 + sway, ry + len * 0.5, rx - 3 + sway * 1.5, ry + len); ctx.stroke();
        }
      }
    }
    // plateau and the far rim
    if (top < 40) {
      ctx.strokeStyle = `rgba(${INK}, .65)`; ctx.lineWidth = 1.8 * px1;
      ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(xR + 20, 0); ctx.stroke();
      // grass tufts on the plateau
      ctx.strokeStyle = 'rgba(150, 175, 160, .4)'; ctx.lineWidth = px1;
      for (let i = 0; i < 30; i++) {
        const gx = 12 + i * 23 + hash(i) * 10, h = 4 + hash(i + 3) * 6, sw = reduced ? 0 : Math.sin(time * 0.0015 + i) * 1.5;
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx - 2 + sw, -h); ctx.moveTo(gx + 2, 0); ctx.lineTo(gx + 3 + sw, -h * 0.8); ctx.stroke();
      }
      ctx.fillStyle = '#071013';
      ctx.fillRect(camX - 10, 0, leftX(0) - camX + 10, 40);
      ctx.strokeStyle = `rgba(${INK}, .45)`;
      ctx.beginPath(); ctx.moveTo(camX - 10, 0); ctx.lineTo(leftX(0), 0); ctx.stroke();
    }
    // the floor: rocks and a thin stream catching the light
    if (bot > FLOOR_Y - 10) {
      ctx.fillStyle = '#0c1518'; ctx.fillRect(camX - 10, FLOOR_Y, W / k + 30, 500);
      ctx.strokeStyle = `rgba(${INK}, .5)`; ctx.lineWidth = 1.6 * px1;
      ctx.beginPath(); ctx.moveTo(camX - 10, FLOOR_Y); ctx.lineTo(xR + 20, FLOOR_Y); ctx.stroke();
      const sy0 = FLOOR_Y + 26;
      ctx.fillStyle = '#0f2430'; ctx.fillRect(camX - 10, sy0, W / k + 30, 18);
      ctx.strokeStyle = 'rgba(170, 210, 230, .35)'; ctx.lineWidth = px1;
      ctx.beginPath();
      for (let i = 0; i < 26; i++) {
        const x = camX + ((i * 53 + time * 0.03 * (1 + hash(i))) % (W / k + 60)) - 30, y = sy0 + 4 + hash(i + 2) * 10;
        ctx.moveTo(x, y); ctx.lineTo(x + 8 + hash(i) * 14, y);
      }
      ctx.stroke();
      for (let i = 0; i < 10; i++) {
        const bx = -110 - i * 85 - hash(i) * 40, r = 7 + hash(i + 4) * 15;
        ctx.fillStyle = i % 2 ? '#131f24' : '#162630';
        ctx.beginPath(); ctx.ellipse(bx, FLOOR_Y + 2, r * 1.5, r, 0, Math.PI, 0); ctx.fill();
        ctx.strokeStyle = `rgba(${INK}, .25)`; ctx.stroke();
      }
    }

    // anchor on the plateau: two bolts and a sling
    ctx.strokeStyle = `rgba(${INK}, .8)`; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(ANCHOR.x, ANCHOR.y, 3.2, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(ANCHOR.x + 14, ANCHOR.y + 1, 3.2, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = ORANGE; ctx.beginPath(); ctx.moveTo(ANCHOR.x, ANCHOR.y + 3); ctx.lineTo(ANCHOR.x + 7, ANCHOR.y + 10); ctx.lineTo(ANCHOR.x + 14, ANCHOR.y + 4); ctx.stroke();

    // checkpoint bolts; they glow once he has clipped them
    for (let i = 0; i < n - 1; i++) {
      const by = boltY(i);
      if (by < top - 80 || by > bot + 80) continue;
      const bx = wallX(by) - 1;
      const lit = litAt[i] > 0;
      if (lit) {
        const age = time - litAt[i];
        const flash = age < 500 ? 1 + (1 - age / 500) * 1.4 : 1;
        const pulse = reduced ? 1 : 0.85 + 0.15 * Math.sin(time * 0.003 + i);
        const gl = ctx.createRadialGradient(bx, by, 0, bx, by, 52 * flash);
        gl.addColorStop(0, `rgba(240, 112, 58, ${Math.min(0.9, 0.5 * pulse * flash)})`); gl.addColorStop(1, 'rgba(240, 112, 58, 0)');
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(bx, by, 52 * flash, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.strokeStyle = lit ? ORANGE : `rgba(${INK}, .55)`; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(bx, by, 3.6, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx - 2, by + 3); ctx.lineTo(bx - 5, by + 15); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(bx - 5.5, by + 19, 2.6, 4.4, 0.2, 0, Math.PI * 2); ctx.stroke();
    }

    // headlamp beam, steered by where he is looking
    const lampPt = Pz.flip > 0.5 ? add(Pz.head, -8, 0) : add(Pz.head, 8, 0);
    const lamp = Pz.lamp;
    if (lamp > 0.01) {
      ctx.globalCompositeOperation = 'lighter';
      const R = 260;
      const beamG = ctx.createRadialGradient(lampPt.x, lampPt.y, 4, lampPt.x, lampPt.y, R);
      beamG.addColorStop(0, `rgba(255, 222, 182, ${0.22 * lamp})`); beamG.addColorStop(1, 'rgba(255, 222, 182, 0)');
      ctx.fillStyle = beamG;
      ctx.beginPath(); ctx.moveTo(lampPt.x, lampPt.y);
      ctx.arc(lampPt.x, lampPt.y, R, Pz.beam - 0.32, Pz.beam + 0.32); ctx.closePath(); ctx.fill();
      // pool of light where the beam meets the rock
      const ca = Math.cos(Pz.beam), sa = Math.sin(Pz.beam);
      if (ca > 0.15) {
        const dist = (wallX(lampPt.y) - lampPt.x) / ca;
        if (dist > 0 && dist < R) {
          const wx = lampPt.x + ca * dist, wy = lampPt.y + sa * dist;
          const spot = ctx.createRadialGradient(wx, wy, 0, wx, wy, 90);
          spot.addColorStop(0, `rgba(255, 214, 170, ${0.16 * lamp * (1 - dist / R)})`); spot.addColorStop(1, 'rgba(255, 214, 170, 0)');
          ctx.fillStyle = spot; ctx.beginPath(); ctx.arc(wx, wy, 90, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    // water drips off the wall, bright when they cross the beam
    for (const d of drips) {
      const fall = ((time * d.v * 0.06 + d.ph * 400) % 400);
      const dy = d.y0 + fall, dx = wallX(d.y0) - 4 - fall * 0.02;
      if (dy < top || dy > bot) continue;
      const rel = Math.atan2(dy - lampPt.y, dx - lampPt.x);
      const inBeam = lamp > 0.05 && Math.abs(rel - Pz.beam) < 0.32 && Math.hypot(dx - lampPt.x, dy - lampPt.y) < 260;
      ctx.strokeStyle = inBeam ? 'rgba(255, 240, 220, .85)' : `rgba(${INK}, .18)`;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(dx, dy); ctx.lineTo(dx, dy + 5); ctx.stroke();
    }

    drawRope(Pz, dt);
    drawClimber(Pz);

    // dust in the air, lit inside the beam (screen space)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const lx = sx(lampPt.x), ly = sy(lampPt.y);
    for (const m of dust) {
      if (!reduced) {
        m.y -= m.v * 0.00004 * dt * (1 + m.z);
        m.x += Math.sin(time * 0.0004 + m.z * 9) * 0.00002 * dt;
        if (m.y < -0.02) m.y = 1.02;
      }
      const x = m.x * W, y = m.y * H;
      const ddx = x - lx, ddy = y - ly, dist = Math.hypot(ddx, ddy);
      let rel = Math.atan2(ddy, ddx) - Pz.beam;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const inBeam = Math.abs(rel) < 0.34 && dist < 260 * k;
      const a = (inBeam ? 0.65 * lamp * (1 - dist / (260 * k)) : 0) + 0.04;
      if (a < 0.03) continue;
      ctx.fillStyle = `rgba(255, 236, 214, ${a.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, m.z * 1.1, 0, Math.PI * 2); ctx.fill();
    }

    // checkpoint labels, set into the rock
    for (let i = 0; i < n - 1; i++) {
      const by = boltY(i);
      const X = sx(wallX(by)) + 18, Y = sy(by);
      if (Y < -30 || Y > H + 30) continue;
      const lit = litAt[i] > 0;
      ctx.font = '500 11px "IBM Plex Mono", monospace';
      ctx.fillStyle = lit ? ORANGE : `rgba(${INK}, .45)`;
      ctx.fillText(String(i + 1).padStart(2, '0'), X, Y - 4);
      if (narrow) continue;
      ctx.font = '600 14px "Inter Variable", sans-serif';
      ctx.fillStyle = `rgba(${INK}, ${lit ? 0.95 : 0.5})`;
      ctx.fillText(camps[i]?.name ?? '', X + 24, Y - 4);
      ctx.font = '400 11px "IBM Plex Mono", monospace';
      ctx.fillStyle = `rgba(${INK}, .4)`;
      ctx.fillText(`−${(camps[i]?.depth ?? 0).toLocaleString('en-US')} m`, X + 24, Y + 12);
    }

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
    const shown = !move && station === NST - 1 ? FLOOR_M : Math.round(depth);
    const txt = shown === 0 ? '0' : `−${shown.toLocaleString('en-US')}`;
    if (hudDepth.textContent !== txt) hudDepth.textContent = txt;
    const ci = station - 2;
    const nm = move ? (move.kind === 'jumar' || move.kind === 'climbout' ? 'Climbing back up' : move.kind === 'dropin' ? 'Dropping in' : 'Rappelling down')
      : station === 0 ? 'The rim' : station === 1 ? 'Over the edge' : ci === n - 1 ? 'Canyon floor' : `Checkpoint ${String(ci + 1).padStart(2, '0')} · ${camps[ci].name}`;
    if (hudName.textContent !== nm) hudName.textContent = nm;
  }

  /* ---------------- rope ---------------- */
  function drawRope(Pz: Pose, dt: number) {
    ctx.strokeStyle = `rgba(${INK}, .85)`; ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(ANCHOR.x + 7, ANCHOR.y + 10);
    if (Pz.dev.x < LIPPT.x - 2 && s > 0) ctx.lineTo(LIPPT.x, LIPPT.y);
    ctx.lineTo(Pz.dev.x, Pz.dev.y);
    ctx.stroke();

    const root = Pz.handF;
    const air = root.x < wallX(Math.max(0, root.y)) - 4 && root.y > -40;
    const hang = () => {
      tail = Array.from({ length: NSEG }, (_, i) => {
        const x = air ? root.x : root.x + Math.max(0, i * SEG - 20) * 0.95;
        const y = air ? root.y + i * SEG : Math.min(root.y + i * SEG, -1);
        return { x, y, px: x, py: y };
      });
    };
    if (!tail.length) hang();
    const steps = Math.max(1, Math.round(dt / 16.7));
    for (let st = 0; st < steps; st++) {
      const wind = reduced ? 0 : Math.sin(time * 0.0011) * 0.018;
      for (let i = 1; i < NSEG; i++) {
        const t = tail[i];
        const vx = (t.x - t.px) * 0.975, vy = (t.y - t.py) * 0.975;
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
          if (t.y > -1 && t.x > wallX(Math.max(0, t.y)) - 1) {
            if (t.y < 40 && t.x > 3) t.y = -1;
            else t.x = wallX(t.y) - 1;
          }
          if (t.y > FLOOR_Y - 1) t.y = FLOOR_Y - 1;
        }
      }
    }
    if (Math.hypot(tail[1].x - root.x, tail[1].y - root.y) > SEG * 8) hang();
    ctx.beginPath();
    ctx.moveTo(tail[0].x, tail[0].y);
    for (let i = 1; i < NSEG - 1; i++) {
      const mx = (tail[i].x + tail[i + 1].x) / 2, my = (tail[i].y + tail[i + 1].y) / 2;
      ctx.quadraticCurveTo(tail[i].x, tail[i].y, mx, my);
    }
    ctx.strokeStyle = `rgba(${INK}, .72)`; ctx.lineWidth = 1.6; ctx.stroke();
  }

  /* ---------------- climber ---------------- */
  function capsule(a: P, b: P, ra: number, rb: number, fill: string, outline = 0.85) {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
    const nx = -dy / d, ny = dx / d, ang = Math.atan2(dy, dx);
    ctx.beginPath();
    ctx.moveTo(a.x + nx * ra, a.y + ny * ra);
    ctx.lineTo(b.x + nx * rb, b.y + ny * rb);
    ctx.arc(b.x, b.y, rb, ang + Math.PI / 2, ang - Math.PI / 2, true);
    ctx.lineTo(a.x - nx * ra, a.y - ny * ra);
    ctx.arc(a.x, a.y, ra, ang - Math.PI / 2, ang + Math.PI / 2, true);
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (outline > 0) { ctx.strokeStyle = `rgba(${INK}, ${outline})`; ctx.lineWidth = 1.2; ctx.stroke(); }
  }

  function drawClimber(Pz: Pose) {
    // a humanoid robot: brushed-metal limbs, dark joints, a glowing visor, GT cap
    const METAL = '#9fb0b6', METAL_DK = '#6f8186', SHELL = '#c3ced2', JOINT = '#121b1e';
    const prefer = { x: lerp(1, 0.2, Pz.lean), y: lerp(0, -1, Pz.lean) };
    const k1 = knee(Pz.hip, Pz.f1, prefer), k2 = knee(Pz.hip, Pz.f2, prefer);
    const eN = elbow(Pz.sh, Pz.handN, 1), eF = elbow(Pz.sh, Pz.handF, 1);
    const tx = Pz.sh.x - Pz.hip.x, ty = Pz.sh.y - Pz.hip.y, tl = Math.hypot(tx, ty);
    const ax = tx / tl, ay = ty / tl, bx = ay, by = -ax; // b points to his back
    const ink = (a = 0.85) => `rgba(${INK}, ${a})`;

    const joint = (p: P, r: number) => {
      ctx.fillStyle = JOINT; ctx.strokeStyle = ink(0.8); ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = METAL_DK; ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.42, 0, Math.PI * 2); ctx.fill();
    };
    // a limb segment: metal capsule with a darker spine down the middle
    const seg = (a: P, b: P, ra: number, rb: number, col = METAL) => {
      capsule(a, b, ra, rb, col);
      ctx.strokeStyle = 'rgba(0,0,0,.28)'; ctx.lineWidth = 1.4;
      const m1 = lerpP(a, b, 0.2), m2 = lerpP(a, b, 0.8);
      ctx.beginPath(); ctx.moveTo(m1.x, m1.y); ctx.lineTo(m2.x, m2.y); ctx.stroke();
    };
    const foot = (f: P, al = 1) => {
      const rot = lerp(0, -Math.PI / 2, Pz.lean);
      ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(rot); ctx.globalAlpha = al;
      ctx.fillStyle = JOINT; ctx.strokeStyle = ink(0.85); ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.roundRect(-4, -8, 15, 9, [4, 4, 2, 2]); ctx.fill(); ctx.stroke();
      ctx.fillStyle = ORANGE; ctx.fillRect(-3, -1.6, 13, 1.6); // grip sole
      ctx.restore(); ctx.globalAlpha = 1;
    };
    const gripper = (h: P) => {
      ctx.fillStyle = JOINT; ctx.strokeStyle = ink(0.85); ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.arc(h.x, h.y, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = METAL; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(h.x, h.y, 2.4, -0.6, 2.6); ctx.stroke();
    };

    // far leg + far arm, dimmer
    ctx.globalAlpha = 0.72;
    seg(Pz.hip, k2, 5.4, 4.6, METAL_DK); seg(k2, Pz.f2, 4.6, 3.8, METAL_DK);
    joint(k2, 3.6);
    seg(Pz.sh, eF, 4.2, 3.6, METAL_DK); seg(eF, Pz.handF, 3.6, 3, METAL_DK);
    ctx.globalAlpha = 1;
    foot(Pz.f2, 0.72);
    gripper(Pz.handF);

    // battery pack in Tech Gold with a navy GT, two cells and a cable
    const pc = { x: Pz.hip.x + tx * 0.58 + bx * 12, y: Pz.hip.y + ty * 0.58 + by * 12 };
    ctx.save(); ctx.translate(pc.x, pc.y); ctx.rotate(Math.atan2(ty, tx) + Math.PI / 2);
    ctx.fillStyle = GOLD; ctx.strokeStyle = ink(0.8); ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.roundRect(-9.5, -15, 19, 30, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(-7, 6, 5, 6); ctx.fillRect(2, 6, 5, 6);
    ctx.fillStyle = ORANGE; ctx.fillRect(-7, 6, 5, 6 * (0.55 + 0.45 * Math.abs(Math.sin(time * 0.0008)))); // charge level
    ctx.save(); ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#0b2440'; ctx.font = '800 9px "Big Shoulders Display Variable", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('GT', 4, 3.5);
    ctx.restore();
    ctx.restore();

    // chassis: shell plate with panel seams and a chest light
    ctx.fillStyle = SHELL; ctx.strokeStyle = ink(0.9); ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(Pz.hip.x + bx * 7.5, Pz.hip.y + by * 7.5);
    ctx.lineTo(Pz.sh.x + bx * 10, Pz.sh.y + by * 10);
    ctx.quadraticCurveTo(Pz.sh.x + ax * 8, Pz.sh.y + ay * 8, Pz.sh.x - bx * 9.5, Pz.sh.y - by * 9.5);
    ctx.lineTo(Pz.hip.x - bx * 7.5, Pz.hip.y - by * 7.5);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 1;
    for (const f of [0.38, 0.66]) {
      const c = lerpP(Pz.hip, Pz.sh, f);
      ctx.beginPath(); ctx.moveTo(c.x + bx * 8, c.y + by * 8); ctx.lineTo(c.x - bx * 8, c.y - by * 8); ctx.stroke();
    }
    const chest = lerpP(Pz.hip, Pz.sh, 0.78);
    const cl = { x: chest.x - bx * 4.5, y: chest.y - by * 4.5 };
    ctx.fillStyle = JOINT; ctx.beginPath(); ctx.arc(cl.x, cl.y, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgba(240, 112, 58, ${0.6 + 0.4 * Math.sin(time * 0.003)})`; ctx.beginPath(); ctx.arc(cl.x, cl.y, 1.8, 0, Math.PI * 2); ctx.fill();
    // Tech Gold stripe across the chassis
    const c1 = lerpP(Pz.hip, Pz.sh, 0.52);
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(c1.x + bx * 8.5, c1.y + by * 8.5); ctx.lineTo(c1.x - bx * 8.5, c1.y - by * 8.5); ctx.stroke();

    // near leg
    seg(Pz.hip, k1, 6, 5.2); seg(k1, Pz.f1, 5.2, 4.2);
    joint(k1, 4.2);
    foot(Pz.f1);
    joint(Pz.hip, 5);

    // harness, device, gear
    ctx.strokeStyle = ORANGE; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(Pz.hip.x + bx * 8, Pz.hip.y + by * 8 - 5); ctx.lineTo(Pz.hip.x - bx * 8, Pz.hip.y - by * 8 - 5); ctx.stroke();
    ctx.fillStyle = ink(0.95);
    ctx.beginPath(); ctx.ellipse(Pz.dev.x, Pz.dev.y, 3.2, 4.2, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = ink(0.7); ctx.lineWidth = 1;
    const sw = reduced ? 0 : Math.sin(time * 0.004) * 2 + gait * 3;
    for (let q = 0; q < 2; q++) {
      const gx = Pz.hip.x + bx * (3 + q * 4), gy = Pz.hip.y + by * (3 + q * 4) - 2;
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + sw * 0.5, gy + 9); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(gx + sw * 0.6, gy + 12, 1.8, 3, 0.2, 0, Math.PI * 2); ctx.stroke();
    }

    // neck + head: rounded block, glowing visor, antenna, GT cap
    const flipX = Pz.flip > 0.5 ? -1 : 1;
    const neck = lerpP(Pz.sh, Pz.head, 0.45);
    seg(Pz.sh, neck, 2.6, 2.6, METAL_DK);
    ctx.save();
    ctx.translate(Pz.head.x, Pz.head.y);
    ctx.rotate(Pz.headAng * flipX);
    ctx.scale(flipX, 1);
    ctx.fillStyle = SHELL; ctx.strokeStyle = ink(0.9); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(-8, -7, 16, 15, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = METAL_DK; ctx.beginPath(); ctx.arc(-6.5, 1.5, 2.6, 0, Math.PI * 2); ctx.fill(); // ear bolt
    // visor
    const vis = Pz.lamp;
    ctx.fillStyle = JOINT; ctx.beginPath(); ctx.roundRect(0.5, -2.5, 8.5, 5.5, 2.5); ctx.fill();
    ctx.fillStyle = `rgba(255, ${Math.round(150 + 80 * vis)}, ${Math.round(90 + 90 * vis)}, ${0.35 + 0.65 * Math.max(vis, 0.25)})`;
    ctx.beginPath(); ctx.roundRect(2, -1.4, 6.4, 3.2, 1.6); ctx.fill();
    // GT cap: navy crown, brim forward, gold GT on the front panel
    ctx.fillStyle = '#0f2f52'; ctx.strokeStyle = ink(0.8); ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.ellipse(-0.5, -6.5, 9.5, 6.5, 0, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#0b2440';
    ctx.beginPath(); ctx.moveTo(7, -7); ctx.quadraticCurveTo(14, -7.5, 15.5, -5.2); ctx.lineTo(7.5, -5.4); ctx.closePath(); ctx.fill(); ctx.stroke(); // brim
    ctx.fillStyle = GOLD; ctx.beginPath(); ctx.arc(-0.5, -12.8, 1.3, 0, Math.PI * 2); ctx.fill(); // button
    ctx.font = '800 6.5px "Big Shoulders Display Variable", sans-serif'; ctx.textAlign = 'center';
    ctx.save(); ctx.translate(2.5, -7.6); ctx.scale(flipX, 1); ctx.fillText('GT', 0, 0); ctx.restore(); // never mirrored
    // antenna through the cap
    ctx.strokeStyle = METAL; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(-5, -10); ctx.lineTo(-8.5, -17); ctx.stroke();
    ctx.fillStyle = ORANGE; ctx.beginPath(); ctx.arc(-8.5, -17.5, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    if (Pz.lamp > 0.01) {
      const lp = add(Pz.head, flipX * 8, 0);
      ctx.globalCompositeOperation = 'lighter';
      const lg = ctx.createRadialGradient(lp.x, lp.y, 0, lp.x, lp.y, 12);
      lg.addColorStop(0, `rgba(255, 220, 180, ${0.9 * Pz.lamp})`); lg.addColorStop(1, 'rgba(255, 220, 180, 0)');
      ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(lp.x, lp.y, 12, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }

    // near arm, shoulder joint on top
    seg(Pz.sh, eN, 4.6, 4); seg(eN, Pz.handN, 4, 3.3);
    joint(eN, 3.4);
    joint(Pz.sh, 4.6);
    gripper(Pz.handN);
  }

  /* ---------------- scroll -> station ---------------- */
  function read() {
    const vh = window.innerHeight;
    const line = vh * 0.55;
    const heroScroll = Math.max(1, base.offsetHeight - vh);
    let t: number;
    if (window.scrollY < heroScroll * 0.22) t = 0;
    else {
      t = 1;
      camps.forEach((c, i) => { if (c.el.getBoundingClientRect().top < line) t = 2 + i; });
    }
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) t = NST - 1;
    targetStation = t;
    if (reduced && t !== station) { station = t; s = stationS[t]; move = null; arrive(); }
    const hp = clamp(window.scrollY / heroScroll);
    base.style.setProperty('--hero-out', smooth((hp - 0.5) / 0.45).toFixed(3));
    document.body.classList.toggle('is-below', window.scrollY > base.offsetHeight - vh * 0.5);
    const floor = document.getElementById('summit');
    document.body.classList.toggle('is-floor', !!floor && floor.getBoundingClientRect().top < vh * 0.55);
  }

  // click-through: buttons and keys step one checkpoint at a time
  const stops = () => [0, ...camps.map((c) => c.el.getBoundingClientRect().top + window.scrollY - 80)];
  function go(dir: 1 | -1) {
    const y = window.scrollY;
    const ts = stops();
    const behavior = reduced ? 'auto' : 'smooth';
    const next = dir > 0 ? ts.find((t) => t > y + 10) : ts.filter((t) => t < y - 10).pop();
    const lenis = (window as unknown as { __lenis?: { scrollTo: (y: number, o?: object) => void } }).__lenis;
    if (next !== undefined) { if (lenis) lenis.scrollTo(next, { duration: 1.4 }); else window.scrollTo({ top: next, behavior }); }
  }
  document.getElementById('cpNext')?.addEventListener('click', () => go(1));
  document.getElementById('cpPrev')?.addEventListener('click', () => go(-1));
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === 'j') go(1);
    else if (e.key === 'k') go(-1);
  });

  window.addEventListener('scroll', read, { passive: true });
  window.addEventListener('resize', () => { resize(); read(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
    else if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
  });
  resize();
  read();
  // on load deep in the page (refresh, anchor link), start where the reader is
  if (targetStation > 0) { station = targetStation; s = stationS[station]; for (let i = 0; i < Math.min(n - 1, station - 1); i++) litAt[i] = 1; }
  raf = requestAnimationFrame(frame);
}
