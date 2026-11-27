// GET /api/murals/[id]/similar — finds visually & stylistically similar murals using SigLIP pgvector cosine similarity
import { json } from '@sveltejs/kit';
import { query } from '$lib/db.js';
import { isValidId } from '$lib/validate.js';
import { PUBLIC_MURAL_STATUS } from '$lib/public-queries.js';

export async function GET({ params, url }) {
	const id = Number(params.id);
	if (!isValidId(id)) {
		return json({ error: 'Valid mural id required' }, { status: 400 });
	}

	const rawLimit = Number(url.searchParams.get('limit') || 8);
	const limit = Math.min(Math.max(Number.isInteger(rawLimit) ? rawLimit : 8, 1), 24);

	try {
		const targetRes = await query(
			`SELECT id, siglip_embedding IS NOT NULL AS has_embedding FROM murals WHERE id = $1`,
			[id]
		);

		if (targetRes.rows.length === 0) {
			return json({ error: 'Mural not found' }, { status: 404 });
		}

		if (!targetRes.rows[0].has_embedding) {
			return json({ source_id: id, results: [] });
		}

		const result = await query(
			`WITH target AS (
				SELECT siglip_embedding, geom FROM murals WHERE id = $1
			)
			SELECT
				m.id, m.mural_id, m.name, m.title, m.address, m.artist,
				m.neighborhood, m.image_url, m.notes, m.flag_count, m.status, m.created_at,
				m.tags,
				ST_X(m.geom) AS lng, ST_Y(m.geom) AS lat,
				ROUND((1 - (m.siglip_embedding <=> target.siglip_embedding))::numeric, 4)::float AS similarity,
				ROUND(ST_Distance(m.geom::geography, target.geom::geography)::numeric, 0)::float AS distance_m
			FROM murals m, target
			WHERE m.id != $1
				AND m.status = $2
				AND m.siglip_embedding IS NOT NULL
				AND m.image_url IS NOT NULL
				AND m.image_url != ''
			ORDER BY m.siglip_embedding <=> target.siglip_embedding ASC
			LIMIT $3`,
			[id, PUBLIC_MURAL_STATUS, limit]
		);

		return json({ source_id: id, results: result.rows });
	} catch (err) {
		console.error('Similar murals query error:', err);
		return json({ error: 'Database error' }, { status: 500 });
	}
}
