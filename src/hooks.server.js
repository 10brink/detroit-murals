// Server hooks — rate limiting per IP on write and ML endpoints, plus payload size guard
import { json } from '@sveltejs/kit';
import { createRateLimiter } from '$lib/rate-limit.js';

const MAX_PAYLOAD_BYTES = 10 * 1024; // 10KB for JSON payloads
const limiter = createRateLimiter();

// Clean stale entries every 60s without keeping the Node event loop alive
const cleanupTimer = setInterval(() => {
	limiter.prune();
}, 60_000);
cleanupTimer.unref?.();

/** @type {import('@sveltejs/kit').Handle} */
export async function handle({ event, resolve }) {
	const method = event.request.method;
	const path = event.url.pathname;

	// Payload size guard for mutation and screening endpoints
	if (method === 'POST' && (path.startsWith('/api/murals') || path === '/api/login')) {
		const contentLength = parseInt(event.request.headers.get('content-length') || '0', 10);
		if (contentLength > MAX_PAYLOAD_BYTES) {
			return json({ error: 'Payload too large' }, { status: 413 });
		}
	}

	// Rate limiting for write endpoints and ONNX-backed search/screening routes
	if (method === 'POST' || method === 'GET') {
		let ip = 'unknown';
		try {
			ip = event.getClientAddress();
		} catch {
			ip = 'unknown';
		}

		const retryAfter = limiter.check(ip, method, path);
		if (retryAfter !== null) {
			return json(
				{ error: 'Too many requests' },
				{ status: 429, headers: { 'Retry-After': String(retryAfter) } }
			);
		}
	}

	return resolve(event);
}
