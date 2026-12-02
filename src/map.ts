// Route topo for the canyon floor: the whole descent side-on, like a climber's
// route diagram, with a true depth axis. Every checkpoint links to its project.

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function startMap() {
  const host = document.getElementById('mapCamps');
  if (!host) return;
  const camps = Array.from(document.querySelectorAll<HTMLElement>('main [data-camp]'));
  const depthOf = (c: HTMLElement) => Number((c.dataset.elevM || '0').replace(/,/g, ''));
  const MAXD = 2029;
  const W = 1000, H = 470, x0 = 96, x1 = 950, yTop = 64, yBot = 400;
  const X = (t: number) => x0 + t * (x1 - x0);
  const at = (i: number) => (camps.length > 1 ? 0.05 + (i / (camps.length - 1)) * 0.95 : 0);
  const Y = (d: number) => yTop + (d / MAXD) * (yBot - yTop);

  // cliff: step down through each checkpoint with a little ledge at each one
  const pts: Array<[number, number]> = [[0, yTop], [x0 - 30, yTop]];
  camps.forEach((c, i) => {
    const t = at(i), d = depthOf(c);
    const prevT = i ? at(i - 1) : 0, prevD = i ? depthOf(camps[i - 1]) : 0;
    for (let q = 1; q <= 6; q++) {
      const f = q / 6;
      pts.push([X(prevT + (t - prevT) * f) + Math.sin(i * 7 + q * 2.3) * 3, Y(prevD + (d - prevD) * Math.pow(f, 1.4)) + Math.sin(q * 1.9 + i) * 2]);
    }
    pts.push([X(t) + 14, Y(d)]); // ledge
  });
  pts.push([W, yBot + 6]);
  const cliff = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  const rock = `${cliff}L${W} ${H}L0 ${H}Z`;
  // sediment bands inside the rock, following the cliff at increasing depth
  const bands = [18, 42, 74, 112].map((off, i) =>
    `<path class="rt-band" style="opacity:${(0.5 - i * 0.1).toFixed(2)}" d="${pts.map(([x, y], j) => `${j ? 'L' : 'M'}${x.toFixed(1)} ${(y + off).toFixed(1)}`).join('')}"/>`).join('');

  const grid = [0, 500, 1000, 1500, 2000].map((d) =>
    `<line class="rt-grid" x1="${x0 - 40}" x2="${W}" y1="${Y(d)}" y2="${Y(d)}"/><text class="rt-axis" x="${x0 - 48}" y="${Y(d) + 4}" text-anchor="end">${d ? `−${d.toLocaleString('en-US')}` : '0'} m</text>`).join('');

  const rope = camps.map((c, i) => `${i ? 'L' : 'M'}${X(at(i)).toFixed(1)} ${Y(depthOf(c)).toFixed(1)}`).join('');

  const pins = camps.map((c, i) => {
    const x = X(at(i)), y = Y(depthOf(c));
    const floor = i === camps.length - 1;
    const name = floor ? 'Canyon floor' : c.dataset.camp || '';
    const depth = `−${c.dataset.elevM} m`;
    const above = i % 2 === 0;
    const w = Math.max(name.length * 8 + 22, 92), h = 44;
    const cx = Math.min(Math.max(x - w / 2, 8), W - w - 8);
    const cy = above ? y - 34 - h : y + 34;
    const lead = above ? [y - 14, cy + h] : [y + 14, cy];
    return `<a href="#${c.id}" class="rt-pin${floor ? ' rt-pin--floor' : ''}" aria-label="${floor ? 'Canyon floor' : `Checkpoint ${i + 1}: ${esc(name)}`}, ${depth}">
      <line class="rt-lead" x1="${x}" y1="${lead[0]}" x2="${x}" y2="${lead[1]}"/>
      <rect class="rt-card" x="${cx}" y="${cy}" width="${w}" height="${h}" rx="8"/>
      <text class="rt-name" x="${cx + 11}" y="${cy + 19}">${esc(name)}</text>
      <text class="rt-depth" x="${cx + 11}" y="${cy + 35}">${depth}</text>
      <circle class="rt-dot" cx="${x}" cy="${y}" r="13"/>
      <text class="rt-num" x="${x}" y="${y + 4}" text-anchor="middle">${floor ? '▼' : String(i + 1).padStart(2, '0')}</text>
    </a>`;
  }).join('');

  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="rt" role="img" aria-label="Side view of the descent, every checkpoint at its depth">
    ${grid}
    <path class="rt-rock" d="${rock}"/>
    ${bands}
    <path class="rt-cliff" d="${cliff}"/>
    <path class="rt-rope" d="${rope}"/>
    ${pins}
  </svg>`;
}
