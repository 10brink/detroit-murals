// Automated tests for public SQL helpers that should only expose approved murals
import test from 'node:test';
import assert from 'node:assert/strict';
import {
	buildAreasQuery,
	buildNearbyMuralsQuery,
	buildNeighborhoodsQuery,
	PUBLIC_MURAL_STATUS
} from '../src/lib/public-queries.js';

test('areas query filters to approved murals and skips blank neighborhoods', () => {
	const sql = buildAreasQuery();

	assert.match(sql, new RegExp(`status = '${PUBLIC_MURAL_STATUS}'`));
	assert.match(sql, /neighborhood != ''/);
});

test('neighborhood boundary query filters to approved murals', () => {
	const sql = buildNeighborhoodsQuery();

	assert.match(sql, new RegExp(`status = '${PUBLIC_MURAL_STATUS}'`));
	assert.match(sql, /HAVING COUNT\(\*\) >= 3/);
});

test('nearby murals query filters to approved murals with photos and uses lng-first ST_MakePoint', () => {
	const sql = buildNearbyMuralsQuery();

	assert.match(sql, new RegExp(`status = '${PUBLIC_MURAL_STATUS}'`));
	assert.match(sql, /image_url IS NOT NULL/);
	assert.match(sql, /image_url != ''/);
	assert.match(sql, /ST_MakePoint\(\$1, \$2\)/);
	assert.match(sql, /ST_DWithin/);
	assert.doesNotMatch(sql, /\$4 = ANY\(tags\)/);

	const taggedSql = buildNearbyMuralsQuery({ hasTag: true });
	assert.match(taggedSql, /\$4 = ANY\(tags\)/);
});
