// Route topo for the canyon floor: the whole descent drawn side-on, like a
// climber's route diagram. Every checkpoint is a link back to its project.
import { CAMP_AT } from './scene';

export function startMap() {
  const host = document.getElementById('mapCamps');
  if (!host) return;
  const camps = Array.from(document.querySelectorAll<HTMLElement>('main [data-camp]'));
  const W = 1000, H = 420, x0 = 70, x1 = 930, yTop = 70, yBot = 360;
  const wallAt = (t: number) => ({ x: x0 + t * (x1 - x0), y: yTop + Math.pow(t, 0.92) * (yBot - yTop) });

  // cliff line: jagged, stepping down left to right
  let cliff = `M0 ${yTop}L${x0} ${yTop}`;
  for (let i = 1; i <= 80; i++) {
    const t = i / 80, p = wallAt(t);
    cliff += `L${(p.x + Math.sin(i * 2.3) * 4).toFixed(1)} ${(p.y + Math.sin(i * 1.7) * 3).toFixed(1)}`;
  }
  cliff += `L${W} ${yBot}`;
  let rope = '';
  for (let i = 0; i <= 80; i++) {
    const p = wallAt(i / 80);
    rope += `${i ? 'L' : 'M'}${(p.x - 14).toFixed(1)} ${(p.y - 8).toFixed(1)}`;
  }

  const pins = camps.map((c, i) => {
    const t = CAMP_AT[i] ?? 1;
    const p = wallAt(t);
    const floor = i === camps.length - 1;
    const up = i % 2 === 0;
    const ly = up ? p.y - 52 : p.y + 40;
    const label = floor ? 'Floor' : String(i + 1).padStart(2, '0');
    return `<a href="#${c.id}" class="rt-pin" aria-label="${floor ? 'Canyon floor' : `Checkpoint ${label}: ${c.dataset.camp}`}, minus ${c.dataset.elevM} metres">
      <line x1="${p.x - 14}" y1="${p.y - 8}" x2="${p.x - 14}" y2="${up ? ly + 10 : ly - 26}"/>
      <circle cx="${p.x - 14}" cy="${p.y - 8}" r="6"/>
      <text x="${p.x - 14}" y="${ly}" text-anchor="middle"><tspan class="rt-n">${label}</tspan><tspan x="${p.x - 14}" dy="16" class="rt-l">${floor ? 'Canyon floor' : c.dataset.camp}</tspan><tspan x="${p.x - 14}" dy="14" class="rt-d">−${c.dataset.elevM} m</tspan></text>
    </a>`;
  }).join('');

  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="rt" role="img" aria-label="Side view of the descent with every checkpoint">
    <path class="rt-rock" d="${cliff}L${W} ${H}L0 ${H}Z"/>
    <path class="rt-cliff" d="${cliff}"/>
    <path class="rt-rope" d="${rope}"/>
    ${pins}
  </svg>`;
}
