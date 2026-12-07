// The settings of how a version is told from a development build's, and where a development build
// reads from: what `releaseRef` is made from (as of 2026-12-07)

/**
 * The ref a development build reads from, the one place a build with no release tag looks for what
 * a release finds at its tag: the repository's main branch. The manual's pages and the comment's
 * images are read there (as of 2026-12-07).
 */
export const DEV_REF = 'main';

/**
 * The suffix of a development build's version (`0.0.0-dev`), which reads from `DEV_REF`. Only a
 * version that ends in exactly this counts: `0.1.0-dev.1` or `0.1.0-develop` is read at its own
 * tag.
 */
export const DEV_VERSION_SUFFIX = '-dev';
