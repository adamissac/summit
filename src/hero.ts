// Pinned hero: scrolling raises the flat contour map into a layered model,
// turns it slowly, then draws the route and the camps. Progress is eased
// toward the scroll position so the scene glides instead of jumping.
import { CAMP_AT, LAYERS, drawModel, project, type Model, type Pose } from './model';

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const ease = (x: number) => x * x * (3 - 2 * x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

type Camp = { id: string; name: string; elev: string };

export function poseFor(t: number, W: number, H: number): Pose {
  const narrow = W < 760;
  const r = ease(seg(t, 0.05, 0.44));
  const S0 = narrow ? Math.min(W * 0.86, H * 0.42) : Math.min(W * 0.46, H * 0.8);
  const S1 = narrow ? Math.min(W * 1.02, H * 0.6) : Math.min(W * 0.58, H * 0.98);
  const S = lerp(S0, S1, r);
  const sy = lerp(1, 0.47, r);
  const lift = r * S * 0.0138;
  const stack = LAYERS * lift;
  const cx = narrow ? W * 0.5 : lerp(W * 0.69, W * 0.5, r);
  const cy = narrow ? lerp(H * 0.7, H * 0.6, r) + stack * 0.3 : lerp(H * 0.5, H * 0.56, r) + stack * 0.3;
  const theta = lerp(-0.08, 0.42, ease(seg(t, 0.06, 0.96)));
  return { cx, cy, S, theta, sy, lift };
}

export function startHero(model: Model, camps: Camp[], reduced: boolean) {
  const hero = document.getElementById('hero')!;
  const canvas = document.getElementById('model') as HTMLCanvasElement;
  const pinsEl = document.getElementById('heroPins')!;
  const ctx = canvas.getContext('2d')!;
  const phaseA = hero.querySelector<HTMLElement>('[data-phase="a"]')!;
  const phaseB = hero.querySelector<HTMLElement>('[data-phase="b"]')!;
  const phaseC = hero.querySelector<HTMLElement>('[data-phase="c"]')!;

  let W = 0, H = 0, dpr = 1;
  let target = 0, shown = 0, raf = 0, active = true;

  const pins = camps.map((c, i) => {
    const el = document.createElement('div');
    el.className = 'hpin' + (i === camps.length - 1 ? ' hpin--summit' : '');
    el.innerHTML = `<span class="hpin__in"><b class="mono">${i === camps.length - 1 ? '▲' : String(i + 1).padStart(2, '0')}</b><span>${c.name}</span><em class="mono">${c.elev} m</em></span>`;
    pinsEl.appendChild(el);
    return el;
  });

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    render(shown);
  }

  function readTarget() {
    const rect = hero.getBoundingClientRect();
    const span = rect.height - window.innerHeight;
    target = span > 0 ? clamp(-rect.top / span) : 0;
    active = rect.bottom > 0 && rect.top < window.innerHeight;
  }

  function render(t: number) {
    const pose = poseFor(t, W, H);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const route = ease(seg(t, 0.52, 0.86));
    const reached = CAMP_AT.filter((p) => p <= route + 1e-4).length;
    drawModel(ctx, model, pose, dpr, route, reached);

    // overlay copy, crossfaded by phase
    const a = seg(t, 0.03, 0.15);
    phaseA.style.opacity = String(1 - a);
    phaseA.style.transform = `translateY(${(-a * 48).toFixed(1)}px)`;
    phaseA.style.visibility = a >= 1 ? 'hidden' : 'visible';
    const b = seg(t, 0.2, 0.28) * (1 - seg(t, 0.46, 0.54));
    phaseB.style.opacity = String(b);
    phaseB.style.transform = `translateY(${((1 - b) * 16).toFixed(1)}px)`;
    const c = seg(t, 0.86, 0.93);
    phaseC.style.opacity = String(c);
    phaseC.style.transform = `translateY(${((1 - c) * 16).toFixed(1)}px)`;
    phaseC.style.visibility = c <= 0 ? 'hidden' : 'visible';

    pins.forEach((el, i) => {
      const on = i < reached;
      el.classList.toggle('is-on', on);
      if (!on) return;
      const r = model.routeAt(CAMP_AT[i]);
      const q = project(pose, r.u, r.v, r.z);
      // labels alternate sides so neighbours on the switchbacks don't collide
      el.classList.toggle('hpin--left', i % 2 === 1);
      el.style.transform = `translate(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px)`;
    });
  }

  function tick() {
    raf = 0;
    const d = target - shown;
    shown = Math.abs(d) < 0.0005 ? target : shown + d * 0.12;
    render(shown);
    if (shown !== target) raf = requestAnimationFrame(tick);
  }
  const kick = () => {
    readTarget();
    if (!active) return;
    if (reduced) { shown = target; render(shown); return; }
    if (!raf) raf = requestAnimationFrame(tick);
  };

  window.addEventListener('scroll', kick, { passive: true });
  window.addEventListener('resize', () => { resize(); kick(); });
  readTarget();
  shown = target;
  resize();
}
