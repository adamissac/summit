// Project previews: tabbed viewers (live-site scroll, video loops, phone
// screens), the NVDA equity chart, and the heart-disease recall meter.
import nvda from './data/nvda.json';

const inView = (el: Element, cb: (v: boolean) => void, threshold = 0.35) =>
  new IntersectionObserver((es) => es.forEach((e) => cb(e.isIntersecting)), { threshold }).observe(el);

/** Slowly pan a tall image inside a fixed frame, pause at each end, reverse. px per ms. */
function autopan(frame: HTMLElement, img: HTMLImageElement, speed: number, delay = 0) {
  let raf = 0, y = 0, dir = 1, last = 0, holdUntil = 0;
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(50, now - (last || now)); last = now;
    if (now < holdUntil) return;
    const max = img.offsetHeight - frame.clientHeight;
    if (max <= 0) return;
    y += dir * speed * dt;
    if (y >= max) { y = max; dir = -1; holdUntil = now + 1600; }
    else if (y <= 0) { y = 0; dir = 1; holdUntil = now + 1600; }
    img.style.transform = `translate3d(0, ${(-y).toFixed(2)}px, 0)`;
  };
  return {
    start() { cancelAnimationFrame(raf); last = 0; holdUntil = performance.now() + 900 + delay; raf = requestAnimationFrame(tick); },
    stop() { cancelAnimationFrame(raf); },
  };
}

export function startViewers(reduced: boolean) {
  document.querySelectorAll<HTMLElement>('[data-viewer]').forEach((viewer, vi) => {
    const tabs = viewer.querySelector('.viewer__tabs')!;
    const panes = Array.from(viewer.querySelectorAll<HTMLElement>('.pane'));
    let visible = false;
    let active = 0;
    const stops: Array<() => void> = [];
    const starts: Array<() => void> = [];

    panes.forEach((pane, i) => {
      const id = `v${vi}p${i}`;
      pane.id = id;
      pane.setAttribute('role', 'tabpanel');
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'viewer__tab';
      tab.textContent = pane.dataset.label || `View ${i + 1}`;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', id);
      tab.addEventListener('click', () => select(i));
      tab.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          const n = (active + (e.key === 'ArrowRight' ? 1 : panes.length - 1)) % panes.length;
          select(n);
          (tabs.children[n] as HTMLElement).focus();
        }
      });
      if (panes.length > 1) tabs.appendChild(tab);
      const kind = pane.dataset.kind;
      const src = pane.dataset.src!;
      const alt = pane.dataset.alt || '';

      if (kind === 'video') {
        const v = document.createElement('video');
        v.muted = true; v.loop = true; v.playsInline = true;
        v.preload = 'none';
        v.poster = pane.dataset.poster || '';
        v.src = src;
        v.setAttribute('aria-label', alt);
        pane.appendChild(v);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pane__play mono';
        btn.textContent = 'play';
        btn.addEventListener('click', () => (v.paused ? v.play() : v.pause()));
        v.addEventListener('play', () => (btn.textContent = 'pause'));
        v.addEventListener('pause', () => (btn.textContent = 'play'));
        pane.appendChild(btn);
        starts[i] = () => { if (!reduced) v.play().catch(() => {}); };
        stops[i] = () => v.pause();
      } else if (kind === 'scroll') {
        // a live-site preview that pans itself; it never takes the page's scroll
        pane.classList.add('pane--scroll');
        const img = new Image();
        img.loading = 'lazy'; img.decoding = 'async'; img.src = src; img.alt = alt;
        pane.appendChild(img);
        const pan = autopan(pane, img, 0.03);
        starts[i] = () => { if (!reduced) pan.start(); };
        stops[i] = pan.stop;
      } else if (kind === 'phones') {
        pane.classList.add('pane--phones');
        const srcs = src.split('|'), alts = alt.split('|');
        const pans: Array<ReturnType<typeof autopan>> = [];
        srcs.forEach((s, k) => {
          const ph = document.createElement('div');
          ph.className = 'phone';
          const img = new Image();
          img.loading = 'lazy'; img.decoding = 'async'; img.src = s; img.alt = alts[k] || '';
          ph.appendChild(img);
          pane.appendChild(ph);
          pans.push(autopan(ph, img, 0.028, k * 900));
        });
        starts[i] = () => { if (!reduced) pans.forEach((p) => p.start()); };
        stops[i] = () => pans.forEach((p) => p.stop());
      } else {
        const img = new Image();
        img.loading = 'lazy'; img.decoding = 'async'; img.src = src; img.alt = alt;
        if (pane.dataset.fit === 'contain') pane.classList.add('pane--contain');
        pane.appendChild(img);
        starts[i] = () => {}; stops[i] = () => {};
      }
    });

    function select(i: number) {
      stops[active]?.();
      active = i;
      panes.forEach((p, k) => p.toggleAttribute('hidden', k !== i));
      Array.from(tabs.children).forEach((t, k) => {
        t.setAttribute('aria-selected', String(k === i));
        (t as HTMLElement).tabIndex = k === i ? 0 : -1;
      });
      if (visible) starts[i]?.();
    }
    select(0);
    inView(viewer, (v) => {
      visible = v;
      if (v) starts[active]?.(); else stops[active]?.();
    }, 0.25);
  });
}

type Nvda = { dates: string[]; series: Record<string, number[]> };

export function startChart(reduced: boolean) {
  const el = document.querySelector<HTMLElement>('[data-chart]');
  if (!el) return;
  const svg = el.querySelector('svg')!;
  const data = nvda as Nvda;
  const W = 640, H = 360, pl = 14, pr = 112, pt = 18, pb = 30;
  const keys = Object.keys(data.series);
  let lo = Infinity, hi = -Infinity;
  keys.forEach((k) => data.series[k].forEach((v) => { lo = Math.min(lo, v); hi = Math.max(hi, v); }));
  lo = Math.max(lo, -2.2);
  const n = data.series[keys[0]].length;
  const X = (i: number) => pl + (i / (n - 1)) * (W - pl - pr);
  const Y = (v: number) => pt + (1 - (Math.max(v, lo) - lo) / (hi - lo)) * (H - pt - pb);
  const path = (s: number[]) => s.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join('');

  const featured: Record<string, [string, string]> = {
    bh_target: ['buy & hold', 'f-hold'],
    bh_voltarget: ['vol-targeted hold · Sharpe 1.21', 'f-vol'],
    lgbm__voltarget: ['best ML (LightGBM) · 1.14', 'f-ml'],
  };
  let out = '';
  // gridlines at $1, $10, $100 (log equity: ln)
  [0, Math.log(10), Math.log(100)].forEach((g, i) => {
    if (g < lo || g > hi) return;
    out += `<line class="c-grid" x1="${pl}" x2="${W - pr}" y1="${Y(g)}" y2="${Y(g)}"/><text class="c-axis" x="${W - pr + 6}" y="${Y(g) + 4}">$${[1, 10, 100][i]}</text>`;
  });
  keys.filter((k) => !featured[k]).forEach((k, i) => {
    out += `<path class="c-line" style="--d:${(i % 20) * 30}ms" d="${path(data.series[k])}"/>`;
  });
  const labels: Array<{ y: number; text: string; cls: string }> = [];
  Object.entries(featured).forEach(([k, [label, cls]]) => {
    const s = data.series[k];
    if (!s) return;
    out += `<path class="c-line c-feat ${cls}" d="${path(s)}"/>`;
    labels.push({ y: Y(s[s.length - 1]), text: label, cls });
  });
  // keep end labels from colliding
  labels.sort((a, b) => a.y - b.y).forEach((l, i, arr) => { if (i && l.y - arr[i - 1].y < 24) l.y = arr[i - 1].y + 24; });
  labels.forEach((l) => (out += `<text class="c-label ${l.cls}" x="${W - pr + 6}" y="${l.y + 4}">${l.text}</text>`));
  out += `<text class="c-axis" x="${pl}" y="${H - 8}">${data.dates[0].slice(0, 4)}</text><text class="c-axis" x="${W - pr}" y="${H - 8}" text-anchor="end">${data.dates[1].slice(0, 4)}</text>`;
  svg.innerHTML = out;
  // wrap long featured labels onto the right gutter
  svg.querySelectorAll<SVGTextElement>('.c-label').forEach((t) => {
    const [a, b] = (t.textContent || '').split(' · ');
    if (b) t.innerHTML = `${a}<tspan class="c-sub" x="${W - pr + 6}" dy="11">${b}</tspan>`;
  });
  svg.querySelectorAll<SVGPathElement>('.c-line').forEach((p) => {
    const L = p.getTotalLength();
    p.style.strokeDasharray = `${L}`;
    p.style.strokeDashoffset = reduced ? '0' : `${L}`;
  });
  inView(el, (v) => { if (v) el.classList.add('is-drawn'); });
}

export function startMeter() {
  const m = document.querySelector<HTMLElement>('[data-meter]');
  if (!m) return;
  const people = m.querySelector('[data-people]')!;
  // 66 patients who had heart disease; 6 caught before, 43 after
  for (let i = 0; i < 66; i++) {
    const s = document.createElement('i');
    if (i < 6) s.className = 'p-a';
    else if (i < 43) s.className = 'p-b';
    s.style.setProperty('--i', String(i));
    people.appendChild(s);
  }
  inView(m, (v) => { if (v) m.classList.add('is-on'); });
}
