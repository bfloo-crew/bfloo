// `afterDangersLines` and `entryTotal`: what the approver is to check, the next step of a failed
// review, and the entries to copy, folded, each under the number its danger has in the Dangers
// group, and cut to the first ones when the comment is too long

import { describe, expect, test } from 'bun:test';

import { type Accepting, acceptingOf, NO_ACCEPTING } from '../acceptance/accepting.ts';
import { ACCEPTED_DANGERS_DOCS } from '../acceptance/constants.ts';
import { DANGERS, entryFor } from '../acceptance/match.fixtures.ts';
import { matchDangers } from '../acceptance/match.ts';
import { readAcceptances } from '../acceptance/read.ts';
import { dangerSignature } from '../acceptance/rules.ts';
import type { AcceptedDanger } from '../acceptance/types.ts';
import type { Finding } from '../findings/types.ts';
import { at, found, recordOf } from '../review/review.fixtures.ts';
import type { ReviewRecord } from '../review/types.ts';
import { afterDangersLines, entryTotal } from './comment-dangers.ts';
import { commentItems } from './comment-items.ts';

// The file at the repository's root
const FILE = 'bfloo/accepted-dangers.yaml';

// A review of the findings against the entries of a file, as `bfloo review` builds it, and the
// lines that follow its Dangers group
function reviewed(
  findings: Finding[],
  entries: AcceptedDanger[],
  options: {
    earlier?: number[];
    withdrawn?: number[];
    exists?: boolean;
    database?: string;
    schemas?: string[];
    file?: string;
  } = {}
): { lines: string[]; record: ReviewRecord; accepting: Accepting } {
  const path = options.file ?? FILE;
  const { accepted, accepting } = acceptingOf({
    file: {
      entries,
      earlier: entries
        .filter(({ line }) => (options.earlier ?? []).includes(line))
        .map(dangerSignature),
      withdrawn: entries
        .filter(({ line }) => (options.withdrawn ?? []).includes(line))
        .map(dangerSignature),
      path,
      shown: path,
      ...(options.exists === undefined ? {} : { exists: options.exists })
    },
    findings,
    ...(options.database === undefined
      ? {}
      : { database: options.database, entryDatabase: options.database })
  });
  const record = recordOf({
    findings,
    accepted,
    ...(options.schemas === undefined
      ? {}
      : { schemas: { compared: options.schemas, notCompared: [], notFound: [] } })
  });
  const dangers = commentItems(record, accepting).find(({ group }) => group === 'danger');
  return { lines: afterDangersLines(record, accepting, dangers?.items ?? []), record, accepting };
}

// An entry accepting `column-dropped`, with a reason
function dropping(reason: string): AcceptedDanger {
  return { ...entryFor('column-dropped'), reason };
}

// The lines of the first fenced block, between its fences
function fenced(lines: string[]): string[] {
  const open = lines.findIndex((line) => line.startsWith('```'));
  const close = lines.findIndex((line, at_) => at_ > open && /^`{3,}$/.test(line));
  return lines.slice(open + 1, close);
}

// How many of the findings the lines of a yaml block accept when written in the file with a
// reason, the file's own first line as the block has it or `dangers:` put before it
function acceptedBy(findings: Finding[], block: string[]): number {
  const filled = block.map((line) => line.replace('<why it is safe>', 'Because.'));
  const text = block[0] === 'dangers:' ? filled : ['dangers:', ...filled];
  const read = readAcceptances(`${text.join('\n')}\n`);
  return 'entries' in read ? matchDangers(findings, read.entries).accepted.length : -1;
}

// A column dropped in a table of a schema, a danger the file can name
function dropped(table: string, schema: string): Finding {
  return found(
    'column-dropped',
    'danger',
    'c',
    { type: 'text', virtual: false },
    at(table, schema)
  );
}

describe('afterDangersLines', () => {
  test('says nothing after a pass that accepted nothing', () => {
    expect(afterDangersLines(recordOf(), NO_ACCEPTING, [])).toEqual([]);
  });

  test('tells the approver what a pass accepts, and no next step', () => {
    const { lines } = reviewed([DANGERS['column-dropped']], [dropping('Unused.')]);

    expect(lines).toEqual([
      '**This pull request accepts 1 danger.** Approve it only if each reason holds.',
      ''
    ]);
  });

  test('counts only the dangers new entries accept in that line', () => {
    const { lines } = reviewed(
      [DANGERS['column-dropped'], DANGERS['table-dropped']],
      [dropping('Unused.'), { ...entryFor('table-dropped'), line: 9 }],
      { earlier: [9] }
    );

    expect(lines[0]).toBe(
      '**This pull request accepts 1 danger.** Approve it only if each reason holds.'
    );
  });

  test('tells the approver what an earlier entry accepts, in the plural for several', () => {
    const one = reviewed([DANGERS['column-dropped']], [dropping('Unused.')], { earlier: [5] });
    const two = reviewed(
      [DANGERS['column-dropped'], DANGERS['table-dropped']],
      [dropping('Unused.'), { ...entryFor('table-dropped'), line: 9 }],
      { earlier: [5, 9] }
    );

    expect(one.lines).toEqual([
      '**1 danger is accepted by an entry from before this pull request.** Check that its reason still holds for this change.',
      ''
    ]);
    expect(two.lines[0]).toBe(
      '**2 dangers are accepted by an entry from before this pull request.** Check that their reason still holds for this change.'
    );
  });

  test('says both lines when new and earlier entries accept, each counting its own', () => {
    const { lines } = reviewed(
      [DANGERS['column-dropped'], DANGERS['table-dropped']],
      [dropping('Unused.'), { ...entryFor('table-dropped'), line: 9 }],
      { earlier: [9] }
    );

    expect(lines.filter((line) => line.startsWith('**'))).toHaveLength(2);
    expect(lines[0]).toContain('accepts 1 danger');
    expect(lines[2]).toContain('1 danger is accepted by an entry from before');
  });

  test('puts the approver’s lines before the next step of a failed review', () => {
    const { lines } = reviewed(
      [DANGERS['column-dropped'], DANGERS['table-dropped']],
      [dropping('Unused.')]
    );

    expect(lines.findIndex((line) => line.startsWith('**This pull'))).toBeLessThan(
      lines.findIndex((line) => line.startsWith('**Next:**'))
    );
  });

  test('says the next step of a failed review with the entries to copy folded under it', () => {
    const { lines } = reviewed([DANGERS['column-dropped']], []);

    expect(lines).toEqual([
      `**Next:** fix the danger, or accept it by adding this entry to \`bfloo/accepted-dangers.yaml\` ([how to accept a danger](${ACCEPTED_DANGERS_DOCS})).`,
      '',
      '<details>',
      '<summary>Entries to copy into <code>bfloo/accepted-dangers.yaml</code></summary>',
      '',
      '```yaml',
      '  # Danger 1',
      '  - code: column-dropped',
      '    schema: public',
      '    table: users',
      '    column: nickname',
      '    reason: <why it is safe>',
      '```',
      '',
      '</details>',
      ''
    ]);
  });

  test('says the dangers and the entries in the plural for several', () => {
    const { lines } = reviewed([DANGERS['column-dropped'], DANGERS['table-dropped']], []);

    expect(lines[0]).toBe(
      `**Next:** fix the dangers, or accept them by adding these entries to \`bfloo/accepted-dangers.yaml\` ([how to accept a danger](${ACCEPTED_DANGERS_DOCS})).`
    );
  });

  test('counts only the dangers no entry accepts in the next step, and copies only their entries', () => {
    const { lines } = reviewed(
      [DANGERS['column-dropped'], DANGERS['table-dropped']],
      [dropping('Unused.')]
    );

    expect(lines.find((line) => line.startsWith('**Next:**'))).toContain(
      'fix the danger, or accept it'
    );
    expect(fenced(lines)).toEqual([
      '  # Danger 2',
      '  - code: table-dropped',
      '    schema: public',
      '    table: users',
      '    reason: <why it is safe>'
    ]);
  });

  test('copies no entry for a danger the base branch removed the entry of, and the others’ all the same', () => {
    const { lines } = reviewed(
      [DANGERS['column-dropped'], DANGERS['table-dropped']],
      [dropping('Unused.')],
      { withdrawn: [entryFor('column-dropped').line] }
    );

    expect(fenced(lines)).toEqual([
      '  # Danger 2',
      '  - code: table-dropped',
      '    schema: public',
      '    table: users',
      '    reason: <why it is safe>'
    ]);
  });

  test('puts each entry under the number its danger has in the group, which follows the config’s schemas', () => {
    // The diff has `trading` before `ref`, the config `ref` before `trading`: the Dangers group
    // lists `ref`'s danger first, so it is Danger 1 although its entry is second
    const findings = [dropped('orders', 'trading'), dropped('sides', 'ref')];
    const { lines } = reviewed(findings, [], { schemas: ['ref', 'trading'] });

    expect(fenced(lines)).toEqual([
      '  # Danger 1',
      '  - code: column-dropped',
      '    schema: ref',
      '    table: sides',
      '    column: c',
      '    reason: <why it is safe>',
      '  # Danger 2',
      '  - code: column-dropped',
      '    schema: trading',
      '    table: orders',
      '    column: c',
      '    reason: <why it is safe>'
    ]);
  });

  test('numbers an entry by its place in the group, accepted dangers counted', () => {
    const findings = [
      DANGERS['column-dropped'],
      DANGERS['table-dropped'],
      DANGERS['not-null-added']
    ];
    const { lines } = reviewed(findings, [dropping('Unused.')]);

    expect(fenced(lines).filter((line) => line.startsWith('  #'))).toEqual([
      '  # Danger 2',
      '  # Danger 3'
    ]);
  });

  test('says to create the file when the head commit has none, the block the whole file', () => {
    const existing = reviewed([DANGERS['column-dropped']], [], { exists: true });
    const created = reviewed([DANGERS['column-dropped']], [], { exists: false });

    expect(created.lines[0]).toBe(
      `**Next:** fix the danger, or accept it by creating \`bfloo/accepted-dangers.yaml\` with this entry ([how to accept a danger](${ACCEPTED_DANGERS_DOCS})).`
    );
    expect(fenced(created.lines)).toEqual(['dangers:', ...fenced(existing.lines)]);
  });

  test('names the file by its path from the repository’s root and escapes it in the summary', () => {
    const { lines } = reviewed([DANGERS['column-dropped']], [], {
      file: 'apps/<api>&co/bfloo/accepted-dangers.yaml'
    });

    expect(lines[0]).toContain('`apps/<api>&co/bfloo/accepted-dangers.yaml`');
    expect(lines).toContain(
      '<summary>Entries to copy into <code>apps/&lt;api&gt;&amp;co/bfloo/accepted-dangers.yaml</code></summary>'
    );
  });

  test('names the database in each entry when the run named one', () => {
    const { lines } = reviewed([DANGERS['column-dropped']], [], { database: 'analytics' });

    expect(fenced(lines)).toContain('    database: analytics');
  });

  test('says only to fix the dangers when there is no entry to copy, with no fold and no link', () => {
    const record = recordOf({ findings: [DANGERS['column-dropped']] });

    expect(afterDangersLines(record, NO_ACCEPTING, [])).toEqual(['**Next:** fix the danger.', '']);
  });

  test('gives entries that, pasted in the file, accept the dangers they were made for', () => {
    const findings = [
      DANGERS['column-dropped'],
      DANGERS['type-changed'],
      DANGERS['enum-label-removed']
    ];
    const { lines } = reviewed(findings, []);

    expect(acceptedBy(findings, fenced(lines))).toBe(3);
  });

  test('gives a new file that, written as it is, accepts the dangers it was made for', () => {
    const findings = [DANGERS['column-dropped'], DANGERS['type-changed']];
    const { lines } = reviewed(findings, [], { exists: false });

    expect(fenced(lines)[0]).toBe('dangers:');
    expect(acceptedBy(findings, fenced(lines))).toBe(2);
  });

  test('fences the entries longer than any backtick run inside them', () => {
    const { lines } = reviewed([found('table-dropped', 'danger', null, {}, at('a```b'))], []);

    expect(lines).toContain('````yaml');
  });

  test('never names the option that accepts at deploy', () => {
    const { lines } = reviewed([DANGERS['column-dropped']], []);

    expect(lines.join('\n')).not.toContain('--accept-danger');
    expect(lines.join('\n')).not.toContain('at deploy');
  });

  test('is a bug, and throws, when the entries are not those of the dangers no entry accepts', () => {
    const record = recordOf({ findings: [DANGERS['column-dropped'], DANGERS['table-dropped']] });
    const accepting: Accepting = {
      ...NO_ACCEPTING,
      entries: ['- code: column-dropped', '  schema: public']
    };

    expect(() => afterDangersLines(record, accepting, [])).toThrow(
      'entries to copy: 1, dangers that no entry accepts: 2'
    );
  });

  test('says nothing to the approver of a danger only the option accepted, which has no entry', () => {
    const made = recordOf({ findings: [DANGERS['column-dropped']] });
    const record: ReviewRecord = {
      ...made,
      outcome: 'passed',
      findings: made.findings.map((finding) => ({ ...finding, accepted: { by: 'flag' } as const })),
      counts: { ...made.counts, accepted: 1 }
    };

    expect(afterDangersLines(record, NO_ACCEPTING, [])).toEqual([]);
  });

  describe('the entries cut to the first ones', () => {
    // Three dangers no entry accepts, and the lines after them showing the given number of entries
    function cutTo(shown: number, options: { exists?: boolean } = {}): string[] {
      const findings = [
        DANGERS['column-dropped'],
        DANGERS['table-dropped'],
        DANGERS['not-null-added']
      ];
      const { record, accepting } = reviewed(findings, [], options);
      const dangers = commentItems(record, accepting).find(({ group }) => group === 'danger');
      return afterDangersLines(record, accepting, dangers?.items ?? [], shown);
    }

    test('keeps the first entries whole and ends the block with a comment that counts the rest', () => {
      const block = fenced(cutTo(1));

      expect(block.filter((line) => line.startsWith('  # Danger'))).toEqual(['  # Danger 1']);
      expect(block.at(-1)).toBe("  # and 2 more entries, in this run's job summary");
    });

    test('ends the block with a comment that only counts in the job summary’s text', () => {
      const findings = [DANGERS['column-dropped'], DANGERS['table-dropped']];
      const { record, accepting } = reviewed(findings, []);
      const dangers = commentItems(record, accepting).find(({ group }) => group === 'danger');
      const lines = afterDangersLines(record, accepting, dangers?.items ?? [], 1, true);

      expect(fenced(lines).at(-1)).toBe('  # and 1 more entries');
    });

    test('keeps the next step and the fold when no entry is shown, the block the comment alone', () => {
      const lines = cutTo(0);

      expect(lines.some((line) => line.startsWith('**Next:**'))).toBe(true);
      expect(fenced(lines)).toEqual(["  # and 3 more entries, in this run's job summary"]);
    });

    test('keeps `dangers:` first for a new file, and the comment inside the entries’ indent', () => {
      expect(fenced(cutTo(0, { exists: false }))).toEqual([
        'dangers:',
        "  # and 3 more entries, in this run's job summary"
      ]);
    });

    test('says nothing of more when every entry is shown, or more are asked for than there are', () => {
      expect(fenced(cutTo(3)).join('\n')).not.toContain('more entries');
      expect(fenced(cutTo(10)).join('\n')).not.toContain('more entries');
    });
  });
});

describe('entryTotal', () => {
  test('counts the entries to copy', () => {
    const { accepting } = reviewed([DANGERS['column-dropped'], DANGERS['table-dropped']], []);

    expect(entryTotal(accepting)).toBe(2);
  });

  test('counts none when every danger is accepted or there is nothing to copy', () => {
    expect(entryTotal(NO_ACCEPTING)).toBe(0);
    expect(entryTotal(reviewed([DANGERS['column-dropped']], [dropping('Unused.')]).accepting)).toBe(
      0
    );
  });
});
