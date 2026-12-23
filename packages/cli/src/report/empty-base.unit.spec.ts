// `emptyBaseLines`: the note both commands' text puts right under the direction lines when the base
// has no migrations yet and was taken as an empty database (as of 2026-12-23): one line with the
// note mark and the base's name, wrapped under its text, and nothing when the base was not

import { describe, expect, test } from 'bun:test';

import { mark } from '../output/spans.ts';
import { render } from '../output/terminal.ts';
import { emptyBaseLines, emptyBaseWords } from './empty-base.ts';

// The block as a pipe shows it, line by line
function shown(base: string, width = Infinity): string[] {
  return render(emptyBaseLines({ baseTakenAsEmpty: true }, base), 0, width)
    .trimEnd()
    .split('\n');
}

describe('emptyBaseLines', () => {
  test('says nothing when the base was not taken as an empty database', () => {
    expect(emptyBaseLines({ baseTakenAsEmpty: false }, 'main')).toEqual([]);
  });

  test('says in one note line that the base has no migrations yet and was compared as an empty database', () => {
    expect(shown('main')).toEqual([
      '• main has no migrations yet: compared with an empty database'
    ]);
  });

  test('names a gate’s deployed commit the way its other lines do', () => {
    expect(shown('v1.2.0')).toEqual([
      '• v1.2.0 has no migrations yet: compared with an empty database'
    ]);
  });

  test('starts with the note mark and marks the base as a name', () => {
    const [line] = emptyBaseLines({ baseTakenAsEmpty: true }, 'main');

    expect(line?.[0]).toEqual(mark('note'));
    expect(emptyBaseWords('main')).toContainEqual({ text: 'main', style: 'name' });
  });

  test('wraps under its own text, as the other notes do', () => {
    expect(shown('main', 40)).toEqual([
      '• main has no migrations yet: compared',
      '  with an empty database'
    ]);
  });
});
