// POST /api/murals/submit — accepts user-submitted murals with vision screening (non-mural rejection + duplicate metadata + auto-tags)
import { json } from '@sveltejs/kit';
import { PUBLIC_CLOUDINARY_CLOUD_NAME } from '$env/static/public';
import { query } from '$lib/db.js';
import { sanitizeString, isValidCloudinaryUrl, isValidCoordinates } from '$lib/validate.js';
import { getOrAnalyzeImage } from '$lib/vision-cache.js';
import { evaluateSubmissionScreening, toPgVector } from '$lib/vision-config.js';

export async function POST({ request }) {
	try {
		const body = await request.json();
		const { image_url, lat, lng } = body;

		if (
			!isValidCloudinaryUrl(image_url, {
				cloudName: PUBLIC_CLOUDINARY_CLOUD_NAME,
				folderPrefix: 'detroit-murals/'
			})
		) {
			return json({ error: 'Valid Cloudinary image URL required' }, { status: 400 });
		}

		if (!isValidCoordinates(lat, lng)) {
			return json({ error: 'Valid coordinates required' }, { status: 400 });
		}

		const address = sanitizeString(body.address, 200);
		const artist = sanitizeString(body.artist, 200);
		const neighborhood = sanitizeString(body.neighborhood, 100);

		const title = artist
			? `${address || 'Unknown location'} — ${artist}`
			: address || 'User submitted mural';

		// Run vision screening (reuses cached analysis if /api/murals/screen already ran)
		let siglipVec = null;
		let dinov2Vec = null;
		let tags = [];
		let tagScores = {};
		let muralScore = null;
		let duplicateOf = null;
		let duplicateScore = null;
		let duplicateDistanceM = null;
		let screening = null;

		try {
			const analysis = await getOrAnalyzeImage(image_url);
			siglipVec = toPgVector(analysis.siglipEmbedding);
			dinov2Vec = toPgVector(analysis.dinov2Embedding);
			tags = analysis.tags;
			tagScores = analysis.tagScores;
			muralScore = analysis.muralScore;

			const dupResult = await query(
				`SELECT
					id, name, title, address, artist, neighborhood, image_url, status,
					ROUND((1 - (dinov2_embedding <=> $1::vector))::numeric, 4)::float AS similarity,
					ROUND(ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography)::numeric, 0)::float AS distance_m
				FROM murals
				WHERE status IN ('approved', 'pending')
					AND dinov2_embedding IS NOT NULL
				ORDER BY dinov2_embedding <=> $1::vector ASC
				LIMIT 5`,
				[dinov2Vec, lng, lat]
			);

			screening = evaluateSubmissionScreening({
				muralScore,
				candidates: dupResult.rows
			});

			if (screening.rejected) {
				return json(
					{
						error: screening.reason,
						screening
					},
					{ status: 422 }
				);
			}

			if (screening.topDuplicate) {
				duplicateOf = screening.topDuplicate.id;
				duplicateScore = screening.topDuplicate.similarity;
				duplicateDistanceM = screening.topDuplicate.distance_m;
			}
		} catch (visionErr) {
			// Do not block valid submissions on transient vision model/fetch errors; leave embeddings NULL for backfill
			console.error('Vision screening skipped due to error:', visionErr.message);
		}

		const result = await query(
			`INSERT INTO murals (
				title, address, artist, neighborhood, image_url, source, status, geom,
				siglip_embedding, dinov2_embedding, tags, tag_scores,
				mural_score, duplicate_of, duplicate_score, duplicate_distance_m,
				embeddings_updated_at
			)
			 VALUES (
				$1, $2, $3, $4, $5, 'user', 'pending', ST_SetSRID(ST_MakePoint($6, $7), 4326),
				$8::vector, $9::vector, $10, $11::jsonb,
				$12, $13, $14, $15,
				CASE WHEN $8 IS NOT NULL THEN NOW() ELSE NULL END
			)
			 RETURNING id, title, name, address, artist, neighborhood, image_url,
				source, status, flag_count, created_at, tags, mural_score,
				duplicate_of, duplicate_score, duplicate_distance_m,
				ST_X(geom) AS lng, ST_Y(geom) AS lat`,
			[
				title,
				address,
				artist,
				neighborhood,
				image_url,
				lng,
				lat,
				siglipVec,
				dinov2Vec,
				tags,
				JSON.stringify(tagScores),
				muralScore,
				duplicateOf,
				duplicateScore,
				duplicateDistanceM
			]
		);

		return json(
			{
				...result.rows[0],
				screening,
				message: 'Submitted for review — thanks!'
			},
			{ status: 201 }
		);
	} catch (err) {
		console.error('Submit mural error:', err);
		return json({ error: 'Database error' }, { status: 500 });
	}
}
