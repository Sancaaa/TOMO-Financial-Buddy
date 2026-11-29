# Web

React 18 + TypeScript + Vite, installable as a PWA. In production it is built
into the backend image and served by FastAPI from the same origin, so API
calls use relative paths.

```
src/
  main.tsx, App.tsx   entry and routes (/login, /, /riwayat, /catat, /rencana, /analitik, /pengaturan, /admin; /tambah and /kelola redirect)
  pages/              one file per screen
  components/         Layout (shell + nav), Sheet, TxList, SwipeRow, BudgetBar, Charts, Heatmap, Tomato (the logo), Icon, …
  lib/api.ts          fetch wrapper (session cookie, 401 listener), CSV download, login, logout
  lib/queries.ts      TanStack Query hooks for every endpoint
  lib/format.ts       rupiah and date formatting (tested)
  lib/swipe.ts        swipe gesture maths (tested)
  lib/colors.ts       category name -> colour slot (hex lives in tokens.css)
  lib/budget.ts       total-budget percentage and status (gap M10)
  lib/useDeleteTx.ts  delete a transaction with an undoable toast (D-43)
  lib/useMediaQuery.ts  layout switch for Beranda and Riwayat on mobile
  tokens.css          every design token (colour, radius, shadow, font, layout size)
  styles.css          shell and component styles; uses tokens only
public/brand/         the supplied logo (svg, png, app icon)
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
