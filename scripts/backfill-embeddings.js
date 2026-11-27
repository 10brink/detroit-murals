// Backfill script — computes SigLIP + DINOv2 embeddings, auto-tags, and mural confidence scores for murals in Postgres
import 'dotenv/config';
import pg from 'pg';
import { analyzeImageUrl, classifySiglipEmbedding } from '../src/lib/vision.js';
import { toPgVector } from '../src/lib/vision-config.js';

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
	console.error('DATABASE_URL environment variable required');
	process.exit(1);
}

const args = process.argv.slice(2);
const FORCE = args.includes('--force');
const RETAG_ONLY = args.includes('--retag-only');
const limitIdx = args.indexOf('--limit');
const LIMIT = limitIdx >= 0 ? Number(args[limitIdx + 1]) : null;

const pool = new pg.Pool({
	connectionString: DATABASE_URL,
	ssl: { rejectUnauthorized: false }
});

function parsePgVector(str) {
	return str
		.slice(1, -1)
		.split(',')
		.map(Number);
}

async function run() {
	const startTime = Date.now();
	const whereClause = RETAG_ONLY
		? 'WHERE siglip_embedding IS NOT NULL'
		: FORCE
			? `WHERE image_url IS NOT NULL AND image_url != ''`
			: `WHERE image_url IS NOT NULL AND image_url != '' AND (siglip_embedding IS NULL OR dinov2_embedding IS NULL)`;

	const limitSql = LIMIT && Number.isInteger(LIMIT) && LIMIT > 0 ? `LIMIT ${LIMIT}` : '';
	const selectCols = RETAG_ONLY
		? 'id, image_url, siglip_embedding::text AS siglip_text'
		: 'id, image_url';

	const { rows } = await pool.query(
		`SELECT ${selectCols} FROM murals ${whereClause} ORDER BY id ASC ${limitSql}`
	);

	console.log(
		`Found ${rows.length} mural(s) to process (mode: ${RETAG_ONLY ? 'retag-only' : FORCE ? 'force' : 'missing'}).`
	);
	if (rows.length === 0) return;

	let processed = 0;
	let failed = 0;
	const tagCounts = {};
	let minMuralScore = 1;
	let maxMuralScore = 0;
	let sumMuralScore = 0;
	const lowMuralSamples = [];

	for (const row of rows) {
		try {
			if (RETAG_ONLY) {
				const vec = parsePgVector(row.siglip_text);
				const { tags, tagScores, muralScore } = await classifySiglipEmbedding(vec);
				await pool.query(
					`UPDATE murals
					 SET tags = $1, tag_scores = $2::jsonb, mural_score = $3, embeddings_updated_at = NOW()
					 WHERE id = $4`,
					[tags, JSON.stringify(tagScores), muralScore, row.id]
				);
				for (const t of tags) tagCounts[t] = (tagCounts[t] || 0) + 1;
				minMuralScore = Math.min(minMuralScore, muralScore);
				maxMuralScore = Math.max(maxMuralScore, muralScore);
				sumMuralScore += muralScore;
				if (muralScore < 0.5) lowMuralSamples.push({ id: row.id, muralScore, tags });
			} else {
				const { siglipEmbedding, dinov2Embedding, tags, tagScores, muralScore } =
					await analyzeImageUrl(row.image_url);

				await pool.query(
					`UPDATE murals
					 SET siglip_embedding = $1::vector,
					     dinov2_embedding = $2::vector,
					     tags = $3,
					     tag_scores = $4::jsonb,
					     mural_score = $5,
					     embeddings_updated_at = NOW()
					 WHERE id = $6`,
					[
						toPgVector(siglipEmbedding),
						toPgVector(dinov2Embedding),
						tags,
						JSON.stringify(tagScores),
						muralScore,
						row.id
					]
				);

				for (const t of tags) tagCounts[t] = (tagCounts[t] || 0) + 1;
				minMuralScore = Math.min(minMuralScore, muralScore);
				maxMuralScore = Math.max(maxMuralScore, muralScore);
				sumMuralScore += muralScore;
				if (muralScore < 0.5) lowMuralSamples.push({ id: row.id, muralScore, tags });
			}

			processed++;
			if (processed % 25 === 0 || processed === rows.length) {
				const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
				const rate = (processed / Math.max(0.1, (Date.now() - startTime) / 1000)).toFixed(2);
				console.log(`Progress: ${processed}/${rows.length} (${failed} failed) — ${elapsedSec}s (${rate} img/s)`);
			}
		} catch (err) {
			failed++;
			console.error(`Failed mural id=${row.id} (${row.image_url}): ${err.message}`);
		}
	}

	console.log('\n=== Backfill Summary ===');
	console.log(`Processed: ${processed}, Failed: ${failed}`);
	if (processed > 0) {
		console.log(
			`Mural confidence: min=${minMuralScore.toFixed(3)}, avg=${(sumMuralScore / processed).toFixed(3)}, max=${maxMuralScore.toFixed(3)}`
		);
		console.log('Tag distribution:', Object.entries(tagCounts).sort((a, b) => b[1] - a[1]));
		if (lowMuralSamples.length > 0) {
			console.log(`Low mural_score (<0.5) count: ${lowMuralSamples.length}`, lowMuralSamples.slice(0, 10));
		}
	}
}

run()
	.catch((err) => {
		console.error('Backfill failed:', err);
		process.exit(1);
	})
	.finally(() => pool.end());
