// The trail: an SVG path threaded through every camp marker, a climber that
// walks it as you scroll, the altimeter, and the elevation-profile mini-nav.

const SUMMIT_M = 2029; // class of 2029

type Pt = { x: number; y: number };
type Sample = { len: number; x: number; y: number };

/** Hiking-profile shape: climbs overall, with small dips. 0..1 in, 0..1 out. */
export function profile(p: number) {
  const v = 0.04 + 0.9 * Math.pow(p, 1.12) + 0.035 * Math.sin(p * 21) * (1 - p) + 0.02 * Math.sin(p * 47 + 1) * (1 - p);
  return Math.min(1, Math.max(0, v));
}
const P0 = profile(0), P1 = profile(1);
export const elevationAt = (p: number) => (p >= 0.995 ? SUMMIT_M : Math.max(0, Math.round(((profile(p) - P0) / (P1 - P0)) * SUMMIT_M)));
const fmt = (n: number) => n.toLocaleString('en-US');

function smoothPath(pts: Pt[]) {
  // Catmull-Rom to cubic Bézier
  let d = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const k = 0.18;
    const c1 = { x: p1.x + (p2.x - p0.x) * k, y: p1.y + (p2.y - p0.y) * k };
    const c2 = { x: p2.x - (p3.x - p1.x) * k, y: p2.y - (p3.y - p1.y) * k };
    d += ` C${c1.x.toFixed(1)} ${c1.y.toFixed(1)} ${c2.x.toFixed(1)} ${c2.y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function startRoute(opts: { reduced: boolean; onProgress: (scrollY: number, p: number) => void }) {
  const main = document.getElementById('route')!;
  const svg = document.getElementById('trail') as unknown as SVGSVGElement;
  const ahead = svg.querySelector('.trail__ahead') as SVGPathElement;
  const done = svg.querySelector('.trail__done') as SVGPathElement;
  const climber = document.getElementById('climber') as unknown as SVGGElement;
  const alti = document.getElementById('alti')!;
  const profSvg = document.getElementById('profile') as unknown as SVGSVGElement;
  const ticks = document.getElementById('profileTicks')!;
  const profName = document.getElementById('profileName')!;

  const camps = Array.from(document.querySelectorAll<HTMLElement>('[data-camp]'));
  let samples: Sample[] = [];
  let total = 1;
  let campLens: number[] = [];
  let lastLen = 0, facing = 1, walkTimer = 0;

  function rel(el: Element): Pt {
    const r = el.getBoundingClientRect(), m = main.getBoundingClientRect();
    return { x: r.left + r.width / 2 - m.left, y: r.top + r.height / 2 - m.top };
  }

  function build() {
    const W = main.clientWidth, H = main.scrollHeight;
    svg.setAttribute('width', String(W));
    svg.setAttribute('height', String(H));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const narrow = W < 900;

    const pts: Pt[] = [];
    const push = (p: Pt) => pts.push(p);
    push(rel(document.querySelector('[data-trailhead]')!));
    const stops = main.querySelectorAll<HTMLElement>('[data-waypoint], [data-camp]');
    stops.forEach((el) => {
      const marker = el.matches('[data-waypoint]') ? el.querySelector('.waypoint__dot')! : el.querySelector('[data-marker]')!;
      const m = rel(marker);
      // approach along the margin, then switch back across
      const prev = pts[pts.length - 1];
      if (!narrow && Math.abs(prev.x - m.x) > 40) {
        const midY = prev.y + (m.y - prev.y) * 0.55;
        push({ x: prev.x + (m.x - prev.x) * 0.15, y: midY - 30 });
        push({ x: prev.x + (m.x - prev.x) * 0.85, y: midY + 30 });
      }
      push(m);
      if (el.matches('[data-camp]') && el.dataset.side !== 'c') {
        // walk down the camp's margin; small wobble so it reads hand-drawn
        const r = el.getBoundingClientRect();
        const bottom = m.y + r.height - 40;
        const n = Math.max(1, Math.round((bottom - m.y) / 160));
        for (let i = 1; i <= n; i++) {
          const y = m.y + ((bottom - m.y) * i) / n;
          push({ x: m.x + Math.sin(i * 1.7 + m.y * 0.01) * (narrow ? 4 : 12), y });
        }
      }
    });

    const d = smoothPath(pts);
    ahead.setAttribute('d', d);
    done.setAttribute('d', d);
    const t = ahead.getTotalLength();
    if (!t) return; // trail not rendered (e.g. print layout): keep last values
    total = t;
    samples = [];
    let maxY = -Infinity;
    for (let l = 0; l <= total; l += 4) {
      const p = ahead.getPointAtLength(l);
      maxY = Math.max(maxY, p.y); // monotone y so lookup by scroll is stable
      samples.push({ len: l, x: p.x, y: maxY });
    }
    done.style.strokeDasharray = `${total} ${total}`;

    campLens = camps.map((c) => lenAtY(rel(c.querySelector('[data-marker]')!).y));
    camps.forEach((c, i) => {
      const e = elevationAt(campLens[i] / total);
      c.querySelectorAll('[data-elev]').forEach((s) => (s.textContent = `${fmt(e)} m`));
    });
    buildProfile();
    buildHero();
    update(true);
  }

  function lenAtY(y: number) {
    let lo = 0, hi = samples.length - 1;
    if (!samples.length) return 0;
    if (y <= samples[0].y) return 0;
    if (y >= samples[hi].y) return samples[hi].len;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (samples[mid].y < y) lo = mid; else hi = mid;
    }
    const a = samples[lo], b = samples[hi];
    const f = b.y === a.y ? 0 : (y - a.y) / (b.y - a.y);
    return a.len + (b.len - a.len) * f;
  }

  function buildProfile() {
    const N = 120;
    let line = '';
    for (let i = 0; i <= N; i++) {
      const p = i / N;
      const x = p * 300, y = 60 - (profile(p) / P1) * 52;
      line += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    profSvg.innerHTML = `<path class="prof__fill" d="${line}L300 64L0 64Z"/><path class="prof__line" d="${line}"/><path class="prof__done" d="${line}"/><circle class="prof__dot" r="3.2" cx="0" cy="60"/>`;
    ticks.innerHTML = '';
    camps.forEach((c, i) => {
      const p = campLens[i] / total;
      const b = document.createElement('a');
      b.href = `#${c.id}`;
      b.className = 'tick';
      b.style.left = `${p * 100}%`;
      b.style.top = `${((60 - (profile(p) / P1) * 52) / 64) * 100}%`;
      const label = c.id === 'summit' ? 'Summit' : `Camp ${String(i + 1).padStart(2, '0')}`;
      b.setAttribute('aria-label', `${label}: ${c.dataset.camp}, ${fmt(elevationAt(p))} metres`);
      b.innerHTML = `<span class="tick__tip mono">${label} · ${c.dataset.camp}</span>`;
      ticks.appendChild(b);
    });
  }

  function buildHero() {
    const svgH = document.getElementById('heroMtn');
    if (!svgH) return;
    const W = 640, top = 70, foot = 380, sx = 0.8;
    const yAt = (p: number) => foot - ((profile(p) - P0) / (P1 - P0)) * (foot - top);
    const N = 140;
    let ridge = `M0 ${foot}`;
    for (let i = 0; i <= N; i++) { const p = i / N; ridge += `L${(p * W * sx).toFixed(1)} ${yAt(p).toFixed(1)}`; }
    // the far side drops away steeply
    for (let i = 1; i <= 30; i++) {
      const f = i / 30;
      ridge += `L${(W * sx + f * W * (1 - sx)).toFixed(1)} ${(top + Math.pow(f, 0.7) * (foot - top) * 0.92 + Math.sin(f * 17) * 6).toFixed(1)}`;
    }
    ridge += `L${W} ${foot}Z`;
    let far = `M0 ${foot}`;
    for (let i = 0; i <= 60; i++) { const f = i / 60; far += `L${(f * W).toFixed(1)} ${(foot - 140 - Math.sin(f * 5.2 + 1) * 40 - Math.sin(f * 13) * 12 - f * 60).toFixed(1)}`; }
    far += `L${W} ${foot}Z`;
    let strata = '';
    for (let y = top - 4; y < foot; y += 7) strata += `M0 ${y}H${W}`;
    let pins = '';
    camps.forEach((c, i) => {
      const p = campLens[i] / total;
      const x = p * W * sx, y = yAt(p);
      const summit = c.id === 'summit';
      const up = i % 2 === 0 ? 1 : 0;
      const ly = up ? y - 34 : y - 22;
      const label = summit ? 'Summit' : String(i + 1).padStart(2, '0');
      pins += `<a href="#${c.id}" class="hm-pin${summit ? ' hm-pin--top' : ''}"><line x1="${x}" y1="${y - 5}" x2="${x}" y2="${ly + 4}"/><circle cx="${x}" cy="${y}" r="3.4"/><text x="${x}" y="${ly}" text-anchor="middle"><tspan class="hm-n">${label}</tspan>${summit ? '' : `<tspan x="${x}" dy="-11" class="hm-l">${c.dataset.camp}</tspan>`}</text></a>`;
    });
    svgH.innerHTML = `<defs><clipPath id="hmClip"><path d="${ridge}"/></clipPath></defs>
      <path class="hm-far" d="${far}"/>
      <path class="hm-body" d="${ridge}"/>
      <path class="hm-strata" d="${strata}" clip-path="url(#hmClip)"/>
      <path class="hm-ridge" d="${ridge.replace(/L640 380Z$/, '')}"/>
      <path class="hm-route" d="${(() => { let d = ''; for (let i = 0; i <= N; i++) { const p = i / N; d += `${i ? 'L' : 'M'}${(p * W * sx).toFixed(1)} ${(yAt(p) - 3).toFixed(1)}`; } return d; })()}"/>
      ${pins}`;
  }

  function update(force = false) {
    const m = main.getBoundingClientRect();
    const target = window.innerHeight * 0.52 - m.top;
    const len = lenAtY(target);
    if (!force && Math.abs(len - lastLen) < 0.5) return;
    const pt = ahead.getPointAtLength(len);
    const ahead2 = ahead.getPointAtLength(Math.min(total, len + 6));
    const dx = ahead2.x - pt.x;
    if (Math.abs(dx) > 1.2) facing = dx >= 0 ? 1 : -1;
    climber.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)}) scale(${facing} 1)`);
    done.style.strokeDashoffset = String(total - len);
    if (!force && !opts.reduced) {
      climber.classList.add('is-walking');
      clearTimeout(walkTimer);
      walkTimer = window.setTimeout(() => climber.classList.remove('is-walking'), 180);
    }
    lastLen = len;

    const p = total ? len / total : 0;
    alti.textContent = fmt(elevationAt(p));
    const dot = profSvg.querySelector('.prof__dot');
    if (dot) {
      dot.setAttribute('cx', (p * 300).toFixed(1));
      dot.setAttribute('cy', (60 - (profile(p) / P1) * 52).toFixed(1));
    }
    const pd = profSvg.querySelector('.prof__done') as SVGPathElement | null;
    if (pd) pd.style.clipPath = `inset(0 ${((1 - p) * 100).toFixed(2)}% 0 0)`;

    let current = -1;
    camps.forEach((c, i) => {
      const reached = len >= campLens[i] - 2;
      c.classList.toggle('is-reached', reached);
      if (reached) current = i;
    });
    Array.from(ticks.children).forEach((t, i) => t.classList.toggle('is-reached', i <= current));
    profName.textContent = current < 0 ? 'Base camp' : camps[current].id === 'summit' ? 'Summit' : `Camp ${String(current + 1).padStart(2, '0')} · ${camps[current].dataset.camp}`;
    document.body.classList.toggle('is-climbing', window.scrollY > window.innerHeight * 0.6);
    opts.onProgress(window.scrollY, p);
  }

  // keyboard: j / k between camps
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key !== 'j' && e.key !== 'k') return;
    const y = window.scrollY + 8;
    const tops = camps.map((c) => c.getBoundingClientRect().top + window.scrollY - 80);
    const next = e.key === 'j' ? tops.findIndex((t) => t > y) : tops.map((t, i) => [t, i]).filter(([t]) => t < y - 20).pop()?.[1] ?? -1;
    if (next >= 0) window.scrollTo({ top: tops[next], behavior: opts.reduced ? 'auto' : 'smooth' });
    else if (e.key === 'k') window.scrollTo({ top: 0, behavior: opts.reduced ? 'auto' : 'smooth' });
  });

  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { ticking = false; update(); });
  }, { passive: true });

  let rt = 0;
  const rebuild = () => { clearTimeout(rt); rt = window.setTimeout(build, 120); };
  window.addEventListener('resize', rebuild);
  new ResizeObserver(rebuild).observe(main);
  document.fonts?.ready.then(build);
  build();
  return { campLens: () => campLens.map((l) => l / total) };
}
