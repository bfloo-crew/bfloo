// `warningBoxes`: GitHub's warning alert for the schemas the config lists that no migration makes
// and for the submodules a pull request moves, one box each, several names as a list in the box

import { describe, expect, test } from 'bun:test';

import { recordOf, STARTED_RUN } from '../review/review.fixtures.ts';
import { warningBoxes } from './comment-boxes.ts';

// A record that compared `ref` and listed the given schemas that no database has, and moved the
// given submodules
function recordWith(notFound: string[], submodulesMoved: string[] = []) {
  return recordOf({
    schemas: { compared: ['ref'], notCompared: [], notFound },
    run: { ...STARTED_RUN, submodulesMoved }
  });
}

describe('warningBoxes', () => {
  test('writes nothing when there is nothing to warn of', () => {
    expect(warningBoxes(recordOf())).toEqual([]);
  });

  test('writes one schema the config lists and no migration makes as a sentence', () => {
    expect(warningBoxes(recordWith(['pubic']))).toEqual([
      '> [!WARNING]',
      '> Schema `pubic` is in the `schemas` list of `bfloo/config.yaml`, but the migrations make no schema of that name, so nothing was compared for it. Correct the name in the list, or remove it.'
    ]);
  });

  test('writes several such schemas as a list in one box', () => {
    expect(warningBoxes(recordWith(['pubic', 'trding', 'ingst']))).toEqual([
      '> [!WARNING]',
      '> 3 schemas are in the `schemas` list of `bfloo/config.yaml`, but the migrations make no schema of those names, so nothing was compared for them. Correct the names in the list, or remove them.',
      '> - `pubic`',
      '> - `trding`',
      '> - `ingst`'
    ]);
  });

  test('writes one submodule the pull request moves as a sentence', () => {
    expect(warningBoxes(recordWith([], ['vendor/billing-db']))).toEqual([
      '> [!WARNING]',
      '> This pull request moves the submodule `vendor/billing-db`. The replay does not check submodules out, so migrations inside it were not run.'
    ]);
  });

  test('writes several submodules as a list in one box', () => {
    expect(warningBoxes(recordWith([], ['vendor/a', 'vendor/b']))).toEqual([
      '> [!WARNING]',
      '> This pull request moves 2 submodules. The replay does not check submodules out, so migrations inside them were not run.',
      '> - `vendor/a`',
      '> - `vendor/b`'
    ]);
  });

  test('writes the schemas’ box first and a blank line between the two boxes', () => {
    const lines = warningBoxes(recordWith(['pubic'], ['vendor/a']));

    expect(lines.indexOf('')).toBe(2);
    expect(lines.filter((line) => line === '> [!WARNING]')).toHaveLength(2);
    expect(lines[1]).toStartWith('> Schema `pubic`');
    expect(lines[4]).toStartWith('> This pull request moves the submodule');
  });

  test('keeps a hostile name in one code span inside the box', () => {
    const lines = warningBoxes(recordWith(['a`b\n> [!NOTE]']));

    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('``a`b\\n> [!NOTE]``');
  });
});
