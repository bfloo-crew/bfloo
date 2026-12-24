// The Schemas block of a report's text, drawn once for `bfloo review` and `bfloo gate` (as of
// 2026-11-28): which schemas the run compared, in the config's order, and which it did not, in
// byte order, each list whole, wrapped by the terminal and never cut

import { asPath } from '@bfloo/words';

import { COLUMN_GAP, MARK_SLOT_WIDTH } from '../output/constants.ts';
import { columnLine } from '../output/layout.ts';
import { asDim, asDimTogether, asTogether, mark } from '../output/spans.ts';
import type { Line, Span } from '../output/types.ts';
import { CONFIG_FILE } from '../project/constants.ts';
import { listedOf } from '../review/schemas.ts';
import type { RecordSchemas } from '../review/types.ts';
import {
  comparedLabel,
  inNoDatabaseLabel,
  notComparedLabel,
  takenOffLabel
} from './scope-words.ts';

// The heading over the rows
const HEADING = 'Schemas';

// How far the rows are moved in under the heading, in spaces
const ROW_INDENT = 2;

// What stands between two names of a list: a space, then the dot and a space that stay with the
// name after them, so a wrapped line starts with the dot
const SEPARATOR = '·';

// A listed schema's name as a row shows it: plain, and, when the config lists it but no database
// has it, followed by the warning mark and its words, which wrapping keeps together with the mark
function comparedName(name: string, notFound: readonly string[]): Span[] {
  return notFound.includes(name)
    ? [name, ' ', mark('warn'), asTogether(` ${inNoDatabaseLabel()}`)]
    : [name];
}

// The listed schemas, the ones a database has in the config's order and then the ones none has,
// joined by dots, then the config's path in parentheses after three spaces
function comparedValue(schemas: RecordSchemas): Line {
  const names = listedOf(schemas).flatMap((name, index) => [
    ...(index === 0 ? [] : [' ', asTogether(`${SEPARATOR} `)]),
    ...comparedName(name, schemas.notFound)
  ]);
  return [...names, ' '.repeat(COLUMN_GAP), asDim('('), asPath(CONFIG_FILE), asDim(')')];
}

// The schemas not compared in byte order, dim, joined by dots, each name kept whole with the dot
// before it
function notComparedValue(names: readonly string[]): Line {
  return names.flatMap((name, index) =>
    index === 0 ? [asDimTogether(name)] : [asDim(' '), asDimTogether(`${SEPARATOR} ${name}`)]
  );
}

// The schemas a pull request took off the config's list, in the base's order, each a name kept
// whole with the dot before it, then what says who took them off and where
function takenOffValue(names: readonly string[]): Line {
  const listed = names.flatMap((name, index) => [
    ...(index === 0 ? [] : [' ', asTogether(`${SEPARATOR} `)]),
    name
  ]);
  return [
    ...listed,
    ' '.repeat(COLUMN_GAP),
    asDim('(by this pull request, in '),
    asPath(CONFIG_FILE),
    asDim(')')
  ];
}

/**
 * The Schemas block of a report: the heading `Schemas`, then a row for the schemas compared
 * (`✓ compared (2)`, the names in the config's order, those in no database last, and
 * `(bfloo/config.yaml)` after them) and a row for the ones not compared (`– not compared (8)`,
 * dim, in byte order). Names are joined by ` · `; a list that does not fit is wrapped whole, each
 * continuation line starting with its dot under the first name, never cut to "and N more". The
 * labels share one width, so the names start in one column. A review whose pull request took
 * schemas off the config's list has a third row, `⚠ taken off (1)`, the names in the base's order
 * and `(by this pull request, in bfloo/config.yaml)` after them (as of 2026-12-24): a notice, no
 * danger. A row with no schema is left out. A listed schema that none of the databases has (`notFound`) is marked on its row
 * (`pubic ⚠ in no database`); its line under the block is `schemaTypoLines`'s.
 *
 * @param schemas - The schemas the run compared and did not ({@link RecordSchemas}).
 * @returns The lines, none when the run has no schema to name.
 */
export function schemasLines(schemas: RecordSchemas): Line[] {
  // 1. Each row's label, its mark and its words, and the width the rows' labels share: the indent,
  // the widest mark and label, and the gap
  const listed = listedOf(schemas);
  const hasCompared = listed.length > 0;
  const hasOthers = schemas.notCompared.length > 0;
  const comparedWords = comparedLabel(listed.length);
  const othersWords = notComparedLabel(schemas.notCompared.length);
  const takenOff = schemas.removed ?? [];
  const hasTakenOff = takenOff.length > 0;
  const takenOffWords = takenOffLabel(takenOff.length);
  const widest = Math.max(
    hasCompared ? comparedWords.length : 0,
    hasOthers ? othersWords.length : 0,
    hasTakenOff ? takenOffWords.length : 0
  );
  const width = ROW_INDENT + MARK_SLOT_WIDTH + widest + COLUMN_GAP;

  // 2. The rows that have a schema to name
  const rows: Line[] = [];
  if (hasCompared) {
    rows.push(
      columnLine(
        [' '.repeat(ROW_INDENT), mark('ok'), ` ${comparedWords}`],
        width,
        comparedValue(schemas)
      )
    );
  }
  if (hasOthers) {
    rows.push(
      columnLine(
        [' '.repeat(ROW_INDENT), mark('skip'), asDim(` ${othersWords}`)],
        width,
        notComparedValue(schemas.notCompared)
      )
    );
  }
  if (hasTakenOff) {
    rows.push(
      columnLine(
        [' '.repeat(ROW_INDENT), mark('warn'), ` ${takenOffWords}`],
        width,
        takenOffValue(takenOff)
      )
    );
  }

  // 3. Under its heading, or nothing for a run with no schema
  return rows.length === 0 ? [] : [[HEADING], ...rows];
}
