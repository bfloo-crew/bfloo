// `withoutConfig`: no project, a config or a folder that can't be read, each as an error on
// stderr, with the path from where bfloo runs, and as a `--json` problem

import { describe, expect, test } from 'bun:test';

import { render } from '../output/terminal.ts';
import { withoutConfig } from './without-config.ts';

// The folder bfloo runs in, in a project's folder `apps/api`
const CWD = '/work/shop/apps/api';

describe('withoutConfig', () => {
  test('says no project is here, and how to start one, with exit code 1', () => {
    const outcome = withoutConfig({ found: 'none' }, CWD);

    expect({ ...outcome, stderr: render(outcome.stderr, 0) }).toEqual({
      exitCode: 1,
      stdout: [],
      stderr: [
        '✗ No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it',
        '',
        '  Next: bfloo init starts one.',
        ''
      ].join('\n')
    });
  });

  test.each([
    {
      case: 'a config above, from where bfloo runs',
      path: '/work/shop/bfloo/config.yaml',
      shown: '../../bfloo/config.yaml'
    },
    { case: 'a config here', path: `${CWD}/bfloo/config.yaml`, shown: 'bfloo/config.yaml' }
  ])('says $case can’t be read, and why', ({ path, shown }) => {
    const outcome = withoutConfig(
      { found: 'unreadable', of: 'config', path, reason: 'permission denied' },
      CWD
    );

    expect(render(outcome.stderr, 0)).toBe(`✗ ${shown} can't be read: permission denied\n`);
  });

  test.each([
    { folder: CWD, shown: 'this folder' },
    { folder: '/work/shop/apps', shown: 'the folder above' },
    { folder: '/work/shop', shown: '../..' }
  ])('says the search stopped in $shown, never in a bare dot or two', ({ folder, shown }) => {
    const outcome = withoutConfig(
      { found: 'unreadable', of: 'folder', path: folder, reason: 'permission denied' },
      CWD
    );

    expect(render(outcome.stderr, 0)).toBe(
      `✗ Couldn't look for bfloo/config.yaml in ${shown}: permission denied\n`
    );
  });

  test('ends with the code it is given, as bfloo gate does', () => {
    expect(withoutConfig({ found: 'none' }, CWD, 'text', 4).exitCode).toBe(4);
  });

  test('ends with 2, as bfloo review does, for a config with problems, said as for every command', () => {
    const loaded = {
      found: 'problems' as const,
      file: `${CWD}/bfloo/config.yaml`,
      problems: [
        {
          line: 3,
          column: 23,
          path: 'databases.main.postgres_version',
          message: ['postgres_version must be a PostgreSQL major from 15 to 18, not 19.'],
          fix: ['postgres_version: 17']
        }
      ]
    };

    const text = withoutConfig(loaded, CWD, 'text', 2);
    const json = withoutConfig(loaded, CWD, 'json', 2);

    expect(text).toMatchObject({ exitCode: 2, stdout: [] });
    expect(text.stderr).toEqual(withoutConfig(loaded, CWD).stderr);
    expect(render(text.stderr, 0)).toContain('✗ bfloo/config.yaml has 1 problem');
    expect(render(text.stderr, 0)).toContain(
      'bfloo/config.yaml:3:23  databases.main.postgres_version'
    );
    expect(render(text.stderr, 0)).toContain('See every config option: https://');
    expect(json).toMatchObject({ exitCode: 2, stderr: [] });
    expect(render(json.stdout, 0)).toContain('"kind":"config"');
  });

  test('ends with 2 for a config that can’t be read, too', () => {
    const outcome = withoutConfig(
      {
        found: 'unreadable',
        of: 'config',
        path: `${CWD}/bfloo/config.yaml`,
        reason: 'permission denied'
      },
      CWD,
      'text',
      2
    );

    expect(outcome.exitCode).toBe(2);
    expect(render(outcome.stderr, 0)).toBe(
      "✗ bfloo/config.yaml can't be read: permission denied\n"
    );
  });

  test('says each case as a --json problem on stdout, the same words', () => {
    const none = withoutConfig({ found: 'none' }, CWD, 'json');
    const unreadable = withoutConfig(
      {
        found: 'unreadable',
        of: 'config',
        path: '/work/shop/bfloo/config.yaml',
        reason: 'permission denied'
      },
      '/work/shop',
      'json'
    );

    expect([none.stderr, unreadable.stderr]).toEqual([[], []]);
    expect(render(none.stdout, 0)).toBe(
      `${JSON.stringify({ problems: [{ kind: 'no_project', message: 'No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it.' }] })}\n`
    );
    expect(render(unreadable.stdout, 0)).toBe(
      `${JSON.stringify({ problems: [{ kind: 'unreadable', message: "bfloo/config.yaml can't be read: permission denied." }] })}\n`
    );
  });
});
