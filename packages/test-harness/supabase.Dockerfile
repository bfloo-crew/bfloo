# Supabase's own PostgreSQL image, which the one spec that reads the platform's schemas from the
# real thing starts (`commands/review/supabase.docker.spec.ts` in the CLI package), pinned by the
# digest of its tag's multi-platform index (linux/amd64 and linux/arm64). Nothing is built from this
# file, and no test lane pulls the image: the spec runs only where `BFLOO_TEST_SUPABASE=1` is set,
# never in CI (docs/testing/README.md, "Supabase's image"), and reads its image from this FROM line,
# so the tag is written in one place (the spec's `version` is read from the tag's major). Dependabot
# proposes the digest of each new build of the tag and each newer tag (.github/dependabot.yml):
# the spec is run by hand on it before it is merged, and the new digest must list linux/amd64
# and linux/arm64 (`docker buildx imagetools inspect <image>`), as a single-platform digest fails
# on the other machines
FROM supabase/postgres:17.12.0.008@sha256:8a533c32c5387276d31945cc57e0dfb9687c42c8e94cf7106f26431444d688e8
