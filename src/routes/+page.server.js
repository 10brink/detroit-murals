// Server page loader — hydrates initial ?mural=, ?tag=, ?q= state and serves Open Graph metadata for shared mural links
import { query } from '$lib/db.js';
import { isAdmin } from '$lib/auth.js';
import { PUBLIC_MURAL_STATUS } from '$lib/public-queries.js';
import { parseMapUrlParams } from '$lib/url-state.js';

/** @type {import('./$types').PageServerLoad} */
export async function load({ url, cookies }) {
	const { muralId, tag, neighborhood, q } = parseMapUrlParams(url.searchParams);
	let initialMural = null;

	if (muralId) {
		const admin = isAdmin(cookies);
		try {
			const sql = admin
				? `SELECT id, mural_id, name, title, address, artist,
						neighborhood, image_url, notes, flag_count, status, created_at,
						tags, mural_score, duplicate_of, duplicate_score, duplicate_distance_m,
						ST_X(geom) AS lng, ST_Y(geom) AS lat
					FROM murals
					WHERE id = $1`
				: `SELECT id, mural_id, name, title, address, artist,
						neighborhood, image_url, notes, flag_count, status, created_at,
						tags, mural_score, duplicate_of, duplicate_score, duplicate_distance_m,
						ST_X(geom) AS lng, ST_Y(geom) AS lat
					FROM murals
					WHERE id = $1 AND status = $2`;

			const res = await query(sql, admin ? [muralId] : [muralId, PUBLIC_MURAL_STATUS]);
			initialMural = res.rows[0] ?? null;
		} catch (err) {
			console.error('Failed to preload deep-linked mural:', err);
		}
	}

	return {
		initialMural,
		initialTag: tag,
		initialNeighborhood: neighborhood,
		initialQuery: q,
		origin: url.origin
	};
}
