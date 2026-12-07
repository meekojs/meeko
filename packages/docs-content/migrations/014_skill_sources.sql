-- The hand-written files of the agent skill (`plugins/meeko/skills/meeko`: `SKILL.md` and
-- `references/*.md`) become documents of the database, a new `kind`: `skill`. The files in Git are an
-- export of them from now on. A skill document is stored as a source of the `site` in English
-- (`locale = 'en'`, since that is the language it is written in) with no Spanish original: the other
-- constraints already allow it (`docs_sources_translation` accepts `en` for a non-page of `site`,
-- `docs_sources_source_hash` accepts a NULL hash, `docs_sources_markdown` wants the file, text and hash
-- that every Markdown source has, and the `source_file` pattern takes `plugins/…/SKILL.md`), so only the
-- list of kinds changes. Its URL path is `/skill/<file without .md>`, outside `/docs`, so it never
-- meets the page of a guide; the site, the translations and the snapshots ignore this kind.
-- Idempotent: the constraint is dropped and added again with the longer list, and no row changes.
ALTER TABLE docs_sources DROP CONSTRAINT IF EXISTS docs_sources_kind_check;
ALTER TABLE docs_sources ADD CONSTRAINT docs_sources_kind_check CHECK (kind IN ('guide', 'reference', 'page', 'skill'));
