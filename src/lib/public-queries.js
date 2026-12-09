// Public query helpers — keep moderation-only murals out of neighborhood counts and polygons
export const PUBLIC_MURAL_STATUS = 'approved';

export function buildAreasQuery() {
	return `
		SELECT neighborhood, COUNT(*) AS count
		FROM murals
		WHERE status = '${PUBLIC_MURAL_STATUS}'
			AND neighborhood IS NOT NULL
			AND neighborhood != ''
		GROUP BY neighborhood
		ORDER BY neighborhood
	`;
}

export function buildNeighborhoodsQuery() {
	return `
		SELECT
			neighborhood,
			COUNT(*) AS count,
			ST_AsGeoJSON(
				ST_Buffer(
					ST_ConvexHull(ST_Collect(geom)),
					0.002
				)
			) AS geojson
		FROM murals
		WHERE status = '${PUBLIC_MURAL_STATUS}'
			AND neighborhood IS NOT NULL
			AND neighborhood != ''
		GROUP BY neighborhood
		HAVING COUNT(*) >= 3
		ORDER BY neighborhood
	`;
}

export function buildNearbyMuralsQuery({ hasTag = false } = {}) {
	const tagClause = hasTag ? '\n\t\t\tAND $4 = ANY(tags)' : '';
	return `
		SELECT
			id,
			ST_X(geom) AS lng,
			ST_Y(geom) AS lat,
			ROUND(
				ST_Distance(
					geom::geography,
					ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
				)::numeric,
				0
			)::float AS distance_m
		FROM murals
		WHERE status = '${PUBLIC_MURAL_STATUS}'
			AND geom IS NOT NULL
			AND image_url IS NOT NULL
			AND image_url != ''
			AND ST_DWithin(
				geom::geography,
				ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
				$3
			)${tagClause}
		ORDER BY ST_Distance(
			geom::geography,
			ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
		) ASC
		LIMIT 1
	`;
}
