// The settings of bfloo/config.yaml's format: where every option is told

import type { VersionRange } from '@bfloo/database/connection/session';

import { MANUAL_FOLDER } from '../manual/constants.ts';
import type { ProblemDocs } from '../output/problem-list.ts';

/**
 * The PostgreSQL majors bfloo works with, the ends included (15 to 18, as of 2026-11-25): the
 * whole numbers a database's `postgres_version` takes, and the range `SUPPORTED_VERSIONS` hands
 * `@bfloo/database`, which is this very value, so the key, the `--postgres-version` option and a
 * server's own major are held to one range. Every major in it has an image (`POSTGRES_IMAGES`).
 */
export const POSTGRES_VERSIONS: VersionRange = { from: 15, to: 18 };

/**
 * Where every option of `bfloo/config.yaml` is told, for a person reading the file: the
 * repository's `manual/cli/config.md` on GitHub, until the manual has a site (as of 2026-11-21,
 * built from `MANUAL_FOLDER`). `bfloo init` writes this link into every config and its refusals,
 * so the page is kept true to the schema (`Config_Schema`) and the connection's rules: a change
 * to either changes the page too.
 */
export const CONFIG_DOCS = `${MANUAL_FOLDER}config.md`;

/**
 * What the last line of a config's problems says (`renderProblems`): the words, then the link of
 * {@link CONFIG_DOCS}.
 */
export const CONFIG_PROBLEM_DOCS: ProblemDocs = {
  see: 'See every config option:',
  url: CONFIG_DOCS
};
