// Computer vision inference module — lazy-loaded ONNX SigLIP (style/text/tags/spam) and DINOv2 (near-duplicate) models
import { resolve } from 'path';
import {
	AutoImageProcessor,
	AutoModel,
	AutoProcessor,
	AutoTokenizer,
	RawImage,
	SiglipTextModel,
	SiglipVisionModel,
	env as transformersEnv
} from '@huggingface/transformers';
import { cloudinaryUrl } from './cloudinary.js';
import { createConcurrencyQueue } from './rate-limit.js';
import {
	DINOV2_DIM,
	DINOV2_MODEL_ID,
	MURAL_NEGATIVE_PROMPTS,
	MURAL_POSITIVE_PROMPTS,
	MURAL_TAGS,
	SIGLIP_DIM,
	SIGLIP_MODEL_ID,
	computeMuralScore,
	dotProduct,
	l2Normalize,
	selectAutoTags
} from './vision-config.js';

// Store ONNX weights outside node_modules so `npm ci` deploys don't wipe the ~250MB model cache
transformersEnv.cacheDir = resolve(process.env.VISION_CACHE_DIR || '.vision-cache');

const MODEL_DTYPE = process.env.VISION_MODEL_DTYPE || 'q8';
const IMAGE_FETCH_TIMEOUT_MS = 15_000;
const VISION_MAX_CONCURRENCY = Number(process.env.VISION_MAX_CONCURRENCY || 1);
const inferenceQueue = createConcurrencyQueue(Number.isFinite(VISION_MAX_CONCURRENCY) ? VISION_MAX_CONCURRENCY : 1);

let siglipVisionPromise = null;
let siglipTextPromise = null;
let dinov2Promise = null;
let promptBankPromise = null;

function getSiglipVision() {
	if (!siglipVisionPromise) {
		siglipVisionPromise = Promise.all([
			AutoProcessor.from_pretrained(SIGLIP_MODEL_ID),
			SiglipVisionModel.from_pretrained(SIGLIP_MODEL_ID, { dtype: MODEL_DTYPE })
		])
			.then(([processor, model]) => ({ processor, model }))
			.catch((err) => {
				siglipVisionPromise = null;
				throw err;
			});
	}
	return siglipVisionPromise;
}

function getSiglipText() {
	if (!siglipTextPromise) {
		siglipTextPromise = Promise.all([
			AutoTokenizer.from_pretrained(SIGLIP_MODEL_ID),
			SiglipTextModel.from_pretrained(SIGLIP_MODEL_ID, { dtype: MODEL_DTYPE })
		])
			.then(([tokenizer, model]) => ({ tokenizer, model }))
			.catch((err) => {
				siglipTextPromise = null;
				throw err;
			});
	}
	return siglipTextPromise;
}

function getDinov2() {
	if (!dinov2Promise) {
		dinov2Promise = Promise.all([
			AutoImageProcessor.from_pretrained(DINOV2_MODEL_ID),
			AutoModel.from_pretrained(DINOV2_MODEL_ID, { dtype: MODEL_DTYPE })
		])
			.then(([processor, model]) => ({ processor, model }))
			.catch((err) => {
				dinov2Promise = null;
				throw err;
			});
	}
	return dinov2Promise;
}

/**
 * Downscales Cloudinary URLs for fast model inference while keeping non-Cloudinary URLs intact.
 * @param {string} url
 * @returns {string}
 */
export function inferenceImageUrl(url) {
	if (!url) return '';
	if (url.includes('res.cloudinary.com')) {
		return cloudinaryUrl(url, { width: 384, height: 384, crop: 'limit', format: 'jpg', quality: 'auto' });
	}
	return url;
}

/**
 * Fetches an image URL with a timeout and decodes it to a Transformers.js RawImage.
 * @param {string} url
 * @returns {Promise<RawImage>}
 */
export async function fetchRawImage(url) {
	const targetUrl = inferenceImageUrl(url);
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), IMAGE_FETCH_TIMEOUT_MS);

	try {
		const res = await fetch(targetUrl, {
			signal: controller.signal,
			headers: { 'User-Agent': 'DetroitMuralMap/1.0' }
		});
		if (!res.ok) {
			throw new Error(`Image fetch failed (${res.status}) for ${targetUrl}`);
		}
		const blob = await res.blob();
		return await RawImage.fromBlob(blob);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Encodes an array of text strings into L2-normalized 768-dim SigLIP embeddings.
 * @param {string[]} texts
 * @returns {Promise<Float32Array[]>}
 */
export async function embedTexts(texts) {
	return inferenceQueue.run(async () => {
		const { tokenizer, model } = await getSiglipText();
		const inputs = tokenizer(texts, { padding: 'max_length', truncation: true });
		const output = await model(inputs);
		const data = output.pooler_output.data;

		const embeddings = [];
		for (let i = 0; i < texts.length; i++) {
			const slice = data.subarray(i * SIGLIP_DIM, (i + 1) * SIGLIP_DIM);
			embeddings.push(l2Normalize(slice));
		}
		return embeddings;
	});
}

/**
 * Encodes a single text search query into a 768-dim L2-normalized SigLIP embedding.
 * @param {string} queryText
 * @returns {Promise<Float32Array>}
 */
export async function embedText(queryText) {
	const cleaned = queryText.trim();
	// Wrapping user queries in a mural photo prompt aligns short queries ("neon bird") with SigLIP's training distribution
	const prompt = cleaned.toLowerCase().includes('mural')
		? cleaned
		: `a street mural photo depicting ${cleaned}`;
	const [vec] = await embedTexts([prompt]);
	return vec;
}

/**
 * Lazily computes and caches averaged text embeddings for all auto-tags and mural/non-mural classifier prompts.
 */
async function getPromptBank() {
	if (!promptBankPromise) {
		promptBankPromise = (async () => {
			const allPrompts = [];
			const tagRanges = [];

			for (const tag of MURAL_TAGS) {
				const start = allPrompts.length;
				allPrompts.push(...tag.prompts);
				tagRanges.push({ id: tag.id, start, count: tag.prompts.length });
			}

			const posStart = allPrompts.length;
			allPrompts.push(...MURAL_POSITIVE_PROMPTS);
			const negStart = allPrompts.length;
			allPrompts.push(...MURAL_NEGATIVE_PROMPTS);

			const allEmbeddings = await embedTexts(allPrompts);

			const tagEmbeddings = {};
			for (const { id, start, count } of tagRanges) {
				const avg = new Float32Array(SIGLIP_DIM);
				for (let i = start; i < start + count; i++) {
					const emb = allEmbeddings[i];
					for (let j = 0; j < SIGLIP_DIM; j++) {
						avg[j] += emb[j];
					}
				}
				tagEmbeddings[id] = l2Normalize(avg);
			}

			const positiveEmbeddings = allEmbeddings.slice(posStart, posStart + MURAL_POSITIVE_PROMPTS.length);
			const negativeEmbeddings = allEmbeddings.slice(negStart, negStart + MURAL_NEGATIVE_PROMPTS.length);

			return { tagEmbeddings, positiveEmbeddings, negativeEmbeddings };
		})().catch((err) => {
			promptBankPromise = null;
			throw err;
		});
	}
	return promptBankPromise;
}

/**
 * Extracts a 768-dim L2-normalized SigLIP embedding from a decoded RawImage.
 * @param {RawImage} rawImage
 * @returns {Promise<Float32Array>}
 */
export async function embedRawImageSiglip(rawImage) {
	return inferenceQueue.run(async () => {
		const { processor, model } = await getSiglipVision();
		const inputs = await processor(rawImage);
		const output = await model(inputs);
		return l2Normalize(output.pooler_output.data.subarray(0, SIGLIP_DIM));
	});
}

/**
 * Extracts a 384-dim L2-normalized DINOv2 embedding combining CLS + mean patch tokens
 * for strong viewpoint/crop invariance on near-duplicate murals.
 * @param {RawImage} rawImage
 * @returns {Promise<Float32Array>}
 */
export async function embedRawImageDinov2(rawImage) {
	return inferenceQueue.run(async () => {
		const { processor, model } = await getDinov2();
		const inputs = await processor(rawImage);
		const output = await model(inputs);
		const [, numTokens, hiddenSize] = output.last_hidden_state.dims;
		const data = output.last_hidden_state.data;

		const cls = l2Normalize(data.subarray(0, hiddenSize));
		const patchMean = new Float32Array(hiddenSize);
		const patchCount = Math.max(1, numTokens - 1);

		for (let t = 1; t < numTokens; t++) {
			const offset = t * hiddenSize;
			for (let d = 0; d < hiddenSize; d++) {
				patchMean[d] += data[offset + d];
			}
		}
		for (let d = 0; d < hiddenSize; d++) {
			patchMean[d] /= patchCount;
		}
		const normPatches = l2Normalize(patchMean);

		const combined = new Float32Array(DINOV2_DIM);
		for (let d = 0; d < DINOV2_DIM; d++) {
			combined[d] = 0.5 * cls[d] + 0.5 * normPatches[d];
		}
		return l2Normalize(combined);
	});
}

/**
 * Computes auto-tags and mural confidence score from a 768-dim SigLIP image embedding.
 * @param {ArrayLike<number>} siglipEmbedding
 * @returns {Promise<{ tags: string[], tagScores: Record<string, number>, muralScore: number }>}
 */
export async function classifySiglipEmbedding(siglipEmbedding) {
	const { tagEmbeddings, positiveEmbeddings, negativeEmbeddings } = await getPromptBank();

	const rawTagScores = {};
	for (const [id, textVec] of Object.entries(tagEmbeddings)) {
		rawTagScores[id] = dotProduct(siglipEmbedding, textVec);
	}

	const { tags, tagScores } = selectAutoTags(rawTagScores);

	const positiveSims = positiveEmbeddings.map((v) => dotProduct(siglipEmbedding, v));
	const negativeSims = negativeEmbeddings.map((v) => dotProduct(siglipEmbedding, v));
	const muralScore = computeMuralScore(positiveSims, negativeSims);

	return { tags, tagScores, muralScore };
}

/**
 * Full vision pipeline for a single image URL: downloads once, runs SigLIP + DINOv2,
 * and computes auto-tags and mural/spam confidence.
 * @param {string} imageUrl
 */
export async function analyzeImageUrl(imageUrl) {
	const rawImage = await fetchRawImage(imageUrl);
	const siglipEmbedding = await embedRawImageSiglip(rawImage);
	const dinov2Embedding = await embedRawImageDinov2(rawImage);
	const { tags, tagScores, muralScore } = await classifySiglipEmbedding(siglipEmbedding);

	return {
		siglipEmbedding,
		dinov2Embedding,
		tags,
		tagScores,
		muralScore
	};
}
