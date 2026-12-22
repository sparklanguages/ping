-- Best match (#205): a match in a Thread's title ranks above one in its text, and a match in a
-- Channel's name above one in its description. ts_rank reads that from the weights stored in
-- the vector, so the title and name get A and the rest D, the weight a Thread Response's
-- words already have. Hand-written in place of the generated drop and re-add, like 0019,
-- which would also have dropped the GIN indexes.
--
-- Rewrites both tables and rebuilds their indexes in place. The previous release's code only
-- matches against search, which weights don't change, so it works against either expression.
ALTER TABLE "channel" ALTER COLUMN "search" SET EXPRESSION AS (setweight(to_tsvector('english', name), 'A') || setweight(to_tsvector('english', description), 'D'));--> statement-breakpoint
ALTER TABLE "thread" ALTER COLUMN "search" SET EXPRESSION AS (setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', public.text_without_mentions(body_text, body)), 'D'));
