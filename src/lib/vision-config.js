// Vision ML configuration — tag taxonomy, mural classifier prompts, thresholds, and pgvector helpers

export const SIGLIP_MODEL_ID = 'Xenova/siglip-base-patch16-224';
export const DINOV2_MODEL_ID = 'Xenova/dinov2-small';
export const SIGLIP_DIM = 768;
export const DINOV2_DIM = 384;

// Curated Detroit mural style & theme taxonomy (prompt-ensembled + corpus-baseline calibrated to remove SigLIP prompt bias)
export const MURAL_TAGS = [
	{
		id: 'portrait',
		label: 'Portrait',
		baseline: 0.0687,
		prompts: [
			'a street mural portrait depicting a human face or person',
			'a painted figurative portrait mural on an outdoor building wall'
		]
	},
	{
		id: 'geometric',
		label: 'Geometric',
		baseline: 0.0153,
		prompts: [
			'a geometric street mural with sharp shapes, triangles, stripes, and patterns',
			'a colorful polygonal geometric wall art mural'
		]
	},
	{
		id: 'floral',
		label: 'Floral & Nature',
		baseline: -0.0277,
		prompts: [
			'a floral street mural with flowers, roses, leaves, and botanical plants',
			'a nature mural featuring blossoms, trees, and foliage painted on a wall'
		]
	},
	{
		id: 'detroit-history',
		label: 'Detroit History',
		baseline: 0.0357,
		prompts: [
			'a Detroit history mural depicting Motown, classic cars, city skyline, or local heritage',
			'a historic urban heritage mural celebrating Detroit culture and landmarks'
		]
	},
	{
		id: 'abstract',
		label: 'Abstract',
		baseline: 0.0239,
		prompts: [
			'an abstract street mural with expressive swirls, brushstrokes, and bold colors',
			'a modern non-representational abstract painted mural on a wall'
		]
	},
	{
		id: 'wildlife',
		label: 'Wildlife',
		baseline: 0.0399,
		prompts: [
			'a street mural featuring animals, birds, lions, butterflies, or wildlife',
			'a painted animal mural on an exterior building wall'
		]
	},
	{
		id: 'typography',
		label: 'Typography',
		baseline: 0.0293,
		prompts: [
			'a street mural with bold hand-painted typography, quotes, letters, or calligraphy',
			'a graffiti lettering and painted text sign mural on a wall'
		]
	},
	{
		id: 'music-culture',
		label: 'Music & Culture',
		baseline: 0.0226,
		prompts: [
			'a mural celebrating music, musicians, jazz, hip-hop, instruments, or dance',
			'a cultural performance and musical art mural painted on a wall'
		]
	},
	{
		id: 'surreal',
		label: 'Surreal & Sci-Fi',
		baseline: 0.0697,
		prompts: [
			'a surrealist or psychedelic street mural with dreamlike fantasy or cosmic imagery',
			'an imaginative fantastical or sci-fi mural painted on a wall'
		]
	},
	{
		id: 'monochrome',
		label: 'Monochrome',
		baseline: 0.0782,
		prompts: [
			'a black and white monochrome mural painted on a wall',
			'a grayscale or single-color street art mural'
		]
	},
	{
		id: 'community',
		label: 'Community',
		baseline: 0.0571,
		prompts: [
			'a community mural showing diverse groups of people, neighborhood life, or unity',
			'a social justice and neighborhood community mural painted on a wall'
		]
	},
	{
		id: 'automotive',
		label: 'Automotive',
		baseline: 0.0429,
		prompts: [
			'a mural depicting vintage automobiles, muscle cars, trucks, or industrial gears',
			'a Motor City automotive and factory themed street mural'
		]
	}
];

export const MURAL_TAG_IDS = new Set(MURAL_TAGS.map((t) => t.id));
export const MURAL_TAG_MAP = Object.fromEntries(MURAL_TAGS.map((t) => [t.id, t]));

// Prompts for zero-shot mural vs. non-mural spam screening
export const MURAL_POSITIVE_PROMPTS = [
	'a photograph of a painted street mural on an outdoor building wall',
	'colorful outdoor street art or graffiti artwork painted on a brick or concrete wall',
	'public wall art mural painted on the side of an urban building'
];

export const MURAL_NEGATIVE_PROMPTS = [
	'a selfie or casual indoor photograph of people',
	'a computer or phone screenshot of text, a website, a chart, or a meme',
	'a close-up photograph of food, a pet, a car dashboard, or household items',
	'an empty blank wall, empty parking lot, street sign, or blurry dark photo with no mural'
];

// Screening thresholds (empirically tuned for SigLIP base + DINOv2 small)
export const SCREENING_THRESHOLDS = {
	// Below this mural_score → hard-reject at submit time as obvious non-mural spam
	MURAL_REJECT_BELOW: 0.25,
	// Below this mural_score → allow into pending, but flag for admin review
	MURAL_WARN_BELOW: 0.5,
	// DINOv2 cosine similarity thresholds for duplicate detection
	DUPLICATE_NEARBY_RADIUS_M: 150,
	DUPLICATE_NEARBY_SIM: 0.72,
	DUPLICATE_GLOBAL_SIM: 0.86,
	// Auto-tagging selection (calibrated lift above each tag's corpus baseline)
	TAG_MIN_LIFT: 0.03,
	TAG_FALLBACK_LIFT: 0.018,
	TAG_RELATIVE_RATIO: 0.65,
	TAG_MAX_COUNT: 3
};

/**
 * Formats a numeric array or Float32Array into pgvector literal syntax: '[0.1,0.2,...]'
 * @param {ArrayLike<number>} vec
 * @returns {string}
 */
export function toPgVector(vec) {
	if (!vec || typeof vec.length !== 'number' || vec.length === 0) {
		throw new Error('Vector must be a non-empty array');
	}
	const parts = new Array(vec.length);
	for (let i = 0; i < vec.length; i++) {
		const v = Number(vec[i]);
		if (!Number.isFinite(v)) {
			throw new Error(`Invalid vector component at index ${i}`);
		}
		parts[i] = v.toFixed(6);
	}
	return `[${parts.join(',')}]`;
}

/**
 * L2-normalizes a vector in-place or returns a new Float32Array.
 * @param {ArrayLike<number>} vec
 * @returns {Float32Array}
 */
export function l2Normalize(vec) {
	let sumSq = 0;
	for (let i = 0; i < vec.length; i++) {
		sumSq += vec[i] * vec[i];
	}
	const norm = Math.sqrt(sumSq) || 1;
	const out = new Float32Array(vec.length);
	for (let i = 0; i < vec.length; i++) {
		out[i] = vec[i] / norm;
	}
	return out;
}

/**
 * Dot product of two equal-length vectors (cosine similarity when L2-normalized).
 * @param {ArrayLike<number>} a
 * @param {ArrayLike<number>} b
 * @returns {number}
 */
export function dotProduct(a, b) {
	let sum = 0;
	const len = Math.min(a.length, b.length);
	for (let i = 0; i < len; i++) {
		sum += a[i] * b[i];
	}
	return sum;
}

/**
 * Selects top auto-tags using per-tag baseline-centered lift (removing SigLIP prompt prior bias).
 * @param {Record<string, number>} scores
 * @param {{ minLift?: number, fallbackLift?: number, relativeRatio?: number, maxCount?: number }} opts
 * @returns {{ tags: string[], tagScores: Record<string, number> }}
 */
export function selectAutoTags(
	scores,
	{
		minLift = SCREENING_THRESHOLDS.TAG_MIN_LIFT,
		fallbackLift = SCREENING_THRESHOLDS.TAG_FALLBACK_LIFT,
		relativeRatio = SCREENING_THRESHOLDS.TAG_RELATIVE_RATIO,
		maxCount = SCREENING_THRESHOLDS.TAG_MAX_COUNT
	} = {}
) {
	const entries = Object.entries(scores)
		.filter(([id, s]) => MURAL_TAG_IDS.has(id) && Number.isFinite(s))
		.map(([id, score]) => {
			const baseline = MURAL_TAG_MAP[id]?.baseline ?? 0;
			return { id, score, lift: score - baseline };
		})
		.sort((a, b) => b.lift - a.lift);

	const roundedScores = {};
	for (const { id, score } of entries) {
		roundedScores[id] = Math.round(score * 10000) / 10000;
	}

	if (entries.length === 0) {
		return { tags: [], tagScores: roundedScores };
	}

	const topLift = entries[0].lift;
	const cutoff = Math.max(minLift, topLift * relativeRatio);
	const selected = entries
		.filter((e) => e.lift >= cutoff)
		.slice(0, maxCount)
		.map((e) => e.id);

	// Include the single strongest tag if it still clears a mild positive lift
	if (selected.length === 0 && topLift >= fallbackLift) {
		selected.push(entries[0].id);
	}

	return { tags: selected, tagScores: roundedScores };
}

/**
 * Computes a calibrated [0, 1] mural confidence score from positive vs. negative SigLIP cosine similarities.
 * @param {number[]} positiveSims
 * @param {number[]} negativeSims
 * @returns {number}
 */
export function computeMuralScore(positiveSims, negativeSims) {
	if (!positiveSims.length || !negativeSims.length) return 0.5;
	const maxPos = Math.max(...positiveSims);
	const maxNeg = Math.max(...negativeSims);
	// SigLIP raw cosine similarity gaps of ~0.04-0.08 are strongly decisive; scale=35 maps +-0.06 to ~0.89 / 0.11
	const margin = maxPos - maxNeg;
	const prob = 1 / (1 + Math.exp(-35 * margin));
	return Math.round(prob * 10000) / 10000;
}

/**
 * Evaluates duplicate candidates and mural score into a structured screening verdict.
 * @param {{
 *   muralScore: number,
 *   candidates: Array<{ id: number, similarity: number, distance_m: number | null, name?: string, title?: string, address?: string, image_url?: string }>
 * }} input
 */
export function evaluateSubmissionScreening({ muralScore, candidates = [] }) {
	const duplicates = candidates
		.filter((c) => {
			const sim = Number(c.similarity);
			const dist = c.distance_m == null ? null : Number(c.distance_m);
			if (sim >= SCREENING_THRESHOLDS.DUPLICATE_GLOBAL_SIM) return true;
			if (
				dist !== null &&
				dist <= SCREENING_THRESHOLDS.DUPLICATE_NEARBY_RADIUS_M &&
				sim >= SCREENING_THRESHOLDS.DUPLICATE_NEARBY_SIM
			) {
				return true;
			}
			return false;
		})
		.sort((a, b) => b.similarity - a.similarity);

	const topDuplicate = duplicates[0] ?? null;

	let status = 'ok';
	let rejected = false;
	let reason = null;

	if (muralScore < SCREENING_THRESHOLDS.MURAL_REJECT_BELOW) {
		status = 'rejected_non_mural';
		rejected = true;
		reason =
			'This photo does not appear to show a street mural. Please upload a clear photo of an outdoor mural.';
	} else if (topDuplicate) {
		status = 'possible_duplicate';
		const distText =
			topDuplicate.distance_m != null ? ` (${Math.round(topDuplicate.distance_m)}m away)` : '';
		reason = `Looks very similar (${Math.round(topDuplicate.similarity * 100)}% visual match) to an existing mural${distText}.`;
	} else if (muralScore < SCREENING_THRESHOLDS.MURAL_WARN_BELOW) {
		status = 'low_confidence_mural';
		reason = 'Low mural confidence — will be flagged for closer admin review.';
	}

	return {
		status,
		rejected,
		reason,
		muralScore,
		topDuplicate,
		duplicates: duplicates.slice(0, 3)
	};
}
