// Automated tests for rate limiting, bounded TTL set, and ONNX concurrency queue
import test from 'node:test';
import assert from 'node:assert/strict';
import {
	createConcurrencyQueue,
	createRateLimiter,
	createTtlSet,
	RATE_LIMITS
} from '../src/lib/rate-limit.js';

test('default rate limits cover ONNX screening and visual search endpoints', () => {
	assert.ok(RATE_LIMITS['POST /api/murals/screen']);
	assert.ok(RATE_LIMITS['GET /api/murals/search']);
	assert.equal(RATE_LIMITS['GET /api/murals'], undefined);
});

test('rate limiter enforces per-IP limits by method and path and resets after window', () => {
	const limiter = createRateLimiter({
		'GET /api/murals/search': { max: 2, windowMs: 10_000 },
		'POST /api/murals/screen': { max: 1, windowMs: 10_000 }
	});
	const t0 = 1_000_000;

	assert.equal(limiter.check('1.2.3.4', 'GET', '/api/murals/search', t0), null);
	assert.equal(limiter.check('1.2.3.4', 'GET', '/api/murals/search', t0 + 100), null);
	const retryAfter = limiter.check('1.2.3.4', 'GET', '/api/murals/search', t0 + 200);
	assert.equal(retryAfter, 10);

	// Different IP is unaffected
	assert.equal(limiter.check('5.6.7.8', 'GET', '/api/murals/search', t0 + 200), null);

	// Window expiry resets counter
	assert.equal(limiter.check('1.2.3.4', 'GET', '/api/murals/search', t0 + 10_001), null);

	// Unlisted GET /api/murals is never blocked
	assert.equal(limiter.check('1.2.3.4', 'GET', '/api/murals', t0), null);
});

test('rate limiter bounds map size when maxKeys is reached', () => {
	const limiter = createRateLimiter(
		{ 'POST /api/login': { max: 5, windowMs: 60_000 } },
		{ maxKeys: 2 }
	);
	const t0 = 10_000;

	limiter.check('ip-1', 'POST', '/api/login', t0);
	limiter.check('ip-2', 'POST', '/api/login', t0 + 1);
	limiter.check('ip-3', 'POST', '/api/login', t0 + 2);
	assert.equal(limiter.size(), 2);
});

test('TTL set expires entries and caps maxEntries', () => {
	const set = createTtlSet({ ttlMs: 5_000, maxEntries: 2 });
	const t0 = 50_000;

	set.add('ip1:1', t0);
	assert.equal(set.has('ip1:1', t0 + 1000), true);
	assert.equal(set.has('ip1:1', t0 + 5000), false);

	set.add('ip1:2', t0 + 5000);
	set.add('ip1:3', t0 + 5001);
	set.add('ip1:4', t0 + 5002);
	assert.equal(set.size(), 2);
	assert.equal(set.has('ip1:2', t0 + 5002), false);
	assert.equal(set.has('ip1:4', t0 + 5002), true);
});

test('concurrency queue serializes overlapping async tasks', async () => {
	const queue = createConcurrencyQueue(1);
	let active = 0;
	let peakActive = 0;
	const order = [];

	const task = (id, delayMs) =>
		queue.run(async () => {
			active++;
			peakActive = Math.max(peakActive, active);
			order.push(`start:${id}`);
			await new Promise((r) => setTimeout(r, delayMs));
			order.push(`end:${id}`);
			active--;
			return id;
		});

	const results = await Promise.all([task(1, 15), task(2, 5), task(3, 5)]);
	assert.deepEqual(results, [1, 2, 3]);
	assert.equal(peakActive, 1);
	assert.deepEqual(order, ['start:1', 'end:1', 'start:2', 'end:2', 'start:3', 'end:3']);
});
