# The PgBouncer the CLI's specs of the throwaway database's lock run it through, in transaction mode
# and in statement mode (`pooler.fixtures.ts`, in the CLI package's `src/test/`), pinned by the
# digest of its tag's multi-platform index (linux/amd64 and linux/arm64). Nothing is built from this
# file, and the test script pulls no image for it: the specs' helper pulls the image the first time
# one starts it, and reads it from this FROM line, so the tag is written in one place. The image is
# edoburu/pgbouncer, a small Alpine build of PgBouncer configured by environment variables. A tag
# is a PgBouncer release and a rebuild counter (`v<pgbouncer>-p<n>`), and the counter moves
# without a PgBouncer release (as of 2026-11-28). Dependabot proposes newer tags
# (.github/dependabot.yml) but may skip a rebuild that changes only the counter, so the pin is read
# by hand when PgBouncer or the image's base has a security fix. The specs are run on a new tag
# before it is merged, and its digest must list linux/amd64 and linux/arm64
# (`docker buildx imagetools inspect <image>`), as a single-platform digest fails on the other
# machines. PgBouncer's major is chosen, never bumped into
FROM edoburu/pgbouncer:v1.26.1-p0@sha256:488422e38cff912895d0d65d8963fcd306e6ac589a724398b6eb8e294e94d624
