// Short-lived in-memory cache for vision analysis results — avoids running ONNX twice between /screen and /submit
import { analyzeImageUrl } from './vision.js';

const MAX_ENTRIES = 50;
const TTL_MS = 15 * 60 * 1000;
const cache = new Map();

/**
 * Returns cached or freshly computed vision analysis for an image URL.
 * @param {string} imageUrl
 */
export async function getOrAnalyzeImage(imageUrl) {
	const now = Date.now();
	const cached = cache.get(imageUrl);
	if (cached && now - cached.timestamp < TTL_MS) {
		return cached.result;
	}

	const result = await analyzeImageUrl(imageUrl);

	if (cache.size >= MAX_ENTRIES) {
		const oldestKey = cache.keys().next().value;
		if (oldestKey) cache.delete(oldestKey);
	}
	cache.set(imageUrl, { result, timestamp: now });
	return result;
}
