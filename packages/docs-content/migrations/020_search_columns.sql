-- What a search reads of every page that matches, computed once when the page is stored instead of in
-- each search: parsing a text and opening a payload are what a search costs. Additive: generated
-- columns, that PostgreSQL also fills for the pages that exist, and no writer names.
ALTER TABLE docs_pages
    -- The words of the text in the configuration of its language, and as they are written.
    ADD COLUMN IF NOT EXISTS search_stems tsvector GENERATED ALWAYS AS (CASE WHEN locale = 'es' THEN to_tsvector('spanish', searchable_text) ELSE to_tsvector('english', searchable_text) END) STORED,
    ADD COLUMN IF NOT EXISTS search_words tsvector GENERATED ALWAYS AS (to_tsvector('simple', searchable_text)) STORED,
    -- The title of the page in lower case.
    ADD COLUMN IF NOT EXISTS search_name text GENERATED ALWAYS AS (lower(COALESCE(payload #>> '{doc,title}', payload #>> '{written,title}', payload #>> '{page,name}', payload #>> '{head,title}', ''))) STORED,
    -- Whether it is made from the code, without a written page.
    ADD COLUMN IF NOT EXISTS search_generated boolean GENERATED ALWAYS AS (jsonb_typeof(payload -> 'page') IS NOT DISTINCT FROM 'object') STORED;
