// Reverse geocoding helper — uses Mapbox Geocoding API v6 to resolve street address and neighborhood from pin/EXIF coordinates

/**
 * Extracts a concise street address and neighborhood name from a Mapbox Geocoding v6 response.
 * @param {any} data
 * @returns {{ address: string, neighborhood: string }}
 */
export function parseReverseGeocode(data) {
	const features = Array.isArray(data?.features) ? data.features : [];
	if (features.length === 0) {
		return { address: '', neighborhood: '' };
	}

	const addressFeature = features.find((f) => f?.properties?.feature_type === 'address');
	const streetFeature = features.find((f) => f?.properties?.feature_type === 'street');
	const neighborhoodFeature = features.find((f) => f?.properties?.feature_type === 'neighborhood');
	const localityFeature = features.find((f) => f?.properties?.feature_type === 'locality');

	const primaryProps = addressFeature?.properties || streetFeature?.properties || features[0]?.properties || {};
	const ctx = primaryProps.context || {};

	const address =
		addressFeature?.properties?.name ||
		ctx.address?.name ||
		streetFeature?.properties?.name ||
		ctx.street?.name ||
		'';

	const neighborhood =
		neighborhoodFeature?.properties?.name ||
		ctx.neighborhood?.name ||
		localityFeature?.properties?.name ||
		ctx.locality?.name ||
		'';

	return {
		address: typeof address === 'string' ? address.trim() : '',
		neighborhood: typeof neighborhood === 'string' ? neighborhood.trim() : ''
	};
}

/**
 * Reverse-geocodes coordinates via Mapbox Geocoding v6 into `{ address, neighborhood }`.
 * Returns empty strings on failure or abort so callers never block submission.
 * @param {{ lng: number, lat: number, token: string, signal?: AbortSignal, fetchImpl?: typeof fetch }} opts
 * @returns {Promise<{ address: string, neighborhood: string }>}
 */
export async function reverseGeocode({ lng, lat, token, signal, fetchImpl = fetch }) {
	if (!token || !Number.isFinite(lng) || !Number.isFinite(lat)) {
		return { address: '', neighborhood: '' };
	}

	const params = new URLSearchParams({
		longitude: String(lng),
		latitude: String(lat),
		types: 'address,street,neighborhood,locality',
		limit: '5',
		access_token: token
	});

	const res = await fetchImpl(
		`https://api.mapbox.com/search/geocode/v6/reverse?${params.toString()}`,
		{ signal }
	);
	if (!res.ok) {
		return { address: '', neighborhood: '' };
	}

	const data = await res.json();
	return parseReverseGeocode(data);
}
