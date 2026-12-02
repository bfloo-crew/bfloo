// The settings of where the user manual is: the one address every link to a page of it starts with

/**
 * The folder of the user manual on GitHub, with its closing slash, until the manual has a site
 * (as of 2026-11-21): every link to a page of `manual/cli/` is this and the page's name, so one
 * line moves them all when the manual does (`CONFIG_DOCS`, `FINDINGS_DOCS`, the help's `Manual`
 * line). It has an area of its own (as of 2026-11-23) because `review`, whose record a program
 * that draws nothing builds, links each finding to the manual and so may not import `output`,
 * where the constant used to sit; `config`, `acceptance` and `program` import it from here too.
 */
export const MANUAL_FOLDER = 'https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/';
