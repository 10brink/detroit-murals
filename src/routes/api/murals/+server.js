// GET /api/murals — returns approved murals filtered by viewport bbox, neighborhood, or style tag (admin can query by status)
// POST /api/murals — flags a mural as no longer existing, with duplicate prevention and auto-hide threshold
import { json } from '@sveltejs/kit';
import { query } from '$lib/db.js';
import { isAdmin } from '$lib/auth.js';
import { createTtlSet } from '$lib/rate-limit.js';
import { isValidId } from '$lib/validate.js';
import { MURAL_TAG_IDS } from '$lib/vision-config.js';

const VALID_STATUSES = new Set(['approved', 'pending', 'rejected']);

const COLS = `m.id, m.mural_id, m.name, m.title, m.address, m.artist,
	m.neighborhood, m.image_url, m.notes, m.flag_count, m.status, m.created_at,
	m.tags, m.mural_score, m.duplicate_of, m.duplicate_score, m.duplicate_distance_m,
	ST_X(m.geom) AS lng, ST_Y(m.geom) AS lat`;

const PENDING_DUP_COLS = `,
	dup.name AS duplicate_name,
	dup.title AS duplicate_title,
	dup.address AS duplicate_address,
	dup.image_url AS duplicate_image_url`;

const FLAG_THRESHOLD = 3;

// Bounded TTL set of ip:muralId pairs to prevent duplicate flags without unbounded memory growth
const flaggedPairs = createTtlSet({ ttlMs: 24 * 60 * 60 * 1000, maxEntries: 20_000 });

export async function GET({ url, cookies }) {
	const neighborhood = url.searchParams.get('neighborhood');
	const bbox = url.searchParams.get('bbox');
	const tag = url.searchParams.get('tag');
	const statusParam = url.searchParams.get('status');

	if (tag && !MURAL_TAG_IDS.has(tag)) {
		return json({ error: 'Invalid tag' }, { status: 400 });
	}

	// Only admin can query non-approved statuses
	const admin = isAdmin(cookies);
	if (statusParam && admin && !VALID_STATUSES.has(statusParam)) {
		return json({ error: 'Invalid status' }, { status: 400 });
	}
	const statusFilter = statusParam && admin ? statusParam : 'approved';
	const includeDupJoin = admin && statusFilter === 'pending';

	const missingOnly = url.searchParams.get('missingOnly') === 'true';

	const whereClauses = ['m.status = $1'];
	const params = [statusFilter];

	if (missingOnly) {
		whereClauses.push(`(m.image_url IS NULL OR m.image_url = '')`);
	}

	if (tag) {
		params.push(tag);
		whereClauses.push(`$${params.length} = ANY(m.tags)`);
	}

	if (neighborhood) {
		params.push(neighborhood);
		whereClauses.push(`m.neighborhood = $${params.length}`);
	} else if (bbox) {
		const [minLng, minLat, maxLng, maxLat] = bbox.split(',').map(Number);

		if ([minLng, minLat, maxLng, maxLat].some(isNaN)) {
			return json({ error: 'Invalid bbox' }, { status: 400 });
		}

		const p = params.length;
		params.push(minLng, minLat, maxLng, maxLat);
		whereClauses.push(`m.geom && ST_MakeEnvelope($${p + 1}, $${p + 2}, $${p + 3}, $${p + 4}, 4326)`);
	}

	const selectSql = includeDupJoin ? `${COLS}${PENDING_DUP_COLS}` : COLS;
	const joinSql = includeDupJoin ? `LEFT JOIN murals dup ON dup.id = m.duplicate_of` : '';
	const orderSql = includeDupJoin ? `ORDER BY m.created_at DESC` : '';

	try {
		const result = await query(
			`SELECT ${selectSql}
			 FROM murals m
			 ${joinSql}
			 WHERE ${whereClauses.join(' AND ')}
			 ${orderSql}
			 LIMIT 500`,
			params
		);

		return json(result.rows);
	} catch (err) {
		console.error('Murals query error:', err);
		return json({ error: 'Database error' }, { status: 500 });
	}
}

export async function POST({ request, getClientAddress }) {
	let body;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON payload' }, { status: 400 });
	}

	try {
		const { id } = body;

		if (!isValidId(id)) {
			return json({ error: 'Valid mural id required' }, { status: 400 });
		}

		// Duplicate flag prevention per IP
		const ip = getClientAddress();
		const pairKey = `${ip}:${id}`;
		if (flaggedPairs.has(pairKey)) {
			return json({ error: 'Already flagged' }, { status: 409 });
		}

		const result = await query(
			`UPDATE murals
			SET flag_count = flag_count + 1, flagged_at = NOW()
			WHERE id = $1
			RETURNING id, flag_count`,
			[id]
		);

		if (result.rows.length === 0) {
			return json({ error: 'Mural not found' }, { status: 404 });
		}

		flaggedPairs.add(pairKey);

		const { flag_count } = result.rows[0];

		// Auto-hide murals that reach the flag threshold
		if (flag_count >= FLAG_THRESHOLD) {
			await query(
				`UPDATE murals SET status = 'pending' WHERE id = $1 AND status = 'approved'`,
				[id]
			);
		}

		return json(result.rows[0]);
	} catch (err) {
		console.error('Flag mural error:', err);
		return json({ error: 'Database error' }, { status: 500 });
	}
}
