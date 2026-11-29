import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

declare const process: { env: Record<string, string | undefined> };

// Dev: proxy prefix API ke backend (bind di 127.0.0.1:8737 lewat docker, atau uvicorn).
const apiTarget = process.env.VITE_API_TARGET || "http://localhost:8737";
const apiPrefixes = [
  "/auth",
  "/transactions",
  "/categories",
  "/accounts",
  "/receipts",
  "/analytics",
  "/budgets",
  "/goals",
  "/recurring",
  "/plan",
  "/notifications",
  "/export",
  "/admin",
  "/telegram",
  "/health",
];

export default defineConfig({
  server: {
    proxy: Object.fromEntries(
      apiPrefixes.map((p) => [p, { target: apiTarget, changeOrigin: true }]),
    ),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["brand/logo-tomo.svg", "brand/logo-tomo.png", "brand/app-icon.png"],
      manifest: {
        name: "TOMO — teman catat keuangan",
        short_name: "TOMO",
        description: "Finance tracker pribadi: quick-add, OCR struk, analitik.",
        theme_color: "#C93F35",
        background_color: "#F6ECDD",
        display: "standalone",
        start_url: "/",
        lang: "id",
        icons: [
          // The tile has rounded corners, so it is "any", not "maskable".
          // Proper 192/512 PNG icons are still missing (see "After the MVP").
          {
            src: "brand/app-icon.png",
            sizes: "600x600",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "brand/logo-tomo.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ],
      },
    }),
  ],
});
