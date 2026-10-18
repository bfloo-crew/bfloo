# The PostgreSQL the integration specs run against, pinned by digest. Nothing is built from this
# file: the test script reads the image from its FROM line, and Dependabot proposes the digest of
# each new build of the tag (.github/dependabot.yml)
FROM postgres:16-alpine@sha256:721873c34ceb9f8d8fc265984940dc982404c105f19ad51be9fdc5970a6080ea
