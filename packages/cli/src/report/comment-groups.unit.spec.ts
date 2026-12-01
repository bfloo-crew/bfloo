// `groupLines` and `moreLine`: each group as a level-3 title with its icon and count, a level-4
// heading for each schema, the items as one numbered list whose numbers run through the group, the
// rule between the judged groups and the plain ones, the lines after the dangers, and the cut

import { describe, expect, test } from 'bun:test';

import { DANGERS } from '../acceptance/match.fixtures.ts';
import { recordOf } from '../review/review.fixtures.ts';
import type { RecordFinding } from '../review/types.ts';
import { groupLines, moreLine } from './comment-groups.ts';
import type { CommentItem, CommentItems } from './comment-items.ts';
import type { CommentGroup } from './types.ts';

// The address a development build's title icons are read from
const ICONS = 'https://raw.githubusercontent.com/Bfloo-App/bfloo/main/assets/comment';

// A title as the comment writes it: the group's icon with its alternative text, then the words
function title(icon: string, alt: string, words: string): string {
  return `### <picture><img src="${ICONS}/${icon}-title.svg" width="19" height="22" align="absmiddle" alt="${alt}"></picture> ${words}`;
}

// An item with the given text in a schema, and notes under it
function item(text: string, schema = 'public', notes: string[] = []): CommentItem {
  return { schema, text, notes };
}

// A group with items of the given texts, all in the one schema
function group(name: CommentGroup, ...texts: string[]): CommentItems {
  return { group: name, items: texts.map((text) => item(text)) };
}

// The finding of a record that accepts it, as a danger's item holds it
function acceptedFinding(): RecordFinding {
  const finding = DANGERS['column-dropped'];
  const record = recordOf({
    findings: [finding],
    accepted: [
      {
        finding,
        match: 'exact',
        entry: { path: 'bfloo/accepted-dangers.yaml', line: 5, reason: 'Safe.', new: true }
      }
    ]
  });
  const [one] = record.findings;
  if (one === undefined) throw new Error('the record has no finding');
  return one;
}

// Room for any list a test draws
const ROOM = 60000;

describe('moreLine', () => {
  test('counts the items a cut leaves out and says the record holds them', () => {
    expect(moreLine(12)).toBe('- and 12 more, see the review record');
  });
});

describe('groupLines', () => {
  test('draws nothing for no group', () => {
    expect(groupLines([], '0.0.0-dev', ROOM, [])).toEqual([]);
  });

  test('draws a group as its title, the heading of its schema and its numbered items', () => {
    expect(groupLines([group('danger', 'One.', 'Two.')], '0.0.0-dev', ROOM, [])).toEqual([
      title('danger', 'Danger', '2 Dangers'),
      '',
      '#### Changes to `public` schema',
      '',
      '1. One.',
      '',
      '2. Two.',
      ''
    ]);
  });

  test('says the singular for one item, and a group of changes by its own word', () => {
    const lines = groupLines(
      [group('warning', 'One.'), group('note', 'A.', 'B.'), group('added', 'X.')],
      '0.0.0-dev',
      ROOM,
      []
    );

    expect(lines.filter((line) => line.startsWith('### '))).toEqual([
      title('warning', 'Warning', '1 Warning'),
      title('note', 'Note', '2 Notes'),
      title('added', 'Added', '1 Added')
    ]);
  });

  test('draws a heading for each schema and numbers on through the whole group', () => {
    const lines = groupLines(
      [
        {
          group: 'danger',
          items: [
            item('A.', 'ref'),
            item('B.', 'market'),
            item('C.', 'market', ['Under C.']),
            item('D.', 'trading')
          ]
        }
      ],
      '0.0.0-dev',
      ROOM,
      []
    );

    expect(lines.slice(2)).toEqual([
      '#### Changes to `ref` schema',
      '',
      '1. A.',
      '',
      '#### Changes to `market` schema',
      '',
      '2. B.',
      '',
      '3. C.',
      '   - Under C.',
      '',
      '#### Changes to `trading` schema',
      '',
      '4. D.',
      ''
    ]);
  });

  test('indents a note as far as its item’s words start, for a number of two digits too', () => {
    const items = Array.from({ length: 11 }, (_, n) => item(`Item ${n + 1}.`, 'public', ['Note.']));
    const lines = groupLines([{ group: 'danger', items }], '0.0.0-dev', ROOM, []);

    expect(lines).toContain('9. Item 9.');
    expect(lines).toContain('   - Note.');
    expect(lines).toContain('10. Item 10.');
    expect(lines).toContain('    - Note.');
    expect(lines[lines.indexOf('11. Item 11.') + 1]).toBe('    - Note.');
  });

  test('numbers each group from 1 again', () => {
    const lines = groupLines(
      [group('danger', 'A.', 'B.'), group('warning', 'C.')],
      '0.0.0-dev',
      ROOM,
      []
    );

    expect(lines.filter((line) => /^\d+\. /.test(line))).toEqual(['1. A.', '2. B.', '1. C.']);
  });

  test('puts a schema’s name in a code span that holds it', () => {
    const lines = groupLines(
      [{ group: 'note', items: [item('A.', 'we`ird')] }],
      '0.0.0-dev',
      ROOM,
      []
    );

    expect(lines).toContain('#### Changes to ``we`ird`` schema');
  });

  test('puts a rule before the plain groups when a judged group comes before them', () => {
    const lines = groupLines(
      [group('note', 'A.'), group('removed', 'B.'), group('changed', 'C.'), group('added', 'D.')],
      '0.0.0-dev',
      ROOM,
      []
    );

    expect(lines.filter((line) => line === '---')).toHaveLength(1);
    expect(lines.indexOf('---')).toBe(
      lines.findIndex((line) => line.includes('removed-title')) - 2
    );
  });

  test('puts no rule when the plain groups come first, or when there are none', () => {
    expect(
      groupLines([group('removed', 'B.'), group('added', 'D.')], '0.0.0-dev', ROOM, [])
    ).not.toContain('---');
    expect(
      groupLines([group('danger', 'A.'), group('note', 'B.')], '0.0.0-dev', ROOM, [])
    ).not.toContain('---');
  });

  test('says how many dangers are accepted in the title of the group, and only then', () => {
    const accepted: CommentItem = { ...item('A.'), finding: acceptedFinding() };

    expect(
      groupLines([{ group: 'danger', items: [accepted, item('B.')] }], '0.0.0-dev', ROOM, [])[0]
    ).toEndWith('</picture> 2 Dangers, 1 accepted');
    expect(
      groupLines([{ group: 'danger', items: [accepted] }], '0.0.0-dev', ROOM, [])[0]
    ).toEndWith('</picture> 1 Danger, 1 accepted');
  });

  test('draws what follows the dangers right after that group and nowhere else', () => {
    const lines = groupLines([group('danger', 'A.'), group('warning', 'B.')], '0.0.0-dev', ROOM, [
      '**Next:** fix the danger.',
      ''
    ]);

    expect(lines.indexOf('**Next:** fix the danger.')).toBe(lines.indexOf('1. A.') + 2);
    expect(lines.filter((line) => line.includes('**Next:**'))).toHaveLength(1);
    expect(lines.indexOf('**Next:** fix the danger.')).toBeLessThan(
      lines.findIndex((line) => line.includes('warning-title'))
    );
  });

  test('reads the icons at the ref of the version', () => {
    expect(groupLines([group('danger', 'A.')], '0.1.0', ROOM, [])[0]).toContain('/v0.1.0/assets/');
  });

  describe('the cut', () => {
    // An item as long as a finding of a long table's name
    const long = (n: number) => item(`${'x'.repeat(200)} ${n}.`);

    test('keeps the leading items that fit and counts the rest, the title’s count whole', () => {
      const items = Array.from({ length: 100 }, (_, n) => long(n));
      const lines = groupLines([{ group: 'danger', items }], '0.0.0-dev', 5000, []);
      const numbered = lines.filter((line) => /^\d+\. /.test(line));

      expect(lines[0]).toEndWith('100 Dangers');
      expect(numbered.length).toBeLessThan(100);
      expect(numbered.length).toBeGreaterThan(0);
      expect(numbered[0]).toStartWith('1. x');
      expect(lines.at(-2)).toBe(moreLine(100 - numbered.length));
      expect(lines.join('\n').length).toBeLessThanOrEqual(5000);
    });

    test('shows the title and the count only of every group after the one that was cut', () => {
      const items = Array.from({ length: 100 }, (_, n) => long(n));
      const lines = groupLines(
        [{ group: 'danger', items }, group('warning', 'W1.', 'W2.'), group('added', 'A1.')],
        '0.0.0-dev',
        5000,
        []
      );

      expect(lines.some((line) => line.endsWith('2 Warnings'))).toBe(true);
      expect(lines.some((line) => line.endsWith('1 Added'))).toBe(true);
      expect(lines).not.toContain('1. W1.');
      expect(lines).toContain('- and 2 more, see the review record');
      expect(lines).toContain('- and 1 more, see the review record');
    });

    test('never cuts what follows the dangers, which comes off the room first', () => {
      const items = Array.from({ length: 100 }, (_, n) => long(n));
      // Lines so long that items filling the room without them would push the whole past it
      const after = [`**Next:** ${'y'.repeat(2500)}`, ''];
      const lines = groupLines([{ group: 'danger', items }], '0.0.0-dev', 5000, after);

      expect(lines).toContain(after[0] ?? '');
      expect(lines.join('\n').length).toBeLessThanOrEqual(5000);
    });

    test('says nothing of more when everything fits', () => {
      const lines = groupLines([group('danger', 'A.', 'B.')], '0.0.0-dev', ROOM, []);

      expect(lines.join('\n')).not.toContain('more, see the review record');
    });

    test('draws no heading for a schema none of whose items fit', () => {
      const items = [
        ...Array.from({ length: 30 }, (_, n) => ({ ...long(n), schema: 'a' })),
        ...Array.from({ length: 30 }, (_, n) => ({ ...long(n), schema: 'b' }))
      ];
      const lines = groupLines([{ group: 'danger', items }], '0.0.0-dev', 4000, []);

      expect(lines).toContain('#### Changes to `a` schema');
      expect(lines).not.toContain('#### Changes to `b` schema');
    });
  });
});
