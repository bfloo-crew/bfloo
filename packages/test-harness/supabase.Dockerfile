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
FROM supabase/postgres:17.12.0.010@sha256:5831b31b5bf0b9f26106b370fd05c3675880eb5278e16776db453ecb8bc99b75
