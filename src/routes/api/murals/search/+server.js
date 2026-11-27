// GET /api/murals/search — multimodal text-to-image search via SigLIP text embeddings + pgvector + metadata boost
import { json } from '@sveltejs/kit';
import { query } from '$lib/db.js';
import { embedText } from '$lib/vision.js';
import { MURAL_TAG_IDS, toPgVector } from '$lib/vision-config.js';
import { PUBLIC_MURAL_STATUS } from '$lib/public-queries.js';

export async function GET({ url }) {
	const q = (url.searchParams.get('q') || '').trim().slice(0, 160);
	const tag = url.searchParams.get('tag') || '';
	const rawLimit = Number(url.searchParams.get('limit') || 30);
	const limit = Math.min(Math.max(Number.isInteger(rawLimit) ? rawLimit : 30, 1), 60);

	if (q.length < 2) {
		return json({ error: 'Search query must be at least 2 characters' }, { status: 400 });
	}

	if (tag && !MURAL_TAG_IDS.has(tag)) {
		return json({ error: 'Invalid tag' }, { status: 400 });
	}

	try {
		const textEmbedding = await embedText(q);
		const vecLiteral = toPgVector(textEmbedding);
		const ilikePattern = `%${q}%`;

		const params = [vecLiteral, PUBLIC_MURAL_STATUS, ilikePattern, limit];
		const tagClause = tag ? `AND $5 = ANY(tags)` : '';
		if (tag) params.push(tag);

		const result = await query(
			`SELECT
				id, mural_id, name, title, address, artist,
				neighborhood, image_url, notes, flag_count, status, created_at,
				tags,
				ST_X(geom) AS lng, ST_Y(geom) AS lat,
				ROUND((1 - (siglip_embedding <=> $1::vector))::numeric, 4)::float AS visual_similarity,
				(
					COALESCE(name, '') ILIKE $3
					OR COALESCE(title, '') ILIKE $3
					OR COALESCE(artist, '') ILIKE $3
					OR COALESCE(address, '') ILIKE $3
					OR COALESCE(neighborhood, '') ILIKE $3
				) AS metadata_match,
				ROUND((
					(1 - (siglip_embedding <=> $1::vector))
					+ CASE WHEN (
						COALESCE(name, '') ILIKE $3
						OR COALESCE(title, '') ILIKE $3
						OR COALESCE(artist, '') ILIKE $3
						OR COALESCE(address, '') ILIKE $3
						OR COALESCE(neighborhood, '') ILIKE $3
					) THEN 0.15 ELSE 0 END
				)::numeric, 4)::float AS score
			FROM murals
			WHERE status = $2
				AND siglip_embedding IS NOT NULL
				AND image_url IS NOT NULL
				AND image_url != ''
				${tagClause}
			ORDER BY score DESC
			LIMIT $4`,
			params
		);

		return json({
			query: q,
			tag: tag || null,
			results: result.rows
		});
	} catch (err) {
		console.error('Visual search error:', err);
		return json({ error: 'Visual search failed' }, { status: 500 });
	}
}
