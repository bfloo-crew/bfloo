// `bfloo licenses` with the file a build puts into the program, and without one, as in a run from
// source: the report, the texts with `--full`, and the exit code

import { describe, expect, test } from 'bun:test';

import { render } from '../../output/terminal.ts';
import { run } from '../../program/run.ts';
import type { Context } from '../../program/types.ts';
import { COMMANDS } from '../registry.ts';

// A part of the program, its text the one the file holds
function part(name: string) {
  return { name, licence: 'MIT', source: 'https://example.com', texts: ['mit'] };
}

// The file, as small as it can be
const FILE = JSON.stringify({
  bfloo: part('Bfloo'),
  bun: { itself: part('Bun'), parts: [part('zlib')] },
  packages: [part('pg')],
  texts: { mit: ['MIT License'] }
});

// `bfloo licenses` with its arguments, as a person reads its outcome; `licences` is how the program's
// own file is read
async function licenses(args: string[], licences?: Context['licences']) {
  const outcome = await run(['licenses', ...args], COMMANDS, {
    cwd: '/nowhere',
    shell: {},
    ...(licences === undefined ? {} : { licences })
  });
  return {
    exitCode: outcome.exitCode,
    stdout: render(outcome.stdout, 0),
    stderr: render(outcome.stderr, 0)
  };
}

describe('bfloo licenses', () => {
  test('lists what the file in the program says is inside, and no text, with exit code 0', async () => {
    expect(await licenses([], async () => FILE)).toEqual({
      exitCode: 0,
      stdout: [
        'bfloo licenses · MIT · Bun and 1 npm package are inside',
        '',
        '  Bun               MIT',
        '  └─ 1 other part   MIT',
        '  npm packages',
        '  └─ pg             MIT',
        '',
        '  Next: bfloo licenses --full adds the text of every licence.',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  test('adds the texts with --full', async () => {
    const { stdout } = await licenses(['--full'], async () => FILE);

    expect(stdout).toEndWith('\npg · MIT · https://example.com\n\nMIT License\n');
  });

  test('refuses --json as an option it has not, in the JSON every such call gets', async () => {
    expect(await licenses(['--json'], async () => FILE)).toEqual({
      exitCode: 2,
      stdout:
        '{"problems":[{"kind":"invalid_option","message":"bfloo licenses has no option --json."}]}\n',
      stderr: ''
    });
  });

  test.each([{ wrong: '--ful' }, { wrong: 'pg' }])(
    'ends with exit code 2 for $wrong, and lists nothing',
    async ({ wrong }) => {
      const { exitCode, stdout, stderr } = await licenses([wrong], async () => FILE);

      expect({ exitCode, stdout }).toEqual({ exitCode: 2, stdout: '' });
      expect(stderr).toContain(wrong);
    }
  );

  test.each([
    { how: 'no program to read from', licences: undefined },
    { how: 'no file in the program', licences: async () => undefined }
  ])('says that only a built bfloo has them, with exit code 1, for $how', async ({ licences }) => {
    expect(await licenses([], licences)).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: [
        '✗ This bfloo runs from source, and only a built one has the licence texts inside',
        '',
        '  Next: bun run build makes one.',
        ''
      ].join('\n')
    });
  });
});
