// GET /api/murals/nearby — checks whether approved murals with photos exist within a radius of the user's coordinates
import { json } from '@sveltejs/kit';
import { query } from '$lib/db.js';
import { buildNearbyMuralsQuery } from '$lib/public-queries.js';
import { parseNearbyParams } from '$lib/user-location.js';

export async function GET({ url }) {
	const parsed = parseNearbyParams(url.searchParams);
	if (!parsed.ok) {
		return json({ error: parsed.error }, { status: 400 });
	}

	const hasTag = Boolean(parsed.tag);
	const sql = buildNearbyMuralsQuery({ hasTag });
	const params = hasTag
		? [parsed.lng, parsed.lat, parsed.radiusMeters, parsed.tag]
		: [parsed.lng, parsed.lat, parsed.radiusMeters];

	try {
		const result = await query(sql, params);
		const nearest = result.rows[0] ?? null;

		return json({
			hasNearby: Boolean(nearest),
			radiusMeters: parsed.radiusMeters,
			nearestDistanceMeters: nearest ? nearest.distance_m : null,
			nearest: nearest ? { id: nearest.id, lng: nearest.lng, lat: nearest.lat } : null
		});
	} catch (err) {
		console.error('Nearby murals query error:', err);
		return json({ error: 'Database error' }, { status: 500 });
	}
}
