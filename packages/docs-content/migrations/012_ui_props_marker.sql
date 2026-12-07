-- The guide of the components of UI (`docs/ui-api.md` and its translation) used to store the props
-- tables between two comments, written by a script. The render now injects them where the document
-- has the comment `<!-- ui-props -->`, and the repository no longer carries the guide, so no import
-- will ever bring the new text: the stored block is replaced by the marker here. Only the base text
-- changes, with its hash; a published revision keeps what its author wrote. Idempotent: a text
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
