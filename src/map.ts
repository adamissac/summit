// Summit overview: a plan-view contour map of the whole mountain, with the
// route and every camp plotted. Camps are real links back down the page.
import { contours, terrain } from './topo';
import { elevationAt } from './route';

export function startMap(getCampP: () => number[]) {
  const canvas = document.getElementById('map') as HTMLCanvasElement | null;
  const list = document.getElementById('mapCamps');
  if (!canvas || !list) return;
  const ctx = canvas.getContext('2d')!;
  const camps = Array.from(document.querySelectorAll<HTMLElement>('[data-camp]'));

  // switchback trail in unit coords: trailhead bottom-left, peak upper-right
  const ctrl = [
    [0.05, 0.9], [0.27, 0.84], [0.17, 0.7], [0.42, 0.66], [0.33, 0.52],
    [0.57, 0.5], [0.5, 0.38], [0.68, 0.36], [0.62, 0.25], [0.74, 0.2],
  ];
  const dense: Array<{ x: number; y: number; l: number }> = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = ctrl[i - 1] || ctrl[i], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[i + 2] || p2;
    for (let k = 0; k < 40; k++) {
      const t = k / 40, t2 = t * t, t3 = t2 * t;
      const c = (a: number, b: number, cc: number, d: number) => 0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t2 + (-a + 3 * b - 3 * cc + d) * t3);
      dense.push({ x: c(p0[0], p1[0], p2[0], p3[0]), y: c(p0[1], p1[1], p2[1], p3[1]), l: 0 });
    }
  }
  dense.push({ x: ctrl[ctrl.length - 1][0], y: ctrl[ctrl.length - 1][1], l: 0 });
  let aspect = 16 / 7;
  const measure = () => {
    for (let i = 1; i < dense.length; i++) {
      const dx = (dense[i].x - dense[i - 1].x) * aspect, dy = dense[i].y - dense[i - 1].y;
      dense[i].l = dense[i - 1].l + Math.hypot(dx, dy);
    }
  };
  const route = (p: number) => {
    const L = dense[dense.length - 1].l * Math.min(1, Math.max(0, p));
    let i = 1;
    while (i < dense.length - 1 && dense[i].l < L) i++;
    const a = dense[i - 1], b = dense[i], f = b.l === a.l ? 0 : (L - a.l) / (b.l - a.l);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  };

  function draw() {
    const W = canvas!.clientWidth, H = canvas!.clientHeight;
    if (!W || !H) return;
    aspect = W / H;
    measure();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas!.width = W * dpr; canvas!.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const cell = 8, cols = Math.ceil(W / cell), rows = Math.ceil(H / cell);
    const v = new Float32Array((cols + 1) * (rows + 1));
    const peak = route(1);
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const x = (i * cell) / W, y = (j * cell) / H;
      const dx = (x - peak.x) * aspect * 0.62, dy = (y - peak.y) * 1.05;
      const r = Math.sqrt(dx * dx + dy * dy);
      // a broad massif with a sharp summit, roughened by the same noise as the page
      v[j * (cols + 1) + i] = 2.2 * Math.exp(-r * 2.6) + 0.22 * terrain(x * 2.4, y * 1.6, 3.1) * (0.4 + r);
    }
    for (let k = 0; k < 34; k++) {
      const lvl = -0.2 + k * 0.07;
      const index = k % 5 === 0;
      ctx.beginPath();
      contours(v, cols, rows, cell, lvl, ctx);
      ctx.lineWidth = index ? 1.1 : 0.6;
      ctx.strokeStyle = index ? 'rgba(170,198,208,.34)' : 'rgba(150,180,192,.16)';
      ctx.stroke();
    }
    // route
    ctx.beginPath();
    for (let i = 0; i <= 200; i++) {
      const q = route(i / 200);
      i ? ctx.lineTo(q.x * W, q.y * H) : ctx.moveTo(q.x * W, q.y * H);
    }
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#f0703a';
    ctx.stroke();
    ctx.setLineDash([]);
    place(W, H);
  }

  function place(W: number, H: number) {
    const ps = getCampP();
    list!.innerHTML = '';
    camps.forEach((c, i) => {
      const p = ps[i] ?? i / (camps.length - 1);
      const q = route(p);
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = `#${c.id}`;
      const summit = c.id === 'summit';
      a.className = summit ? 'pin pin--summit' : 'pin';
      a.style.left = `${(q.x * W).toFixed(1)}px`;
      a.style.top = `${(q.y * H).toFixed(1)}px`;
      // alternate label sides along the switchbacks so neighbours don't collide
      if (summit ? false : (q.x > 0.7 || i % 2 === 1)) a.classList.add('pin--flip');
      a.innerHTML = `<span class="pin__n mono">${summit ? '▲' : String(i + 1).padStart(2, '0')}</span><span class="pin__l">${c.dataset.camp}<em class="mono">${elevationAt(p).toLocaleString('en-US')} m</em></span>`;
      li.appendChild(a);
      list!.appendChild(li);
    });
  }

  let t = 0;
  new ResizeObserver(() => { clearTimeout(t); t = window.setTimeout(draw, 80); }).observe(canvas);
  draw();
}
