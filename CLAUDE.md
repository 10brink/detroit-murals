# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

Detroit Mural Map — interactive web app displaying 550+ street murals on a clustered Mapbox map. Users browse with geolocation, search visually by style/subject, filter by auto-generated tags, view murals in a lightbox with visually similar matches and shareable deep links, flag removed murals, and submit new ones with photo uploads (EXIF GPS extraction + Mapbox v6 reverse geocoding + ONNX duplicate/spam screening).

## Commands

```bash
npm run dev          # Start dev server (Vite, port 5173)
npm run build        # Production build (adapter-node → build/)
npm run preview      # Preview production build locally
npm test             # Run Node unit test suite (tests/*.test.js)

npm run migrate              # Run pending SQL migrations (uses .env)
npm run migrate:staging      # Run migrations against staging DB (.env.staging)

npm run backfill:embeddings          # Compute SigLIP + DINOv2 embeddings & auto-tags (uses .env)
npm run backfill:embeddings:staging  # Backfill embeddings against staging DB

npm run deploy               # Full deploy: install, migrate, build, PM2 reload + /api/health check
npm run deploy:staging       # Deploy staging (mural-map-staging on port 3001 via .env.staging)
```

Migrations use a custom runner (`scripts/migrate.js`) that tracks applied files in a `schema_migrations` table. Add new migrations as numbered SQL files in `migrations/` (e.g., `005_add_foo.sql`).

## Architecture

**Single-page SvelteKit app** — `src/routes/+page.svelte` orchestrates state, Mapbox lifecycle, URL sync (`?mural=`, `?tag=`, `?q=`), and submissions, backed by `src/routes/+page.server.js` for SSR Open Graph previews on shared mural links. UI and map internals are split into focused modules under `src/lib/`:
- `src/lib/map-markers.js` — Mapbox GeoJSON cluster source and circular HTML photo/cluster markers (with `clusterRenderSeq` race guard)
- `src/lib/MapControls.svelte` — desktop search/filter toolbar, mobile search/tag bar, mobile bottom bar, and overflow menu sheet
- `src/lib/MuralLightbox.svelte` — desktop overlay + mobile `BottomSheet` lightbox with Share button, auto-tag pills, inline admin edit, flagging, and visually similar strip
- `src/lib/SubmitPanel.svelte` — pin-drop submission card/sheet with live duplicate/spam screening banners and reverse-geocoded address/neighborhood inputs
- `src/lib/PendingPanel.svelte` — admin moderation queue with mural confidence badges and side-by-side duplicate previews
- `src/lib/AdminLoginModal.svelte` — accessible admin password dialog
- `src/lib/BottomSheet.svelte` — touch-driven mobile bottom sheet primitive
- `src/lib/url-state.js` — `?mural=`, `?tag=`, `?q=` URL parsing/serialization and Open Graph metadata builder
- `src/lib/geocoding.js` — Mapbox Geocoding API v6 reverse geocoding helper

**API routes** (SvelteKit server routes, no separate backend):
- `GET /api/murals` — bbox viewport query, neighborhood filter, or style `?tag=` filter (PostGIS + GIN); admin can query `pending`/`rejected`
- `POST /api/murals` — flag a mural as removed (TTL-bounded duplicate prevention per IP, auto-hides at 3 flags)
- `GET /api/murals/[id]` — fetch a single approved mural by ID (or any status for admin)
- `GET /api/murals/[id]/similar` — visually similar murals via SigLIP + pgvector cosine distance
- `GET /api/murals/search` — multimodal text-to-image search via SigLIP text embeddings + metadata boost (rate-limited)
- `POST /api/murals/screen` — pre-submit DINOv2 duplicate check + SigLIP non-mural spam check (rate-limited)
- `POST /api/murals/submit` — create pending user-submitted mural with vision screening, embeddings, auto-tags, and neighborhood
- `POST /api/murals/edit` — admin-only metadata & status updates (`approved`, `pending`, `rejected`)
- `GET /api/tags` — distinct auto-generated style/theme tags with counts
- `GET /api/areas` — distinct approved neighborhoods with counts
- `GET /api/neighborhoods` — approved neighborhood boundary GeoJSON polygons
- `GET / POST /api/login` & `POST /api/logout` — stateless HMAC-SHA256 admin cookie auth (`timingSafeEqual` password check)
- `GET /api/health` — liveness & Postgres connectivity check for UptimeRobot and post-deploy verification

**Server middleware & resilience** (`src/hooks.server.js`, `src/lib/rate-limit.js`):
- Per-IP fixed-window rate limiting on write endpoints plus `POST /api/murals/screen` and `GET /api/murals/search`, with bounded map caps.
- 10KB JSON payload size guard on mutation/screening endpoints.
- Concurrency queue (`VISION_MAX_CONCURRENCY`, default `1`) serializing ONNX forward passes in `src/lib/vision.js` to prevent OOM spikes on small droplets.

**Database**: PostgreSQL 17 on Neon with PostGIS and `pgvector` (HNSW cosine indexes for 768-dim SigLIP and 384-dim DINOv2 embeddings). Raw SQL via `pg` (node-postgres) — no ORM because Prisma doesn't support PostGIS. Connection pool in `src/lib/db.js`.

**Computer Vision / ML**: Pure Node.js ONNX inference via `@huggingface/transformers` (`src/lib/vision.js`, `src/lib/vision-config.js`, `src/lib/vision-cache.js`). Uses quantized `Xenova/siglip-base-patch16-224` (768-dim) for visual similarity, text-to-image search, zero-shot style tagging, and mural-vs-spam detection, plus `Xenova/dinov2-small` (384-dim) combined with PostGIS proximity for near-duplicate photo detection. Model weights persist in `VISION_CACHE_DIR` (default `.vision-cache`) outside `node_modules/`.

**Images**: Seed data uses Cloudinary/GitHub URLs. User submissions upload directly from browser to Cloudinary (unsigned preset), validated server-side against cloud name and `detroit-murals/` prefix.

**Deployment**: DigitalOcean droplet, Nginx reverse proxy (`deploy/nginx.conf`) → PM2 (`ecosystem.config.cjs`, single fork instance per env) running `build/index.js` with `ADDRESS_HEADER`, `PROTOCOL_HEADER`, `HOST_HEADER`, and `XFF_DEPTH=1`.

## Tech Stack

- SvelteKit 2 + Svelte 5 (runes) with `@sveltejs/adapter-node`
- Tailwind CSS v4 (via `@tailwindcss/vite`)
- Mapbox GL JS v3 (+ Mapbox Geocoding API v6)
- PostgreSQL + PostGIS + pgvector (Neon)
- `@huggingface/transformers` (SigLIP + DINOv2 ONNX)
- Cloudinary (image uploads & responsive transforms)
- exifr (lazy-loaded EXIF GPS extraction from photos)

## Environment Variables

See `.env.example` and `.env.staging.example`. Required: `DATABASE_URL`, `PUBLIC_MAPBOX_TOKEN`, `PUBLIC_CLOUDINARY_CLOUD_NAME`, `PUBLIC_CLOUDINARY_UPLOAD_PRESET`, `ADMIN_PASSWORD`. Recommended in production behind Nginx: `ADDRESS_HEADER=x-forwarded-for`, `PROTOCOL_HEADER=x-forwarded-proto`, `HOST_HEADER=host`, `XFF_DEPTH=1`, `VISION_CACHE_DIR=.vision-cache`.

## Key Patterns

- Map markers are custom HTML elements (circular thumbnail images), managed in `src/lib/map-markers.js`. Clusters show a preview thumbnail with a count badge and guard async `getClusterLeaves` callbacks with a render sequence counter.
- Viewport-based fetching: murals are re-fetched on `moveend` (debounced 300ms) using PostGIS `ST_MakeEnvelope` bounding box queries, limited to 500 results.
- The `murals` table has `source` (`'seed'` or `'user'`) and `status` (`'approved'`, `'pending'`, `'rejected'`). Public queries strictly filter to `status = 'approved'`.

## Scripts

- `scripts/migrate.js` — SQL migration runner
- `scripts/backfill-embeddings.js` — compute SigLIP + DINOv2 embeddings and auto-tags
- `scripts/deploy.sh` — full deploy + PM2 reload + `/api/health` check
- `scripts/seed-murals.js` — seed DB from `data/muralsdb.csv`
- `scripts/seed-areas.js` — seed neighborhood boundaries from GeoJSON
- `scripts/migrate-images.js` — migrate image URLs (e.g., to Cloudinary)
- `scripts/scrape-grkids.js` — scraper for additional mural data

## Documentation

Per project conventions: keep `FORNICK.md` updated in plain language with analogies. Include a comment at the top of every file explaining what it does.
