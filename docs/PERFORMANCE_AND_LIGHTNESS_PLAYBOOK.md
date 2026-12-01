# CompanyGen Performance & Lightness Playbook

> **Purpose:** Every safe, production-proven engineering optimization used by modern tech companies (Linear, Vercel, Shopify, Figma, Notion, WhatsApp Desktop) that makes **companygen-post-studio** lighter, faster, and cheaper to run **without breaking** existing features (Vitrine V4/CG1 compilation, `.ZIP` export, Electron desktop packaging, WhatsApp real/simulator flows, or BentoGrid UI).

---

## Breakage Guardrails (Read First — Do Not Break These)

Before applying any size or speed change, preserve these invariants observed in this repo:

1. **Keep V4/CG1 editorial storefront fonts intact for generated pages:** `package.json` bundles 9 `@fontsource/*` families (`inter`, `instrument-serif`, `jetbrains-mono`, `plus-jakarta-sans`, `syne`, `dm-sans`, `fraunces`, `playfair-display`, `bricolage-grotesque`) used across generated storefronts. Do **not** blindly uninstall a font family without first verifying it is unused inside `shared/formula-ir/**`, `server/**`, and `src/components/views/storefront/**`.
2. **Keep `server/**`, `shared/**`, and `src/config/supabase-public.json` accessible outside ASAR:** `desktop/main.mjs` relies on unpacked Node server modules (`package.json -> build.asarUnpack` / `extraResources`). Never move `server/**` inside a frontend-only bundle or break relative file paths used at runtime.
3. **Never weaken WhatsApp Anti-Ban timing or safe-mode guards for "speed":** Delays (`minReadDelayMs`, `maxReadDelayMs`, rate limits in `server/ai-sofia-local.mjs`) protect customer WhatsApp accounts from bans. Optimize LLM/DB latency, **not** anti-ban pacing.
4. **Never strip `.woff2`:** Keep `.woff2` everywhere; only legacy `.woff` is safe to eliminate.

---

## Tier 1 — Zero-Risk Wins (Immediate, Safe, Reversible)

### 1. Drop Legacy `.woff` Files (Keep Only `.woff2`)
- **Why it is safe:** Chromium / Electron (`electron@^39.2.4`) and 98%+ of modern desktop/mobile browsers natively decode `.woff2`, which is ~30% smaller than `.woff`.
- **Current state:** `vite build` currently emits both `.woff` and `.woff2` for every font family in `dist/assets/`.
- **Safe action:** Configure Vite / Rollup `assetFileNames` or font CSS imports / post-build pruning so only `.woff2` is emitted in `dist/assets/` (never `.woff`), saving several hundred KB–MB+ across the web bundle and Windows `.exe` installer with zero visual change.

### 2. Move Build-Only Type Packages Out of Runtime `dependencies`
- **Current state:** In `package.json`, `@types/qrcode` (`^1.5.6`) is listed under `dependencies` instead of `devDependencies`.
- **Safe action:** Move `@types/*` packages to `devDependencies` so `electron-builder` does not pack TypeScript header definitions into production `node_modules`.

### 3. Client-Side Image Compression Before Upload (`WebP` Resize)
- **Why it is safe:** Storefront cards and hero slots do not benefit from raw 4–12 MB phone camera PNG/JPEG files. Resizing uploaded product/logo images client-side (`<canvas>` / `OffscreenCanvas` to max `1200px` width, `image/webp` at quality `0.82`) **before** storing or sending to `/api/profile`:
  - Shrinks a ~4 MB photo down to ~60–90 KB (`~45–65x` smaller).
  - Speeds up JSON saves, `localStorage`/drafts, and `.ZIP` public exports automatically without touching rendering templates.

### 4. CSS `content-visibility: auto` on Long Catalog & Ledger Lists
- **Why it is safe:** Pure CSS optimization (`src/styles/index.css` already defines `.cg-cv-auto`). Applying `content-visibility: auto; contain-intrinsic-size: auto 220px;` to long catalog card grids, Quick Replies lists, and Credit Ledger rows skips offscreen layout/paint cost on low-RAM Windows PCs with zero JS changes.

### 5. Pause Background Work When Tab / Window Is Hidden
- **Why it is safe:** Using `document.visibilityState === 'visible'` inside polling hooks (such as credit checks, notification polling, and status refreshers — already patterned cleanly via `useVisibilityAwareInterval.ts`) avoids wasted CPU, disk I/O, and network polls while the user is minimized or in another app.

### 6. Minify JSON Context Sent to LLMs (Zero Functional Change)
- **Why it is safe:** Sending compact `JSON.stringify(payload)` without pretty indentation and omitting empty/null fields (`description: ""`, `imageUrl: ""`) cuts **15–25% of input tokens** and speeds up GLM time-to-first-token without altering prompt semantics.

### 7. HTTP `ETag` + Long-Lived Immutable Asset Caching
- **Why it is safe:**
  - Serve hashed Vite assets (`dist/assets/*-[hash].*`) with `Cache-Control: public, max-age=31536000, immutable`.
  - Serve public storefront routes (`?view=store`) with gzip/brotli compression and `ETag` revalidation so repeat customer visits load in `<50 ms`.

---

## Tier 2 — Safe Structural Upgrades (Verify with `npm run build` + Smoke Check)

### 8. Load Framer Motion with `<LazyMotion features={domAnimation}>` (or Native CSS for Simple Modals)
- **Current state:** `vendor-motion` compiles to `143.92 kB` (`48.62 kB` gzip). Plus `package.json` also lists `gsap`, `@formkit/auto-animate`, and `tw-animate-css`.
- **Safe action:**
  - Wrap the app root in `<LazyMotion features={domAnimation}>` and switch `motion` imports to `m` across components (~40–50% smaller motion chunk with identical visual springs/120ms transitions).
  - For new modals or hover transitions (like the `0.4s` BentoGrid hover and `120ms` transform-origin transitions), prefer native Tailwind/CSS transitions (`0 kB` JS overhead).

### 9. Standardize on a Single Icon Pack Over Time
- **Current state:** Both `lucide-react` (`vendor-icons`, `46.85 kB`) and `@phosphor-icons/react` (`vendor-phosphor`, `51.11 kB`) are bundled (~`98 kB` total just for icons).
- **Safe action:** When updating modals or panels (`WhatsappFlowCenterModal.tsx`, `WhatsappFakeChatSimulator.tsx`), gradually swap remaining Phosphor icons to Lucide equivalents. Once zero Phosphor imports remain, remove `@phosphor-icons/react` cleanly (`-51 kB` JS).

### 10. Move Heavy Media Out of JSON Blobs (`studio.json` / `localStorage`)
- **Why it helps:** Storing base64 data URLs inline inside profile JSON makes every profile load/save transfer megabytes synchronously and risks hitting the ~5 MB `localStorage` quota.
- **Safe incremental migration:**
  - Store uploaded images once on disk as content-addressed SHA-256 files (`/api/media/<sha256>.webp`), keeping backward compatibility for any existing `data:image/...` strings already saved in older profiles.
  - Use **IndexedDB** (async, non-blocking) instead of synchronous `localStorage` for large storefront HTML/draft caches.

### 11. Lazy-Load Heavy Feature Packs Strict-On-Demand
- **Current state:** Vite outputs `AtomicSectionRenderers` (`141.08 kB`), `ReferenceComponentsPack` (`134.87 kB`), `AdminConsoleView` (`91.21 kB`), and `OnboardingIgnitionView` (`83.02 kB`).
- **Safe action:**
  - Keep `React.lazy(...)` boundaries strict so Login, Settings, and WhatsApp never fetch storefront editor/synthesis component packs unless opened.
  - Add **prefetch-on-hover** (`onMouseEnter` / `onFocus`) on top nav items so clicking feels instant without paying upfront boot cost.

### 12. Prune Dead Code Left by Removed Features
- **Current state:** The `Pedidos` screen (`OrdersKanbanView`) was removed from `App.tsx`, `Sidebar.tsx`, `FloatingTopPill.tsx`, `Topbar.tsx`, and `CommandPaletteModal.tsx`, eliminating the `orders` chunk from the Vite output.
- **Safe action:** Once confirmed no external routes/tests need `src/components/views/orders/*`, remove unused client view files so `tsc -b` typechecking and IDE tooling run noticeably faster. (Keep any shared server/schema files only if tests or public checkout depend on them.)

---

## Tier 3 — AI Latency, Desktop Installer & Engineering Guardrails

### 13. Tiered 0-Token Routing Before Calling Cloud Models
- **Pattern already active in `server/ai-global-agent.mjs` & `server/ai-sofia-local.mjs`:**
  - **Tier 0 (0 tokens, `<5 ms`):** Deterministic handlers resolve navigation scripts, theme switches, store readiness diagnostics, Pix key replies, store hours/address, and quick-reply triggers locally.
  - **Tier 1 (Small context):** Short trimmed history (`slice(-4)` turns, max 160 chars) + compact catalog subset (`4–12` items) for WhatsApp Q&A and Vision.
  - **Tier 2 (Heavy generation):** Full multi-page storefront synthesis only when building or expanding pages.
- **Additional safe step:** Add **SSE progress streaming** for multi-page storefront generation and batch 30-message WhatsApp compilation so perceived wait time drops sharply.

### 14. Pre-Compile Public Storefront HTML on Publish
- **Why it is safe:** When a merchant publishes or saves their vitrine, write the final sanitized public HTML artifact once on disk/storage rather than re-assembling HTML dynamically on every customer page view (`0 ms` template CPU per visitor).

### 15. Audit Electron ASAR & `extraResources` Overlap (`package.json`)
- **Current state:** `package.json` includes `dist/**/*`, `server/**/*`, `shared/**/*`, and `src/config/**/*` in `asarUnpack` **and** `extraResources` **and** `files`.
- **Safe verification checklist before optimizing:** Trace `desktop/main.mjs` path resolution (`process.resourcesPath` vs `__dirname`) first; if paths read from `extraResources`, exclude duplicate copies from `asar` to avoid packing the exact same bytes twice in `.exe` installers.

### 16. Add Bundle Size Budgets & Low-Spec Telemetry Checks
- Run a treemap audit safely without runtime changes using `npx vite-bundle-visualizer` (or `rollup-plugin-visualizer` as a `devDependency` only).
- Track 3 non-negotiable budgets in preflight/CI:
  1. Initial entry JS (`index-*.js`) stays `< 200 kB` raw / `< 60 kB` gzip.
  2. Never introduce a blocking font/media asset > `150 kB` on the Login route.
  3. Test weekly under Chromium **4x CPU slowdown + Slow 3G** (matching entry-level Windows merchant PCs where the app runs in PC Leve mode).
