import '@fontsource-variable/bricolage-grotesque/standard.css';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './style.css';
import { startPaper } from './topo';
import { buildModel } from './model';
import { startHero } from './hero';
import { startNav } from './nav';
import { startSummit } from './summit';
import { startViewers, startChart, startMeter } from './media';

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.classList.add('js');
if (reduced) document.documentElement.classList.add('reduced');

startPaper(document.getElementById('paper') as HTMLCanvasElement);
const model = buildModel();
const camps = Array.from(document.querySelectorAll<HTMLElement>('main [data-camp]')).map((c) => ({
  id: c.id, name: c.dataset.camp || '', elev: c.dataset.elevM || '',
}));
startHero(model, camps, reduced);
startSummit(model);
startNav(reduced);
startViewers(reduced);
startChart(reduced);
startMeter();

// sections settle in as you reach them
const io = new IntersectionObserver((es) => es.forEach((e) => {
  if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
}), { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
document.querySelectorAll('.camp, .waypoint, .register section, .panorama').forEach((el) => io.observe(el));

document.getElementById('printCv')?.addEventListener('click', () => window.print());
requestAnimationFrame(() => document.body.classList.add('is-ready'));
