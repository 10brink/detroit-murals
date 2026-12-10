# Mural Map — FORNICK.md

## What This Is

An interactive map of Detroit's street murals. Open the webpage and 550+ murals appear as circular photo thumbnails across the city — if you're near Detroit (within 40 km of approved murals) and allow location access, the map automatically flies to your location and zooms so nearby murals fit in view; otherwise it stays centered on Detroit. You can also tap the Mapbox locate control to track yourself while walking around, search visually by style or subject (like `"floral portrait"` or `"neon bird"`), filter by auto-generated style pills, click any mural to open its full-size lightbox and browse **Visually Similar** murals across Detroit, share a direct link with a rich image preview, flag removed murals, or submit new murals you discover — drop a pin (or upload a phone photo with GPS), let the app auto-fill the street address and neighborhood, and submit it to the admin moderation queue.

## The Big Picture (Architecture)

Think of it like a sandwich with a built-in art critic sitting in the middle:

1. **The bread on top (Browser / SvelteKit UI)** — A fullscreen Mapbox GL JS map with custom circular photo markers, mobile bottom sheets, shareable URLs (`?mural=`, `?tag=`, `?q=`), and direct photo uploads to Cloudinary.
2. **The filling (SvelteKit Server Routes + In-Process ONNX ML)** — API routes that translate HTTP requests into PostGIS/pgvector SQL queries, enforce per-IP rate limits, verify stateless admin cookies, and run quantized SigLIP + DINOv2 vision models right inside Node.js.
3. **The bread on the bottom (Neon PostgreSQL + PostGIS + pgvector)** — Stores every mural's geographic point (GIST spatial index), 768-dim SigLIP + 384-dim DINOv2 embeddings (HNSW vector indexes), and auto-generated style tags (GIN index).

## Codebase Structure

```
murals/
├── src/
│   ├── hooks.server.js                  ← Per-IP rate limiting (writes + ML routes) & 10KB payload guard
│   ├── routes/
│   │   ├── +layout.svelte               ← Global Tailwind CSS import
│   │   ├── +page.server.js              ← SSR preload for ?mural=, ?tag=, ?q= & Open Graph previews
│   │   ├── +page.svelte                 ← Main orchestrator: map lifecycle, URL sync, search, submit, lightbox
│   │   └── api/
│   │       ├── health/+server.js        ← GET liveness & DB connectivity check (UptimeRobot / deploy check)
│   │       ├── login/+server.js         ← GET auth status + POST admin login (timingSafeEqual)
│   │       ├── logout/+server.js        ← POST clear admin session cookie
│   │       ├── tags/+server.js          ← GET auto-generated style tags with approved counts
│   │       ├── areas/+server.js         ← GET approved neighborhoods with mural counts
│   │       ├── neighborhoods/+server.js ← GET GeoJSON boundary polygons (PostGIS convex hulls)
│   │       └── murals/
│   │           ├── +server.js           ← GET (bbox/neighborhood/tag/status) + POST (flag as removed)
│   │           ├── nearby/+server.js    ← GET nearest approved mural check within radius of user coords
│   │           ├── [id]/+server.js      ← GET single mural by ID for deep-linking
│   │           ├── [id]/similar/+server.js ← GET visually similar murals via SigLIP + pgvector
│   │           ├── search/+server.js    ← GET multimodal text-to-image visual search
│   │           ├── screen/+server.js    ← POST pre-submit DINOv2 duplicate + SigLIP spam check
│   │           ├── submit/+server.js    ← POST new pending mural with screening, embeddings & neighborhood
│   │           └── edit/+server.js      ← POST admin-only metadata & approve/reject updates
│   ├── lib/
│   │   ├── map-markers.js               ← Mapbox cluster source + HTML photo/cluster markers
│   │   ├── MapControls.svelte           ← Desktop search/filter bar, mobile bars & overflow menu
│   │   ├── MuralLightbox.svelte         ← Desktop overlay + mobile bottom sheet, Share button, similar strip
│   │   ├── SubmitPanel.svelte           ← Submit form with live screening banners & reverse-geocoded inputs
│   │   ├── PendingPanel.svelte          ← Admin moderation sidebar with duplicate side-by-side previews
│   │   ├── AdminLoginModal.svelte       ← Accessible admin password modal
│   │   ├── BottomSheet.svelte           ← Touch-driven bottom sheet (mobile UI primitive)
│   │   ├── vision.js                    ← Lazy-loaded ONNX SigLIP + DINOv2 inference with concurrency queue
│   │   ├── vision-config.js             ← Tag taxonomy, baselines, prompts, thresholds & pgvector helpers
│   │   ├── vision-cache.js              ← 15-min cache avoiding double inference between /screen & /submit
│   │   ├── geocoding.js                 ← Mapbox Geocoding v6 reverse geocode helper (address & neighborhood)
│   │   ├── user-location.js             ← Auto-orient on load: nearby query parsing, zoom sizing & fallback
│   │   ├── url-state.js                 ← ?mural=, ?tag=, ?q= URL sync & Open Graph metadata builder
│   │   ├── rate-limit.js                ← Bounded per-IP rate limiter, TTL set, and async concurrency queue
│   │   ├── auth.js / session.js         ← Stateless HMAC-SHA256 admin cookie auth & password verification
│   │   ├── cloudinary.js                ← Responsive Cloudinary URL transform helper
│   │   ├── db.js / public-queries.js    ← pg.Pool connection & approved-only public SQL helpers
│   │   ├── flagging.js / validate.js    ← Client flag state helper & server input validation
│   ├── app.html                         ← HTML shell (viewport-fit=cover for iOS notch)
│   └── app.css                          ← Tailwind v4 import + safe-area & mobile Mapbox control offsets
├── .github/workflows/deploy.yml         ← GitHub Actions CI (`npm test`) & SSH auto-deploy on push to `main`
├── migrations/                          ← Numbered SQL migrations (001–004)
├── scripts/                             ← Migration runner, backfill-embeddings, deploy.sh, seeders
├── deploy/nginx.conf                    ← Production Nginx reverse proxy template (Certbot-ready)
├── ecosystem.config.cjs                 ← PM2 config (prod + staging, proxy headers, persistent model cache)
├── tests/                               ← Native Node test suite (`npm test`, 33 tests)
└── .env.example / .env.staging.example  ← Required & recommended environment variables
```

## Technologies & Why

| Tech | Why |
|------|-----|
| **SvelteKit 2 + Svelte 5** | Fast SSR + API routes in one repo. Runes (`$state`, `$derived`, `$effect`) keep UI state clean. |
| **adapter-node + PM2** | Outputs a standalone Node.js server (`build/index.js`) managed by `ecosystem.config.cjs`. |
| **Tailwind CSS v4** | Utility classes with zero separate config file via the Vite plugin. |
| **Mapbox GL JS v3 + Geocoding v6** | Smooth vector map, GeoJSON clustering, built-in "Near me" geolocation, and reverse geocoding with the same token. |
| **Neon PostgreSQL + PostGIS + pgvector** | Spatial bounding-box queries (`&& ST_MakeEnvelope`), GPS distance (`ST_Distance`), and vector similarity (`<=>`) in one managed database. |
| **pg (raw SQL)** | Direct parameterized SQL — no ORM fighting PostGIS or pgvector types. |
| **@huggingface/transformers (ONNX)** | Runs quantized SigLIP + DINOv2 directly inside Node.js — zero paid vision APIs or extra servers. |
| **Cloudinary** | Direct browser uploads (unsigned preset) plus on-the-fly resizing (`w_192`, `w_800`, `w_1200`, `f_auto`, `q_auto`). |

## Key Decisions & Rationale

### Why raw SQL instead of an ORM?
PostGIS (`ST_MakeEnvelope`, `ST_Distance`, `ST_ConvexHull`) and `pgvector` (`<=>` cosine distance with HNSW indexes) are PostgreSQL extensions that mainstream JS ORMs don't model well. Parameterized SQL via `pg` keeps spatial + vector queries concise and fast.

### Why circular HTML markers instead of Mapbox symbol layers?
Mapbox native symbol layers don't support arbitrary circular image crops with borders and hover/flagged states. HTML markers via `mapboxgl.Marker` let us use real `<img>` tags with `border-radius: 50%` and Cloudinary responsive widths (`w_192` on mobile, `w_288` on desktop, `w_96`/`w_144` for clusters). Because `getClusterLeaves` is async, `src/lib/map-markers.js` tracks a `clusterRenderSeq` counter so fast pans/zooms never let stale callbacks mount orphaned markers.

### Why stateless admin cookies instead of a sessions table or user accounts?
Public browsing, searching, flagging, and submitting stay frictionless without signups. Only moderation (approving/rejecting pending submissions and editing mural metadata) needs protection, so an HMAC-SHA256 signed `HttpOnly` cookie (`src/lib/session.js`) gives restart-proof admin auth with zero extra DB tables. The `secure` flag adapts automatically to HTTPS vs local HTTP dev via `x-forwarded-proto`.

### Why serialize ONNX inference & persist `.vision-cache`?
Running SigLIP and DINOv2 inside a single Node process on a small DigitalOcean droplet is great for cost and simplicity, but two pitfalls bite in production:
1. **Memory spikes:** Concurrent searches/uploads allocating ONNX tensors in parallel can OOM a 1–2 GB droplet. A lightweight concurrency queue (`VISION_MAX_CONCURRENCY=1`) serializes forward passes while still allowing image fetches and normal map queries to run concurrently.
2. **Cache wipes on deploy:** `@huggingface/transformers` defaults to caching ~250 MB of weights inside `node_modules/`, which `npm ci` deletes on every deploy. Setting `VISION_CACHE_DIR=.vision-cache` keeps weights intact across deploys.

### Why `ADDRESS_HEADER` and `XFF_DEPTH=1` behind Nginx?
Behind Nginx, Node only sees `127.0.0.1` unless SvelteKit's `adapter-node` is told to read `X-Forwarded-For` (`ADDRESS_HEADER`) and `X-Forwarded-Proto` (`PROTOCOL_HEADER`). Without that, one rate-limited visitor would rate-limit everyone. Setting `XFF_DEPTH=1` tells `adapter-node` to trust only the single Nginx proxy hop so clients can't spoof headers to bypass limits.

## How Key Flows Work

### Auto-orient to user location on load
- On a normal page load (no `?mural=`, `?neighborhood=`, or `?q=` deep link), the page asks the browser for a fast geolocation fix (`enableHighAccuracy: false`) and queries `GET /api/murals/nearby?lat=...&lng=...` (using PostGIS `ST_DWithin` over a 40 km radius).
- If approved murals with photos exist nearby and the user hasn't already started panning, searching, or dropping a pin, the map places a pulsing blue location dot and flies to the user's position at a zoom level sized to keep the nearest mural in view (and removes that dot if the user later taps Mapbox's live locate button).
- If location is denied/unavailable or the user is more than 40 km from any mural, it quietly stays centered on Detroit.

### Shareable deep links (`?mural=`, `?tag=`, `?q=`)
- Clicking a mural, toggling a style tag, or running a visual search updates the browser URL via SvelteKit `replaceState` (without polluting browser history).
- When someone opens `/?mural=42` directly — or pastes it into Slack, iMessage, or X — `src/routes/+page.server.js` loads that mural server-side and renders `<title>` + Open Graph (`og:title`, `og:description`, `og:image`) tags. On mount, the map opens already centered on that mural at zoom 15 with its lightbox open, and `updateMapData()` preserves the active mural index across viewport refreshes.

### User submissions (pin-drop / EXIF + reverse geocoding + vision screening)
1. User taps **+ Add Mural**, then either taps the map or picks a photo (lazy-loaded `exifr` extracts GPS coordinates automatically if present).
2. `src/lib/geocoding.js` calls Mapbox Geocoding v6 (`AbortController`-protected) to auto-fill **Address** and **Neighborhood** without overwriting anything the user manually typed.
3. Browser uploads directly to Cloudinary (`detroit-murals/user` folder), then calls `POST /api/murals/screen` for live feedback (non-mural spam check + nearby DINOv2 duplicate preview).
4. Clicking **Submit** calls `POST /api/murals/submit`, which validates the Cloudinary URL, reuses the cached 15-minute vision analysis (`vision-cache.js`), rejects obvious non-murals (`422`), and inserts valid submissions as `status = 'pending'` with embeddings, auto-tags, and duplicate metadata for admin review in `PendingPanel`.

### Flagging removed murals
Clicking **Flag as removed** sends `POST /api/murals`. A 24-hour TTL-bounded per-IP set prevents duplicate flags from the same IP, and reaching 3 flags automatically moves the mural back to `status = 'pending'` for admin review.

## Computer Vision: Visual Search, Auto-Tagging & Duplicate Detection

Think of the map as having two pairs of eyes running directly inside Node.js (via `@huggingface/transformers` + ONNX, zero extra servers or paid APIs):

1. **The Art Critic (`SigLIP` — `Xenova/siglip-base-patch16-224`, 768 numbers per photo)**
   - Understands both **images and English text** in the same 768-dimensional meaning space.
   - **Visually similar murals:** `GET /api/murals/[id]/similar` asks Neon `pgvector` for the 8 nearest murals by cosine distance (`<=>`) across Detroit.
   - **Auto-tagging:** Every mural photo is scored against 12 prompt-ensembled style/theme categories, centered against each tag's corpus baseline to cancel SigLIP's prompt bias. Top tags live in a GIN-indexed `tags TEXT[]` column.
   - **Text-to-image visual search:** `GET /api/murals/search` embeds the query with SigLIP and ranks murals by visual similarity plus a metadata match boost (`+0.15`) for artist/title/address/neighborhood matches.
   - **Spam / non-mural filter:** Compares uploads against positive mural prompts vs. non-mural prompts (selfies, screenshots, food, blank walls). Scores below `0.25` are hard-rejected; `0.25–0.50` get an admin warning badge.

2. **The Detective (`DINOv2` — `Xenova/dinov2-small`, 384 numbers per photo)**
   - Combines CLS + mean patch tokens for strong viewpoint/lighting invariance — great at catching **the exact same mural photographed from a different angle** without confusing two distinct portraits.
   - `POST /api/murals/screen` pairs DINOv2 cosine similarity with PostGIS `ST_Distance`: matches within 150m (`>= 72%`) or anywhere (`>= 86%`) warn the uploader before submit and show a side-by-side comparison card in `PendingPanel`.

## Gotchas & Lessons Learned

- **`ST_MakePoint(lng, lat)` — longitude FIRST.** PostGIS uses X,Y (cartesian), not lat,lng. Swapping them puts Detroit in the ocean off Somalia.
- **Mapbox GL CSS must be explicitly imported** (`mapbox-gl/dist/mapbox-gl.css`), otherwise the map renders 0×0.
- **`PUBLIC_` prefix for browser env vars** in SvelteKit (`PUBLIC_MAPBOX_TOKEN`, `PUBLIC_CLOUDINARY_*`).
- **Mobile viewport & controls:** The map uses `h-dvh` (not `h-screen`) to avoid iOS Safari address bar clipping, and `.mapboxgl-ctrl-top-right` is offset below the mobile search + tag bar in `src/app.css` so zoom and "Near me" controls stay tappable.
- **`exifr` is lazy-loaded** via dynamic `import('exifr')` inside `handleFileSelect`, keeping ~50 KB out of the initial page bundle.
- **Revoke blob preview URLs:** `URL.createObjectURL` previews are revoked via `revokeUploadPreview()` on photo change, cancel, and unmount.

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | Liveness + Postgres connectivity check (`200` / `503`) |
| GET | `/api/murals` | Approved murals by `bbox`, `neighborhood`, `tag`, `missingOnly` (admin: `?status=pending\|rejected`) |
| GET | `/api/murals/nearby` | Check whether approved murals with photos exist within radius of `lat`/`lng` |
| POST | `/api/murals` | Flag a mural as removed (body: `{ id }`, rate-limited) |
| GET | `/api/murals/[id]` | Single approved mural by ID (admin: any status) |
| GET | `/api/murals/[id]/similar` | 8 visually similar murals via SigLIP + pgvector |
| GET | `/api/murals/search?q=...` | Multimodal text-to-image search (rate-limited) |
| POST | `/api/murals/screen` | Pre-submit DINOv2 duplicate + SigLIP spam screening (rate-limited) |
| POST | `/api/murals/submit` | Submit new pending mural with embeddings, tags & neighborhood (rate-limited) |
| POST | `/api/murals/edit` | Admin-only metadata & status updates (rate-limited) |
| GET | `/api/tags` | Auto-generated style/theme tags with counts |
| GET | `/api/areas` | Approved neighborhood list with counts |
| GET | `/api/neighborhoods` | Approved neighborhood GeoJSON boundary polygons |
| GET / POST | `/api/login` | Check admin auth status / log in with `ADMIN_PASSWORD` (rate-limited) |
| POST | `/api/logout` | Clear admin session cookie |

## Setup & Deployment

```bash
# Local development
npm install
cp .env.example .env          # Fill in Neon, Mapbox, Cloudinary, ADMIN_PASSWORD
npm run migrate               # Apply migrations 001–004
node scripts/seed-murals.js   # Seed 550 murals (first time only)
npm run backfill:embeddings   # Compute SigLIP + DINOv2 embeddings & auto-tags
npm test                      # Run 33 unit tests
npm run dev                   # → http://localhost:5173

# Production deploy on DigitalOcean droplet (Ubuntu + Nginx + PM2)
# 1. Copy deploy/nginx.conf to /etc/nginx/sites-available/mural-map and enable HTTPS with Certbot
# 2. Configure .env (or .env.staging) on the droplet
npm run deploy                # Installs deps, migrates, builds, reloads PM2, checks /api/health
```

### Auto-Deploy via GitHub Actions (`.github/workflows/deploy.yml`)
Every push to `main` (and manual **Run workflow** dispatch) runs `npm test` first and then SSHs into the droplet to `git reset --hard origin/main` and run `bash scripts/deploy.sh` (pull requests to `main` run `npm test` only). Configure these repository secrets under **Settings → Secrets and variables → Actions**:
- `DROPLET_HOST` (required) — droplet IP or hostname
- `DROPLET_USER` (required) — SSH login user (e.g., `root` or `ubuntu`)
- `DROPLET_SSH_KEY` (required) — private deploy SSH key whose `.pub` is in `~/.ssh/authorized_keys` on the droplet
- `DROPLET_APP_DIR` (required) — absolute path to the repo on the droplet (e.g., `/var/www/murals`)
- `DROPLET_PORT` (optional) — SSH port if not `22`
