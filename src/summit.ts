// Summit overview: the finished model, every camp plotted and linked.
import { CAMP_AT, drawModel, project, type Model } from './model';
import { poseFor } from './hero';

export function startSummit(model: Model) {
  const canvas = document.getElementById('summitModel') as HTMLCanvasElement;
  const list = document.getElementById('summitPins')!;
  const ctx = canvas.getContext('2d')!;
  const camps = Array.from(document.querySelectorAll<HTMLElement>('main [data-camp]'));

  function draw() {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const pose = poseFor(1, W, H);
    // fit the final pose into this box
    pose.S = Math.min(W * (W < 600 ? 1 : 0.7), H * 1.25); pose.lift = pose.S * 0.0138;
    pose.cx = W * 0.5; pose.cy = H * 0.52 + 22 * pose.lift * 0.42;
    drawModel(ctx, model, pose, dpr, 1, CAMP_AT.length);
    list.innerHTML = '';
    camps.forEach((c, i) => {
      const r = model.routeAt(CAMP_AT[i]);
      const q = project(pose, r.u, r.v, r.z);
      const summit = c.id === 'summit';
      const li = document.createElement('li');
      li.innerHTML = `<a class="pin${summit ? ' pin--summit' : ''}${i % 2 ? ' pin--flip' : ''}" href="#${c.id}" style="left:${q.x.toFixed(1)}px;top:${q.y.toFixed(1)}px"><span class="pin__n mono">${summit ? '▲' : String(i + 1).padStart(2, '0')}</span><span class="pin__l">${c.dataset.camp}<em class="mono">${c.dataset.elevM} m</em></span></a>`;
      list.appendChild(li);
    });
  }
  let t = 0;
  new ResizeObserver(() => { clearTimeout(t); t = window.setTimeout(draw, 80); }).observe(canvas);
}
