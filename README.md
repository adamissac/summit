# adamissac — the route so far

Personal site of Adam Issac (CS + Math, Georgia Tech). It is laid out as a climb:
each project is a camp on the trail, and the summit is the overview (education,
experience, skills, contact, printable résumé).

- Topographic background drawn live with marching squares over seeded simplex
  noise. Your cursor raises a peak in the terrain.
- A climber walks an SVG trail threaded through every camp as you scroll; the
  altimeter and the elevation-profile mini-nav follow along. Summit: 2,029 m.
- Project previews are real: live-site captures, trailer loops, and the NVDA
  backtest chart redrawn from the project's own results.
- Keys: `j` / `k` move between camps. Respects `prefers-reduced-motion`.
  "Print résumé" prints a plain CV via the print stylesheet.

## Run

```bash
npm install
npm run dev
```

`npm run build` outputs a static site to `dist/`. Vanilla TypeScript + Vite; the
only runtime dependency is `simplex-noise`.
