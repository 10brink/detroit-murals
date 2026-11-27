// POST /api/murals/screen — pre-submit screening for near-duplicate murals (DINOv2 + PostGIS) and non-mural spam (SigLIP)
import { json } from '@sveltejs/kit';
import { PUBLIC_CLOUDINARY_CLOUD_NAME } from '$env/static/public';
import { query } from '$lib/db.js';
import { isValidCloudinaryUrl, isValidCoordinates } from '$lib/validate.js';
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

		const hasCoords = isValidCoordinates(lat, lng);
		const analysis = await getOrAnalyzeImage(image_url);
		const dinoLiteral = toPgVector(analysis.dinov2Embedding);

		const dupResult = hasCoords
			? await query(
					`SELECT
						id, name, title, address, artist, neighborhood, image_url, status,
						ST_X(geom) AS lng, ST_Y(geom) AS lat,
						ROUND((1 - (dinov2_embedding <=> $1::vector))::numeric, 4)::float AS similarity,
						ROUND(ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography)::numeric, 0)::float AS distance_m
					FROM murals
					WHERE status IN ('approved', 'pending')
						AND dinov2_embedding IS NOT NULL
					ORDER BY dinov2_embedding <=> $1::vector ASC
					LIMIT 5`,
					[dinoLiteral, lng, lat]
				)
			: await query(
					`SELECT
						id, name, title, address, artist, neighborhood, image_url, status,
						ST_X(geom) AS lng, ST_Y(geom) AS lat,
						ROUND((1 - (dinov2_embedding <=> $1::vector))::numeric, 4)::float AS similarity,
						NULL::float AS distance_m
					FROM murals
					WHERE status IN ('approved', 'pending')
						AND dinov2_embedding IS NOT NULL
					ORDER BY dinov2_embedding <=> $1::vector ASC
					LIMIT 5`,
					[dinoLiteral]
				);

		const screening = evaluateSubmissionScreening({
			muralScore: analysis.muralScore,
			candidates: dupResult.rows
		});

		return json({
			...screening,
			tags: analysis.tags,
			tagScores: analysis.tagScores
		});
	} catch (err) {
		console.error('Screen mural error:', err);
		return json({ error: 'Screening failed' }, { status: 500 });
	}
}
