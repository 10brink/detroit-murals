// GET /api/murals/[id] — fetches a single approved mural by ID for deep-linking (admins can view any status)
import { json } from '@sveltejs/kit';
import { query } from '$lib/db.js';
import { isAdmin } from '$lib/auth.js';
import { isValidId } from '$lib/validate.js';
import { PUBLIC_MURAL_STATUS } from '$lib/public-queries.js';

export async function GET({ params, cookies }) {
	const id = Number(params.id);
	if (!isValidId(id)) {
		return json({ error: 'Valid mural id required' }, { status: 400 });
	}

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

		const queryParams = admin ? [id] : [id, PUBLIC_MURAL_STATUS];
		const result = await query(sql, queryParams);

		if (result.rows.length === 0) {
			return json({ error: 'Mural not found' }, { status: 404 });
		}

		return json(result.rows[0]);
	} catch (err) {
		console.error('Single mural query error:', err);
		return json({ error: 'Database error' }, { status: 500 });
	}
}
