// User geolocation helpers — nearby query param parsing, camera zoom sizing, and auto-orient resolution
import { isValidCoordinates } from './validate.js';
import { MURAL_TAG_IDS } from './vision-config.js';

export const NEARBY_RADIUS_METERS = 40_000;
export const MIN_NEARBY_RADIUS_METERS = 100;
export const MAX_NEARBY_RADIUS_METERS = 100_000;

/**
 * Parses and validates query parameters for GET /api/murals/nearby.
 * @param {URLSearchParams} searchParams
 * @param {Set<string>} [validTagIds]
 */
export function parseNearbyParams(searchParams, validTagIds = MURAL_TAG_IDS) {
	const rawLat = searchParams.get('lat');
	const rawLng = searchParams.get('lng');

	if (rawLat === null || rawLat.trim() === '' || rawLng === null || rawLng.trim() === '') {
		return { ok: false, error: 'Valid lat and lng required' };
	}

	const lat = Number(rawLat);
	const lng = Number(rawLng);
	if (!isValidCoordinates(lat, lng)) {
		return { ok: false, error: 'Valid lat and lng required' };
	}

	let radiusMeters = NEARBY_RADIUS_METERS;
	const rawRadius = searchParams.get('radius');
	if (rawRadius !== null && rawRadius.trim() !== '') {
		const parsedRadius = Number(rawRadius);
		if (!Number.isFinite(parsedRadius) || parsedRadius <= 0) {
			return { ok: false, error: 'Invalid radius' };
		}
		radiusMeters = Math.min(MAX_NEARBY_RADIUS_METERS, Math.max(MIN_NEARBY_RADIUS_METERS, parsedRadius));
	}

	const rawTag = (searchParams.get('tag') || '').trim();
	if (rawTag && !validTagIds.has(rawTag)) {
		return { ok: false, error: 'Invalid tag' };
	}

	return {
		ok: true,
		lat,
		lng,
		radiusMeters,
		tag: rawTag
	};
}

/**
 * Auto-locate on initial page load only when no deep-linked mural, neighborhood, or search query is active.
 */
export function shouldAutoLocateOnLoad({
	initialMural = null,
	initialNeighborhood = '',
	initialQuery = ''
} = {}) {
	return !initialMural && !initialNeighborhood && !initialQuery;
}

/**
 * Chooses a map camera centered on the user that keeps the nearest mural comfortably in view.
 */
export function computeUserCamera({ lng, lat, nearestDistanceMeters, isMobile = false }) {
	if (!isValidCoordinates(lat, lng)) return null;
	if (!Number.isFinite(nearestDistanceMeters) || nearestDistanceMeters < 0) return null;

	let zoom;
	if (nearestDistanceMeters <= 1000) {
		zoom = isMobile ? 13.5 : 14;
	} else if (nearestDistanceMeters <= 2500) {
		zoom = isMobile ? 12.5 : 13;
	} else if (nearestDistanceMeters <= 6000) {
		zoom = isMobile ? 11.5 : 12;
	} else if (nearestDistanceMeters <= 15000) {
		zoom = isMobile ? 10.5 : 11;
	} else {
		zoom = isMobile ? 9.5 : 10;
	}

	return {
		center: [lng, lat],
		zoom
	};
}

function getCurrentPositionAsync(geolocation, options, signal) {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new Error('Aborted'));
			return;
		}

		let settled = false;
		const cleanup = () => {
			signal?.removeEventListener('abort', onAbort);
		};
		const onAbort = () => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(new Error('Aborted'));
		};

		signal?.addEventListener('abort', onAbort, { once: true });

		geolocation.getCurrentPosition(
			(pos) => {
				if (settled) return;
				settled = true;
				cleanup();
				resolve(pos);
			},
			(err) => {
				if (settled) return;
				settled = true;
				cleanup();
				reject(err);
			},
			options
		);
	});
}

/**
 * Resolves the user's current position and checks whether approved murals exist within radiusMeters.
 * Returns null if geolocation is unavailable/denied, aborted, or no murals exist nearby.
 */
export async function resolveUserOrientation({
	geolocation,
	fetchImpl = fetch,
	signal,
	isMobile = false,
	tag = '',
	radiusMeters = NEARBY_RADIUS_METERS
} = {}) {
	if (!geolocation || typeof geolocation.getCurrentPosition !== 'function' || signal?.aborted) {
		return null;
	}

	try {
		const position = await getCurrentPositionAsync(
			geolocation,
			{ enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 },
			signal
		);

		if (signal?.aborted) return null;

		const lat = position?.coords?.latitude;
		const lng = position?.coords?.longitude;
		if (!isValidCoordinates(lat, lng)) return null;

		const params = new URLSearchParams({
			lat: String(lat),
			lng: String(lng),
			radius: String(radiusMeters)
		});
		if (tag) params.set('tag', tag);

		const res = await fetchImpl(`/api/murals/nearby?${params.toString()}`, { signal });
		if (!res.ok) return null;

		const data = await res.json();
		if (!data?.hasNearby || !Number.isFinite(data.nearestDistanceMeters)) {
			return null;
		}

		const camera = computeUserCamera({
			lng,
			lat,
			nearestDistanceMeters: data.nearestDistanceMeters,
			isMobile
		});
		if (!camera) return null;

		return {
			lng,
			lat,
			nearestDistanceMeters: data.nearestDistanceMeters,
			camera
		};
	} catch {
		return null;
	}
}
