// The schemas a run compared and did not, as the pull request comment says them under the
// direction (as of 2026-11-28): the terminal's Schemas block in two lines of Markdown, each name in
// a code span, and under them the lines of a listed schema that no database has

import { CONFIG_FILE } from '../project/constants.ts';
import { inlineCode } from '../review/inline-code.ts';
import { listedOf } from '../review/schemas.ts';
import type { RecordSchemas } from '../review/types.ts';
import { schemaTypoMarkdown } from './config-notes-markdown.ts';
import { COMMENT_MARKS, COMMENT_WRAP_WIDTH } from './constants.ts';
import { wrappedMarkdown } from './markdown-wrap.ts';
import { comparedLabel, inNoDatabaseLabel, notComparedLabel } from './scope-words.ts';

// What stands between two names of a list
const SEPARATOR = ' · ';

// A listed schema's name: in a code span, and, when the config lists it but no database has it,
// followed by the comment's warning mark and its words
function comparedName(name: string, notFound: readonly string[]): string {
  return notFound.includes(name)
    ? `${inlineCode(name)} ${COMMENT_MARKS.warn} _${inNoDatabaseLabel()}_`
    : inlineCode(name);
}

/**
 * The comment's two lines of schemas, a blank line between them, as wrapped lines of source:
 * `**Schemas compared (2):** `public` · `app` _(bfloo/config.yaml)_`, the names in the config's
 * order, those that no database has last, each marked (`` `pubic` ⚠️ _in no database_ ``), then,
 * in italic, `_Schemas not compared (8): `auth` · `extensions` · …_`, in byte order, each list
 * whole. A line
 * with no schema is left out. Under them, after a blank line, a warning line for each schema that
 * no database has and the link to the config's page once (`schemaTypoMarkdown`).
 *
 * @param schemas - The schemas the run compared and did not ({@link RecordSchemas}).
 * @returns The lines, none when the run has no schema to name.
 */
export function schemasMarkdown(schemas: RecordSchemas): string[] {
  // 1. Each line that has a schema to name
  const listed = listedOf(schemas);
  const compared =
    listed.length === 0
      ? []
      : [
          `**Schemas ${comparedLabel(listed.length)}:** ${listed
            .map((name) => comparedName(name, schemas.notFound))
            .join(SEPARATOR)} _(${CONFIG_FILE})_`
        ];
  const others =
    schemas.notCompared.length === 0
      ? []
      : [
          `_Schemas ${notComparedLabel(schemas.notCompared.length)}: ${schemas.notCompared
            .map((name) => inlineCode(name))
            .join(SEPARATOR)}_`
        ];

  // 2. Wrapped as the comment's other lines are, a blank line between the two
  const lines = [...compared, ...others].flatMap((text, index) => [
    ...(index === 0 ? [] : ['']),
    ...wrappedMarkdown(text, COMMENT_WRAP_WIDTH, '')
  ]);

  // 3. The lines of a listed schema in no database, a blank line under the two
  const typos = schemaTypoMarkdown(schemas.notFound);
  return typos.length === 0 ? lines : [...lines, '', ...typos];
}
