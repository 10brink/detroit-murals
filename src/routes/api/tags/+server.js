// GET /api/tags — returns auto-generated mural style/theme tags with counts of approved murals
import { json } from '@sveltejs/kit';
import { query } from '$lib/db.js';
import { MURAL_TAG_MAP } from '$lib/vision-config.js';
import { PUBLIC_MURAL_STATUS } from '$lib/public-queries.js';

export async function GET() {
	try {
		const result = await query(
			`SELECT tag, COUNT(*)::int AS count
			 FROM murals, unnest(tags) AS tag
			 WHERE status = $1
			 GROUP BY tag
			 ORDER BY count DESC, tag ASC`,
			[PUBLIC_MURAL_STATUS]
		);

		const tags = result.rows
			.filter((r) => MURAL_TAG_MAP[r.tag])
			.map((r) => ({
				id: r.tag,
				label: MURAL_TAG_MAP[r.tag].label,
				count: r.count
			}));

		return json(tags);
	} catch (err) {
		console.error('Tags query error:', err);
		return json({ error: 'Database error' }, { status: 500 });
	}
}
