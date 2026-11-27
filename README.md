# Detroit Mural Map

Interactive SvelteKit map for browsing, visually searching, submitting, and moderating 550+ Detroit street murals.

## Highlights

- **Clustered Photo Map & Geolocation:** Mapbox GL JS map with circular photo thumbnails, responsive Cloudinary sizing, and a "Near me" geolocation control.
- **Multimodal Visual Search & Auto-Tagging:** Pure Node.js ONNX inference (`@huggingface/transformers`) running quantized SigLIP + DINOv2 with Neon `pgvector` HNSW indexes for text-to-image search, "Visually Similar" discovery, calibrated style tags, non-mural spam screening, and near-duplicate detection.
- **Shareable Deep Links:** `?mural=`, `?tag=`, and `?q=` URL state synced with the browser address bar, plus SSR Open Graph previews for shared mural links.
- **Community Submissions & Moderation:** Pin-drop or EXIF GPS photo upload, Mapbox v6 reverse geocoding (auto-filling address & neighborhood), pre-submit vision screening, and a stateless signed-cookie admin moderation queue.

## Commands

```bash
npm run dev                  # Start dev server (http://localhost:5173)
npm run build                # Production build (adapter-node → build/)
npm test                     # Run native Node test suite (33 tests)
npm run migrate              # Apply pending SQL migrations (.env)
npm run backfill:embeddings  # Compute SigLIP + DINOv2 embeddings & auto-tags
npm run deploy               # Deploy via scripts/deploy.sh + ecosystem.config.cjs
```

## What The Tests Cover

- Public neighborhood metadata only reflects `approved` murals.
- User-submitted image URLs must belong to this app's Cloudinary cloud and upload folder.
- Admin login cookies are stateless, survive process restarts, and password verification uses constant-time comparison.
- Duplicate flag responses do not wipe the existing flag count in the UI.
- Per-IP rate limiting covers write endpoints plus ONNX-backed `/api/murals/screen` and `/api/murals/search`, with bounded memory and serialized inference queuing.
- Shareable URL parsing/serialization (`?mural=`, `?tag=`, `?q=`), SSR Open Graph metadata, and Mapbox v6 reverse geocoding parsing.
- Vision helpers (`toPgVector`, `l2Normalize`, baseline-calibrated auto-tag selection, mural confidence scoring, and duplicate screening verdicts).

## Operational Notes

- Public map reads intentionally exclude `pending` and `rejected` murals.
- User submissions upload directly from the browser to Cloudinary, then the server validates the returned URL and runs vision screening before writing to Postgres.
- Rate limiting and duplicate-flag throttling are process-local (`instances: 1` in `ecosystem.config.cjs`). Behind Nginx, set `ADDRESS_HEADER=x-forwarded-for`, `PROTOCOL_HEADER=x-forwarded-proto`, `HOST_HEADER=host`, and `XFF_DEPTH=1` (see `deploy/nginx.conf` and `.env.example`).
- ONNX model weights are cached in `VISION_CACHE_DIR` (default `.vision-cache`) outside `node_modules/` so `npm ci` deploys do not wipe them.
- `GET /api/health` checks Postgres connectivity for uptime monitoring and post-deploy smoke checks.
