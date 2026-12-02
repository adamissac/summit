// A laser-cut topographic model: the heightfield is sliced into flat layers
// (filled isobands + contour edges as Path2D in unit coords), then drawn as a
// stack with an axonometric camera: rotate, squash, and lift each layer.
import { contours, terrain } from './topo';

export const LAYERS = 22;
const N = 132; // grid cells per side

export type Pose = { cx: number; cy: number; S: number; theta: number; sy: number; lift: number };

const PEAK = { u: 0.57, v: 0.43 };
// route from trailhead (front edge) up the front face to the summit
const ROUTE_CTRL = [
  [0.47, 0.9], [0.63, 0.84], [0.43, 0.76], [0.64, 0.69], [0.45, 0.62],
  [0.62, 0.56], [0.5, 0.5], [PEAK.u, PEAK.v],
];
// where each camp sits along the route (0..1), summit last
export const CAMP_AT = [0.13, 0.29, 0.44, 0.6, 0.75, 0.88, 1];

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function heightAt(u: number, v: number) {
  const g = (cu: number, cv: number, r: number, h: number, ax = 1, k = 1.45) => {
    const du = (u - cu) / ax, dv = v - cv;
    return h * Math.exp(-Math.pow(Math.sqrt(du * du + dv * dv) / r, k));
  };
  // ridge: distance to a segment, so the massif has a spine instead of a cone
  const ridge = (u1: number, v1: number, u2: number, v2: number, r: number, h: number) => {
    const dx = u2 - u1, dy = v2 - v1;
    const t = Math.min(1, Math.max(0, ((u - u1) * dx + (v - v1) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(u - (u1 + t * dx), v - (v1 + t * dy));
    return h * (1 - t * 0.62) * Math.exp(-Math.pow(d / r, 1.5));
  };
  // max, not sum: spines run off the summit without stacking on top of it
  let h = Math.max(
    g(PEAK.u, PEAK.v, 0.19, 1, 1, 1.6),
    ridge(PEAK.u, PEAK.v, 0.22, 0.28, 0.07, 0.8),
    ridge(PEAK.u, PEAK.v, 0.84, 0.7, 0.06, 0.72),
    ridge(PEAK.u, PEAK.v, 0.4, 0.8, 0.055, 0.5),
    g(0.3, 0.58, 0.09, 0.5), g(0.76, 0.3, 0.08, 0.42),
  ) + g(0.5, 0.48, 0.3, 0.18, 1, 2);
  h += 0.07 * terrain(u * 3.1, v * 3.1, 4.4) + 0.035 * terrain(u * 9, v * 9, 1.1);
  // island falloff so every slice closes inside the board
  const d = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 0.6 + Math.hypot(u - 0.5, v - 0.5) * 0.4;
  return Math.max(0, h + 0.05) * smoothstep(0.5, 0.33, d);
}

export function buildModel() {
  const w = N + 1;
  const field = new Float32Array(w * w);
  let hmax = 0;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const h = heightAt(i / N, j / N);
    field[j * w + i] = h;
    hmax = Math.max(hmax, h);
  }
  const step = hmax / (LAYERS + 0.6);
  const c = 1 / N;
  const fills: Path2D[] = [];
  const edges: Path2D[] = [];

  for (let k = 1; k <= LAYERS; k++) {
    const lvl = k * step;
    const fill = new Path2D();
    for (let j = 0; j < N; j++) {
      let run = -1;
      for (let i = 0; i < N; i++) {
        const a = field[j * w + i], b = field[j * w + i + 1], cc = field[(j + 1) * w + i + 1], d = field[(j + 1) * w + i];
        const A = a > lvl, B = b > lvl, C = cc > lvl, D = d > lvl;
        if (A && B && C && D) { if (run < 0) run = i; continue; }
        if (run >= 0) { fill.rect(run * c, j * c, (i - run) * c, c); run = -1; }
        if (!A && !B && !C && !D) continue;
        // walk the cell boundary clockwise, keeping corners above the level
        // and the crossing on every edge whose ends disagree
        const x = i * c, y = j * c;
        const pts: number[] = [];
        if (A) pts.push(x, y);
        if (A !== B) pts.push(x + c * ((lvl - a) / (b - a)), y);
        if (B) pts.push(x + c, y);
        if (B !== C) pts.push(x + c, y + c * ((lvl - b) / (cc - b)));
        if (C) pts.push(x + c, y + c);
        if (C !== D) pts.push(x + c * ((lvl - d) / (cc - d)), y + c);
        if (D) pts.push(x, y + c);
        if (D !== A) pts.push(x, y + c * ((lvl - a) / (d - a)));
        fill.moveTo(pts[0], pts[1]);
        for (let p = 2; p < pts.length; p += 2) fill.lineTo(pts[p], pts[p + 1]);
        fill.closePath();
      }
      if (run >= 0) fill.rect(run * c, j * c, (N - run) * c, c);
    }
    fills.push(fill);
    const edge = new Path2D();
    contours(field, N, N, c, lvl, edge);
    edges.push(edge);
  }

  // route: Catmull-Rom through control points, resampled by arc length
  const dense: Array<{ u: number; v: number; l: number }> = [];
  for (let i = 0; i < ROUTE_CTRL.length - 1; i++) {
    const p0 = ROUTE_CTRL[i - 1] || ROUTE_CTRL[i], p1 = ROUTE_CTRL[i], p2 = ROUTE_CTRL[i + 1], p3 = ROUTE_CTRL[i + 2] || p2;
    for (let s = 0; s < 30; s++) {
      const t = s / 30, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, cc: number, d: number) => 0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t2 + (-a + 3 * b - 3 * cc + d) * t3);
      dense.push({ u: f(p0[0], p1[0], p2[0], p3[0]), v: f(p0[1], p1[1], p2[1], p3[1]), l: 0 });
    }
  }
  dense.push({ u: PEAK.u, v: PEAK.v, l: 0 });
  for (let i = 1; i < dense.length; i++) dense[i].l = dense[i - 1].l + Math.hypot(dense[i].u - dense[i - 1].u, dense[i].v - dense[i - 1].v);
  const total = dense[dense.length - 1].l;

  /** height in layer units, bilinear */
  const zAt = (u: number, v: number) => {
    const fx = Math.min(N - 1e-6, Math.max(0, u * N)), fy = Math.min(N - 1e-6, Math.max(0, v * N));
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    const h = field[j * w + i] * (1 - tx) * (1 - ty) + field[j * w + i + 1] * tx * (1 - ty) + field[(j + 1) * w + i] * (1 - tx) * ty + field[(j + 1) * w + i + 1] * tx * ty;
    // the visible top of a terraced model is the floor of its layer
    return Math.min(LAYERS, Math.floor(h / step));
  };
  const routeAt = (p: number) => {
    const L = total * Math.min(1, Math.max(0, p));
    let i = 1;
    while (i < dense.length - 1 && dense[i].l < L) i++;
    const a = dense[i - 1], b = dense[i], f = b.l === a.l ? 0 : (L - a.l) / (b.l - a.l);
    const u = a.u + (b.u - a.u) * f, v = a.v + (b.v - a.v) * f;
    return { u, v, z: zAt(u, v) };
  };
  return { fills, edges, routeAt };
}

export type Model = ReturnType<typeof buildModel>;

function matrix(p: Pose, z: number, extraY = 0) {
  const cos = Math.cos(p.theta), sin = Math.sin(p.theta);
  const a = p.S * cos, c = -p.S * sin, b = p.sy * p.S * sin, d = p.sy * p.S * cos;
  const e = p.cx - (a + c) * 0.5, f = p.cy - (b + d) * 0.5 - z * p.lift + extraY;
  return [a, b, c, d, e, f] as const;
}

export function project(p: Pose, u: number, v: number, z: number) {
  const [a, b, c, d, e, f] = matrix(p, z);
  return { x: a * u + c * v + e, y: b * u + d * v + f };
}

const mix = (x: number[], y: number[], t: number) => `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(' ')})`;
const FACE_LO = [16, 15, 13], FACE_HI = [30, 28, 24];

export function drawModel(ctx: CanvasRenderingContext2D, m: Model, p: Pose, dpr: number, route = 0, camps = 0) {
  const set = (z: number, extraY = 0) => {
    const [a, b, c, d, e, f] = matrix(p, z, extraY);
    ctx.setTransform(a * dpr, b * dpr, c * dpr, d * dpr, e * dpr, f * dpr);
  };
  const unit = 1 / p.S; // one CSS px in model units (roughly)
  const rise = Math.min(1, p.lift / 6);

  // map frame: hairline square with corner ticks, like a survey sheet
  set(0);
  ctx.lineWidth = unit;
  ctx.strokeStyle = `rgba(236, 230, 218, ${0.16 + 0.08 * rise})`;
  ctx.strokeRect(0, 0, 1, 1);
  ctx.beginPath();
  for (let i = 1; i < 10; i++) {
    const q = i / 10, t = 0.012;
    ctx.moveTo(q, 0); ctx.lineTo(q, t); ctx.moveTo(q, 1); ctx.lineTo(q, 1 - t);
    ctx.moveTo(0, q); ctx.lineTo(t, q); ctx.moveTo(1, q); ctx.lineTo(1 - t, q);
  }
  ctx.stroke();

  for (let k = 0; k < m.fills.length; k++) {
    const z = k + 1, t = k / (m.fills.length - 1);
    const index = k % 5 === 4;
    if (p.lift > 0.15) {
      // faint lower edge: each slice reads as a thin sheet hanging in the dark
      set(z, p.lift);
      ctx.fillStyle = mix(FACE_LO, FACE_HI, t * 0.6);
      ctx.fill(m.fills[k]);
      ctx.lineWidth = unit * 0.6;
      ctx.strokeStyle = `rgba(236, 230, 218, ${0.1 * rise})`;
      ctx.stroke(m.edges[k]);
    }
    // the face hides the lines behind it, so the stack occludes itself
    set(z);
    ctx.fillStyle = mix(FACE_LO, FACE_HI, t);
    ctx.fill(m.fills[k]);
    ctx.lineWidth = unit * (index ? 1.35 : 0.85);
    const a = (index ? 0.78 : 0.42) * (0.75 + 0.25 * t);
    ctx.strokeStyle = `rgba(236, 230, 218, ${a.toFixed(3)})`;
    ctx.stroke(m.edges[k]);
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (route > 0) {
    const n = Math.max(2, Math.round(160 * route));
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const r = m.routeAt((i / n) * route);
      const q = project(p, r.u, r.v, r.z);
      i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
    }
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash([1, 5]);
    ctx.strokeStyle = '#ff5a36';
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (let i = 0; i < camps; i++) {
    const r = m.routeAt(CAMP_AT[i]);
    const q = project(p, r.u, r.v, r.z);
    const summit = i === CAMP_AT.length - 1;
    ctx.beginPath();
    ctx.arc(q.x, q.y, summit ? 5 : 4, 0, Math.PI * 2);
    ctx.fillStyle = summit ? '#ff5a36' : '#0e0d0b';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#ff5a36';
    ctx.stroke();
  }
}
