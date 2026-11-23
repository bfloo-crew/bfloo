// `entryBlock` and `uncommittedNote`: how a text shows what a run tells of the accepted dangers
// (`acceptingOf`, in `acceptance/accepting.unit.spec.ts`): the block the entries are shown in and
// the hint of changes not committed

import { describe, expect, test } from 'bun:test';

import { NO_ACCEPTING } from '../acceptance/accepting.ts';
import { render } from '../output/terminal.ts';
import { entryBlock, uncommittedNote } from './accepting.ts';

describe('entryBlock', () => {
  test('puts a blank line before and after, and each line as it is', () => {
    const lines = entryBlock(['- code: table-dropped', '  schema: public']);

    expect(render(lines, 0)).toBe('\n- code: table-dropped\n  schema: public\n\n');
  });

  test('shows no bar and no colour on a line, a terminal and a pipe alike', () => {
    const lines = entryBlock(['- code: table-dropped']);

    expect(render(lines, 256)).toBe('\n- code: table-dropped\n\n');
  });

  test('shows nothing for no entries', () => {
    expect(entryBlock([])).toEqual([]);
  });

  test('never wraps a line, so it is copied as it is', () => {
    const text = render(entryBlock([`- code: ${'x'.repeat(200)}`]), 0, 40);

    expect(text.split('\n')).toEqual(['', `- code: ${'x'.repeat(200)}`, '', '']);
  });
});

describe('uncommittedNote', () => {
  test('says the review reads the commit, the head as the report names it', () => {
    const note = uncommittedNote(
      { ...NO_ACCEPTING, uncommitted: true },
      'review',
      'HEAD',
      '751f309'
    );

    expect(render(note, 0)).toBe(
      '• bfloo/accepted-dangers.yaml has changes that are not committed: the review reads the commit (HEAD 751f309)\n'
    );
  });

  test('says the gate reads it, the file as the person is shown it', () => {
    const accepting = {
      ...NO_ACCEPTING,
      file: '../bfloo/accepted-dangers.yaml',
      uncommitted: true
    };

    expect(render(uncommittedNote(accepting, 'gate', 'main', '751f309'), 0)).toContain(
      '• ../bfloo/accepted-dangers.yaml has changes that are not committed: the gate reads the commit (main 751f309)'
    );
  });

  test('says nothing when nothing is uncommitted', () => {
    expect(uncommittedNote(NO_ACCEPTING, 'review', 'HEAD', '751f309')).toEqual([]);
  });
});
