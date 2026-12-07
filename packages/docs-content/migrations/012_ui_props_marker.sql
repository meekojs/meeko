-- The guide of the components of UI (`docs/ui-api.md` and its translation) used to store the props
-- tables between two comments, written by a script. The render now injects them where the document
-- has the comment `<!-- ui-props -->`, and the repository no longer carries the guide, so no import
-- will ever bring the new text: the stored block is replaced by the marker here, in the base text
-- (with its hash) and in the published revision and the drafts, which the site shows or will show.
-- A revision has no hash of its own text, and its base_hash is the hash of the text it was written
-- from, so it stays. Archived revisions are history and keep what they had. Idempotent: a text
-- without the old block is left as it is.
UPDATE docs_sources
SET base_markdown = replaced.markdown,
    base_hash = encode(sha256(convert_to(replaced.markdown, 'UTF8')), 'hex')
FROM (
    SELECT id, regexp_replace(base_markdown, '<!-- ui-props:start -->.*<!-- ui-props:end -->', '<!-- ui-props -->') AS markdown
    FROM docs_sources
    WHERE site = 'site'
      AND source_file IN ('docs/ui-api.md', 'docs/en/ui-api.md')
      AND position('<!-- ui-props:start -->' IN base_markdown) > 0
) AS replaced
WHERE docs_sources.id = replaced.id;

UPDATE docs_revisions
SET markdown = regexp_replace(markdown, '<!-- ui-props:start -->.*<!-- ui-props:end -->', '<!-- ui-props -->')
WHERE status IN ('published', 'draft')
  AND position('<!-- ui-props:start -->' IN markdown) > 0
  AND source_id IN (
      SELECT id FROM docs_sources
      WHERE site = 'site'
        AND source_file IN ('docs/ui-api.md', 'docs/en/ui-api.md')
  );
