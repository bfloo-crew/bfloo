# The PostgreSQL servers the integration specs run against, one stage for each major the tests run
# on, 15 to 18, each pinned by the digest of its tag's multi-platform index. Nothing is built from
# this file: the test script reads the four images from its FROM lines (`imagesFrom`, in
# src/harness-env.ts, which refuses anything but these four stages, each in order, with a digest and
# the major its name says), and Dependabot proposes the digest of each new build of a tag
# (.github/dependabot.yml). The majors are chosen, never bumped: a new one is a decision made here
FROM postgres:15-alpine@sha256:e18480a22d6e48f4d816a6696769b1ec09ac73a824c5649e49c7d8b684913f3d AS pg15
FROM postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d AS pg16
FROM postgres:17-alpine@sha256:f9cf3e1f0066f0eb0c48707d864f0ac5941e9ff454a072077d97a4d278d07d73 AS pg17
FROM postgres:18-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71 AS pg18
