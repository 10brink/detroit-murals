// Shareable URL state helpers — parses/builds ?mural=, ?tag=, ?neighborhood=, ?q= query params and Open Graph share metadata
import { cloudinaryUrl } from './cloudinary.js';
import { MURAL_TAG_IDS } from './vision-config.js';

const DEFAULT_TITLE = 'Detroit Mural Map';
const DEFAULT_DESCRIPTION =
	'Explore 550+ Detroit street murals on an interactive map with visual search, style filters, and community submissions.';

/**
 * Parses shareable map state from URLSearchParams.
 * @param {URLSearchParams} searchParams
 * @param {Set<string>} [validTagIds]
 * @returns {{ muralId: number | null, tag: string, neighborhood: string, q: string }}
 */
export function parseMapUrlParams(searchParams, validTagIds = MURAL_TAG_IDS) {
	const rawMural = (searchParams.get('mural') || '').trim();
	const parsedId = /^\d+$/.test(rawMural) ? Number(rawMural) : NaN;
	const muralId = Number.isSafeInteger(parsedId) && parsedId > 0 ? parsedId : null;

	const rawTag = (searchParams.get('tag') || '').trim();
	const tag = rawTag && validTagIds.has(rawTag) ? rawTag : '';

	const neighborhood = (searchParams.get('neighborhood') || '').trim().slice(0, 100);

	const rawQ = (searchParams.get('q') || '').trim().slice(0, 160);
	const q = rawQ.length >= 2 ? rawQ : '';

	return { muralId, tag, neighborhood, q };
}

/**
 * Builds a relative (or absolute) URL with normalized mural, tag, neighborhood, and q query parameters.
 * Preserves unrelated query parameters (e.g. UTM tags) and hash fragments.
 * @param {string | URL} baseUrl
 * @param {{ muralId?: number | null, tag?: string, neighborhood?: string, q?: string, absolute?: boolean }} state
 * @returns {string}
 */
export function buildMapUrl(
	baseUrl,
	{ muralId = null, tag = '', neighborhood = '', q = '', absolute = false } = {}
) {
	const url = baseUrl instanceof URL ? new URL(baseUrl.toString()) : new URL(baseUrl, 'http://localhost');

	if (Number.isInteger(muralId) && muralId > 0) {
		url.searchParams.set('mural', String(muralId));
	} else {
		url.searchParams.delete('mural');
	}

	const cleanTag = typeof tag === 'string' ? tag.trim() : '';
	if (cleanTag && MURAL_TAG_IDS.has(cleanTag)) {
		url.searchParams.set('tag', cleanTag);
	} else {
		url.searchParams.delete('tag');
	}

	const cleanNeighborhood = typeof neighborhood === 'string' ? neighborhood.trim().slice(0, 100) : '';
	if (cleanNeighborhood) {
		url.searchParams.set('neighborhood', cleanNeighborhood);
	} else {
		url.searchParams.delete('neighborhood');
	}

	const cleanQ = typeof q === 'string' ? q.trim().slice(0, 160) : '';
	if (cleanQ.length >= 2) {
		url.searchParams.set('q', cleanQ);
	} else {
		url.searchParams.delete('q');
	}

	if (absolute) {
		return url.toString();
	}
	return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Builds page title, description, canonical URL, and Open Graph image for a mural or the default map.
 * @param {Record<string, any> | null | undefined} mural
 * @param {string} [origin]
 */
export function buildShareMetadata(mural, origin = '') {
	const cleanOrigin = origin ? origin.replace(/\/+$/, '') : '';

	if (!mural) {
		return {
			title: DEFAULT_TITLE,
			description: DEFAULT_DESCRIPTION,
			imageUrl: '',
			url: cleanOrigin ? `${cleanOrigin}/` : '/'
		};
	}

	const label = mural.name || mural.title || mural.address || 'Detroit Mural';
	const title = `${label} — ${DEFAULT_TITLE}`;

	const parts = [];
	if (mural.artist) parts.push(`by ${mural.artist}`);
	if (mural.address && mural.address !== label) parts.push(mural.address);
	if (mural.neighborhood) parts.push(mural.neighborhood);

	const description =
		parts.length > 0
			? `Street mural ${parts.join(' · ')} — explore on ${DEFAULT_TITLE}.`
			: `Explore this Detroit street mural on ${DEFAULT_TITLE}.`;

	const imageUrl = mural.image_url
		? cloudinaryUrl(mural.image_url, { width: 1200, height: 630, crop: 'fill' })
		: '';

	const path = `/?mural=${mural.id}`;
	return {
		title,
		description,
		imageUrl,
		url: cleanOrigin ? `${cleanOrigin}${path}` : path
	};
}
