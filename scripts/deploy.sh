#!/usr/bin/env bash
# Deploy script — loads env, installs deps, runs migrations, builds, reloads PM2 with updated env, and verifies /api/health
set -euo pipefail

ENV_FILE="${1:-.env}"

if [[ ! -f "$ENV_FILE" ]]; then
	echo "Error: env file '$ENV_FILE' not found"
	exit 1
fi

echo "→ Loading env from $ENV_FILE"
set -a; source "$ENV_FILE"; set +a

# Pick distinct PM2 app name for staging vs production unless overridden
if [[ -z "${PM2_APP_NAME:-}" ]]; then
	if [[ "$ENV_FILE" == *staging* || "${NODE_ENV:-}" == "staging" ]]; then
		PM2_APP_NAME="mural-map-staging"
	else
		PM2_APP_NAME="mural-map"
	fi
fi

APP_PORT="${PORT:-3000}"
CACHE_DIR="${VISION_CACHE_DIR:-.vision-cache}"
mkdir -p "$CACHE_DIR"

echo "→ Installing dependencies"
npm ci

echo "→ Running migrations"
node scripts/migrate.js

echo "→ Building"
if [[ "${NODE_OPTIONS:-}" == *"--max-old-space-size="* ]]; then
	npm run build
else
	NODE_OPTIONS="${NODE_OPTIONS:+${NODE_OPTIONS} }--max-old-space-size=768" npm run build
fi

echo "→ Pruning dev dependencies"
npm prune --omit=dev

echo "→ Starting/restarting PM2 app '$PM2_APP_NAME' (port $APP_PORT, cache $CACHE_DIR)"
if pm2 describe "$PM2_APP_NAME" >/dev/null 2>&1; then
	pm2 restart ecosystem.config.cjs --only "$PM2_APP_NAME" --update-env
else
	pm2 start ecosystem.config.cjs --only "$PM2_APP_NAME" --update-env
fi

echo "→ Verifying health on http://127.0.0.1:${APP_PORT}/api/health"
HEALTH_OK=0
for _ in $(seq 1 15); do
	if curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null 2>&1; then
		HEALTH_OK=1
		break
	fi
	sleep 1
done

if [[ "$HEALTH_OK" -ne 1 ]]; then
	echo "Error: health check failed on port $APP_PORT — inspect logs with: pm2 logs $PM2_APP_NAME"
	exit 1
fi

echo "✓ Deploy complete ($PM2_APP_NAME healthy on port $APP_PORT)"
