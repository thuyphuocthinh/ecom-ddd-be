CREATE EXTENSION IF NOT EXISTS unaccent;

-- Wrapper IMMUTABLE để dùng hợp lệ trong GENERATED STORED column và GIN index
CREATE OR REPLACE FUNCTION public.immutable_unaccent(text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
STRICT
AS $$
  SELECT public.unaccent('public.unaccent', $1);
$$;

DROP INDEX IF EXISTS "KnowledgeChunk_searchVector_idx";
ALTER TABLE "KnowledgeChunk" DROP COLUMN IF EXISTS "searchVector";

ALTER TABLE "KnowledgeChunk"
  ADD COLUMN "searchVector" tsvector GENERATED ALWAYS AS (
    to_tsvector(
      'simple'::regconfig,
      public.immutable_unaccent(((COALESCE("heading", ''::character varying))::text || ' '::text) || COALESCE("content", ''::text))
    )
  ) STORED;

CREATE INDEX "KnowledgeChunk_searchVector_idx"
  ON "KnowledgeChunk" USING GIN ("searchVector");

CREATE INDEX "KnowledgeChunk_heading_unaccent_trgm_idx"
  ON "KnowledgeChunk" USING GIN ((public.immutable_unaccent(("heading")::text)) gin_trgm_ops);

CREATE INDEX "KnowledgeChunk_content_unaccent_trgm_idx"
  ON "KnowledgeChunk" USING GIN ((public.immutable_unaccent("content")) gin_trgm_ops);
