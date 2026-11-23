// The entries of the file against the findings `findingsOf` really makes, not hand-built ones: each
// of the seven danger codes is found from real changes, written as an entry, read back, and
// matched to exactly that finding, so a fact renamed in `findings/rules.ts` fails here

import { describe, expect, test } from 'bun:test';

import { DANGER_CHANGES } from '../findings/danger-changes.fixtures.ts';
import { findingsOf } from '../findings/rules.ts';
import type { Finding } from '../findings/types.ts';
import { DANGER_KEYS } from './constants.ts';
import { entryLines } from './entry-text.ts';
import { matchDangers } from './match.ts';
import { readAcceptances } from './read.ts';

// The findings of the real changes, a danger of every code among them
const FINDINGS = findingsOf([...DANGER_CHANGES]);

// The codes of the dangers among them, as text
const DANGER_CODES: string[] = FINDINGS.filter((finding) => finding.severity === 'danger').map(
  (finding) => finding.code
);

// The entries a finding's lines read back as, the reason written as a person would; the lines are
// a spec's own, so a file that has problems is a bug and throws
function entriesOf(finding: Finding) {
  const lines = entryLines([finding]).map((line) =>
    line.replace('<why it is safe>', 'Checked by hand.')
  );
  const read = readAcceptances(['dangers:', ...lines.map((line) => `  ${line}`), ''].join('\n'));
  if ('problems' in read) throw new Error(JSON.stringify(read.problems));
  return read.entries;
}

describe('the findings of real changes', () => {
  test('hold a danger of every code a file can name, and no other danger', () => {
    expect(DANGER_CODES.toSorted()).toEqual(Object.keys(DANGER_KEYS).toSorted());
  });

  test.each(FINDINGS.map((finding) => ({ code: finding.code, finding })))(
    'are accepted by exactly the entry written for the $code finding',
    ({ finding }) => {
      const entries = entriesOf(finding);

      const matched = matchDangers(FINDINGS, entries);

      expect(entries).toHaveLength(1);
      expect(matched.accepted.map((one) => one.finding)).toEqual([finding]);
    }
  );
});
