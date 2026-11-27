-- Migration 004 — enables pgvector and adds SigLIP/DINOv2 embeddings, auto-tags, and submission screening metadata

CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE murals
	ADD COLUMN IF NOT EXISTS siglip_embedding vector(768),
	ADD COLUMN IF NOT EXISTS dinov2_embedding vector(384),
	ADD COLUMN IF NOT EXISTS tags TEXT[] DEFAULT '{}',
	ADD COLUMN IF NOT EXISTS tag_scores JSONB DEFAULT '{}'::jsonb,
	ADD COLUMN IF NOT EXISTS mural_score REAL,
	ADD COLUMN IF NOT EXISTS duplicate_of INTEGER REFERENCES murals(id) ON DELETE SET NULL,
	ADD COLUMN IF NOT EXISTS duplicate_score REAL,
	ADD COLUMN IF NOT EXISTS duplicate_distance_m REAL,
	ADD COLUMN IF NOT EXISTS embeddings_updated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS murals_siglip_hnsw_idx
	ON murals USING hnsw (siglip_embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS murals_dinov2_hnsw_idx
	ON murals USING hnsw (dinov2_embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS murals_tags_gin_idx
	ON murals USING GIN (tags);
