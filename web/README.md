# Web

React 18 + TypeScript + Vite, installable as a PWA. In production it is built
into the backend image and served by FastAPI from the same origin, so API
calls use relative paths.

```
src/
  main.tsx, App.tsx   entry and routes (/login, /, /riwayat, /tambah, /analitik, /kelola, /admin)
  pages/              one file per screen
  components/         Layout, Sheet, TxList, SwipeRow, BudgetBar, Charts, Heatmap, Tomato, Icon, …
  lib/api.ts          fetch wrapper, token, CSV download, login
  lib/queries.ts      TanStack Query hooks for every endpoint
  lib/format.ts       rupiah and date formatting (tested)
  lib/swipe.ts        swipe gesture maths (tested)
  styles.css          all design tokens and component styles
```

```powershell
npm install; npm run dev
```

```powershell
npm run build; npm run typecheck; npm run test
```

The dev server proxies API calls to `VITE_API_TARGET` (default
`http://localhost:8737`); some paths are missing from the proxy (gap O4).
More in [../docs/deploy.md](../docs/deploy.md); the look is described in
[../docs/design.md](../docs/design.md).
