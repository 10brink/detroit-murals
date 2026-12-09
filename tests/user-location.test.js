// Automated tests for user-location parsing, auto-orient load rules, camera sizing, and orientation resolution
import test from 'node:test';
import assert from 'node:assert/strict';
import {
	computeUserCamera,
	MAX_NEARBY_RADIUS_METERS,
	MIN_NEARBY_RADIUS_METERS,
	NEARBY_RADIUS_METERS,
	parseNearbyParams,
	resolveUserOrientation,
	shouldAutoLocateOnLoad
} from '../src/lib/user-location.js';

test('parseNearbyParams accepts valid coordinates with default radius', () => {
	const parsed = parseNearbyParams(new URLSearchParams('lat=42.3489&lng=-83.0405'));
	assert.deepEqual(parsed, {
		ok: true,
		lat: 42.3489,
		lng: -83.0405,
		radiusMeters: NEARBY_RADIUS_METERS,
		tag: ''
	});
});

test('parseNearbyParams clamps radius and validates tag', () => {
	const small = parseNearbyParams(new URLSearchParams('lat=42.35&lng=-83.09&radius=10&tag=portrait'));
	assert.equal(small.ok, true);
	assert.equal(small.radiusMeters, MIN_NEARBY_RADIUS_METERS);
	assert.equal(small.tag, 'portrait');

	const huge = parseNearbyParams(new URLSearchParams('lat=42.35&lng=-83.09&radius=999999'));
	assert.equal(huge.ok, true);
	assert.equal(huge.radiusMeters, MAX_NEARBY_RADIUS_METERS);

	const badTag = parseNearbyParams(new URLSearchParams('lat=42.35&lng=-83.09&tag=bogus'));
	assert.equal(badTag.ok, false);
	assert.equal(badTag.error, 'Invalid tag');

	const badRadius = parseNearbyParams(new URLSearchParams('lat=42.35&lng=-83.09&radius=-5'));
	assert.equal(badRadius.ok, false);
	assert.equal(badRadius.error, 'Invalid radius');
});

test('parseNearbyParams rejects missing, empty, NaN, and out-of-range coordinates', () => {
	for (const qs of [
		'',
		'lat=&lng=-83.09',
		'lat=42.35&lng=%20%20',
		'lat=abc&lng=-83.09',
		'lat=95&lng=-83.09',
		'lat=42.35&lng=-200'
	]) {
		const parsed = parseNearbyParams(new URLSearchParams(qs));
		assert.equal(parsed.ok, false, `Expected ${qs} to fail`);
	}
});

test('shouldAutoLocateOnLoad skips auto-locate when deep-linked mural, neighborhood, or search is active', () => {
	assert.equal(shouldAutoLocateOnLoad(), true);
	assert.equal(shouldAutoLocateOnLoad({ initialMural: null, initialNeighborhood: '', initialQuery: '' }), true);
	assert.equal(shouldAutoLocateOnLoad({ initialMural: { id: 1 } }), false);
	assert.equal(shouldAutoLocateOnLoad({ initialNeighborhood: 'Eastern Market' }), false);
	assert.equal(shouldAutoLocateOnLoad({ initialQuery: 'floral' }), false);
});

test('computeUserCamera scales zoom by nearest mural distance and viewport size', () => {
	assert.deepEqual(computeUserCamera({ lng: -83.04, lat: 42.35, nearestDistanceMeters: 400 }), {
		center: [-83.04, 42.35],
		zoom: 14
	});
	assert.equal(computeUserCamera({ lng: -83.04, lat: 42.35, nearestDistanceMeters: 400, isMobile: true }).zoom, 13.5);
	assert.equal(computeUserCamera({ lng: -83.04, lat: 42.35, nearestDistanceMeters: 2000 }).zoom, 13);
	assert.equal(computeUserCamera({ lng: -83.04, lat: 42.35, nearestDistanceMeters: 5000 }).zoom, 12);
	assert.equal(computeUserCamera({ lng: -83.04, lat: 42.35, nearestDistanceMeters: 12000 }).zoom, 11);
	assert.equal(computeUserCamera({ lng: -83.04, lat: 42.35, nearestDistanceMeters: 25000 }).zoom, 10);
	assert.equal(computeUserCamera({ lng: -83.04, lat: 42.35, nearestDistanceMeters: 25000, isMobile: true }).zoom, 9.5);

	assert.equal(computeUserCamera({ lng: 999, lat: 42.35, nearestDistanceMeters: 500 }), null);
	assert.equal(computeUserCamera({ lng: -83.04, lat: 42.35, nearestDistanceMeters: -1 }), null);
});

test('resolveUserOrientation returns camera when nearby murals exist and forwards tag', async () => {
	let requestedUrl = '';
	const result = await resolveUserOrientation({
		geolocation: {
			getCurrentPosition: (ok) => ok({ coords: { latitude: 42.3489, longitude: -83.0405 } })
		},
		fetchImpl: async (url) => {
			requestedUrl = url;
			return {
				ok: true,
				json: async () => ({ hasNearby: true, nearestDistanceMeters: 1800 })
			};
		},
		tag: 'floral'
	});

	assert.match(requestedUrl, /^\/api\/murals\/nearby\?/);
	assert.match(requestedUrl, /lat=42\.3489/);
	assert.match(requestedUrl, /lng=-83\.0405/);
	assert.match(requestedUrl, /tag=floral/);
	assert.deepEqual(result, {
		lng: -83.0405,
		lat: 42.3489,
		nearestDistanceMeters: 1800,
		camera: { center: [-83.0405, 42.3489], zoom: 13 }
	});
});

test('resolveUserOrientation returns null when no murals are nearby, geolocation fails, or aborted', async () => {
	const noNearby = await resolveUserOrientation({
		geolocation: {
			getCurrentPosition: (ok) => ok({ coords: { latitude: 40.7128, longitude: -74.006 } })
		},
		fetchImpl: async () => ({
			ok: true,
			json: async () => ({ hasNearby: false, nearestDistanceMeters: null })
		})
	});
	assert.equal(noNearby, null);

	const denied = await resolveUserOrientation({
		geolocation: {
			getCurrentPosition: (_ok, err) => err(new Error('Permission denied'))
		}
	});
	assert.equal(denied, null);

	const missingGeo = await resolveUserOrientation({ geolocation: null });
	assert.equal(missingGeo, null);

	const controller = new AbortController();
	controller.abort();
	const aborted = await resolveUserOrientation({
		geolocation: {
			getCurrentPosition: (ok) => ok({ coords: { latitude: 42.35, longitude: -83.09 } })
		},
		signal: controller.signal
	});
	assert.equal(aborted, null);

	const httpErr = await resolveUserOrientation({
		geolocation: {
			getCurrentPosition: (ok) => ok({ coords: { latitude: 42.35, longitude: -83.09 } })
		},
		fetchImpl: async () => ({ ok: false, status: 500 })
	});
	assert.equal(httpErr, null);
});
