// The settings of bfloo/config.yaml's format: where every option is told

import { MANUAL_FOLDER } from '../output/constants.ts';

/**
 * Where every option of `bfloo/config.yaml` is told, for a person reading the file: the
 * repository's `manual/cli/config.md` on GitHub, until the manual has a site (as of 2026-11-21,
 * built from `MANUAL_FOLDER`). `bfloo init` writes this link into every config and its refusals,
 * so the page is kept true to the schema (`Config_Schema`) and the connection's rules: a change
 * to either changes the page too.
 */
export const CONFIG_DOCS = `${MANUAL_FOLDER}config.md`;
