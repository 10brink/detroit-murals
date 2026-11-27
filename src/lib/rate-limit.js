// In-memory rate limiter, bounded TTL set, and async concurrency queue for server hooks and ML inference

export const RATE_LIMITS = {
	'POST /api/murals/submit': { max: 5, windowMs: 15 * 60 * 1000 },
	'POST /api/murals/screen': { max: 15, windowMs: 15 * 60 * 1000 },
	'GET /api/murals/search': { max: 30, windowMs: 15 * 60 * 1000 },
	'POST /api/murals/edit': { max: 10, windowMs: 15 * 60 * 1000 },
	'POST /api/murals': { max: 10, windowMs: 15 * 60 * 1000 },
	'POST /api/login': { max: 5, windowMs: 15 * 60 * 1000 }
};

/**
 * Creates a bounded per-IP fixed-window rate limiter keyed by "METHOD /path".
 * @param {Record<string, { max: number, windowMs: number }>} limits
 * @param {{ maxKeys?: number }} opts
 */
export function createRateLimiter(limits = RATE_LIMITS, { maxKeys = 10_000 } = {}) {
	/** @type {Map<string, { count: number, resetAt: number }>} */
	const hits = new Map();

	function prune(now = Date.now()) {
		for (const [key, entry] of hits) {
			if (now > entry.resetAt) hits.delete(key);
		}
	}

	function check(ip, method, path, now = Date.now()) {
		const routeKey = `${method.toUpperCase()} ${path}`;
		const config = limits[routeKey];
		if (!config) return null;

		const key = `${routeKey}:${ip}`;
		const entry = hits.get(key);

		if (!entry || now > entry.resetAt) {
			if (hits.size >= maxKeys) {
				prune(now);
				if (hits.size >= maxKeys) {
					const oldestKey = hits.keys().next().value;
					if (oldestKey !== undefined) hits.delete(oldestKey);
				}
			}
			hits.set(key, { count: 1, resetAt: now + config.windowMs });
			return null;
		}

		entry.count++;
		if (entry.count > config.max) {
			return Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
		}

		return null;
	}

	return {
		check,
		prune,
		size: () => hits.size
	};
}

/**
 * Creates a bounded in-memory set with per-entry TTL expiration (e.g., for duplicate flag tracking).
 * @param {{ ttlMs?: number, maxEntries?: number }} opts
 */
export function createTtlSet({ ttlMs = 24 * 60 * 60 * 1000, maxEntries = 20_000 } = {}) {
	/** @type {Map<string, number>} */
	const entries = new Map();

	function prune(now = Date.now()) {
		for (const [key, expiresAt] of entries) {
			if (now >= expiresAt) entries.delete(key);
		}
	}

	function has(key, now = Date.now()) {
		const expiresAt = entries.get(key);
		if (expiresAt === undefined) return false;
		if (now >= expiresAt) {
			entries.delete(key);
			return false;
		}
		return true;
	}

	function add(key, now = Date.now()) {
		if (entries.size >= maxEntries && !entries.has(key)) {
			prune(now);
			if (entries.size >= maxEntries) {
				const oldestKey = entries.keys().next().value;
				if (oldestKey !== undefined) entries.delete(oldestKey);
			}
		}
		entries.set(key, now + ttlMs);
	}

	return {
		has,
		add,
		prune,
		size: () => entries.size
	};
}

/**
 * Creates a lightweight async concurrency queue to serialize heavy CPU/memory operations (e.g., ONNX inference).
 * @param {number} maxConcurrent
 */
export function createConcurrencyQueue(maxConcurrent = 1) {
	const limit = Math.max(1, Math.floor(maxConcurrent));
	let active = 0;
	/** @type {Array<() => void>} */
	const waiting = [];

	function acquire() {
		if (active < limit) {
			active++;
			return Promise.resolve();
		}
		return new Promise((resolve) => {
			waiting.push(() => {
				active++;
				resolve();
			});
		});
	}

	function release() {
		active--;
		const next = waiting.shift();
		if (next) next();
	}

	/**
	 * @template T
	 * @param {() => Promise<T>} fn
	 * @returns {Promise<T>}
	 */
	async function run(fn) {
		await acquire();
		try {
			return await fn();
		} finally {
			release();
		}
	}

	return {
		run,
		activeCount: () => active,
		queuedCount: () => waiting.length
	};
}
