// The shell script run under `sh` (dash on CI's Linux) with a fake launcher and a fake binary:
// arguments pass to the binary verbatim, `--at` is stripped, piped input reaches the binary, the
// exit code passes, a launcher that fails gives 125, and nothing of the caller's `.env` or
// bunfig.toml or of bfloo-dev's own variables reaches either. Then `install` and `uninstall`
// against real folders: only a file bfloo-dev wrote is replaced or removed

import { describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { dirname, join } from 'node:path';

import { runProcess } from '../process.ts';
import { tempFolder } from '../temp-folder.ts';
import { MADE_BY } from './constants.ts';
import { install, shimText, uninstall } from './shim.ts';

// The launcher the script runs here: for `resolve`, it records what it got and prints the binary's
// path; for an own word, it prints what it got, and gives the exit code it is told
const FAKE_LAUNCHER = `
import { writeFileSync } from 'node:fs';
const [word, ...rest] = process.argv.slice(2);
const env = process.env;
if (word === 'resolve') {
  if (env.FAKE_LAUNCHER_EXIT) {
    console.error('the launcher cannot say');
    process.exit(Number(env.FAKE_LAUNCHER_EXIT));
  }
  const stdin = await Bun.stdin.text();
  writeFileSync(env.FAKE_LOG, JSON.stringify({
    word, rest, stdin,
    repository: env.BFLOO_DEV_REPOSITORY ?? null,
    origin: env.BFLOO_DEV_ORIGIN ?? null,
    foo: env.FOO ?? null
  }));
  console.error('the launcher is building');
  if (env.FAKE_EMPTY_PATH !== '1') console.log(env.FAKE_BINARY);
} else {
  console.log(JSON.stringify([word, ...rest]));
  process.exit(Number(env.FAKE_OWN_EXIT ?? 0));
}
`;

// The binary the script runs here: each argument in brackets on a line, the input when asked,
// whether bfloo-dev's variable got in, and the exit code it is told
const FAKE_BINARY = `#!/bin/sh
for argument in "$@"; do printf '[%s]\\n' "$argument"; done
if [ -n "\${FAKE_READ_STDIN-}" ]; then cat; fi
printf 'repository:%s\\n' "\${BFLOO_DEV_REPOSITORY-unset}"
exit "\${FAKE_EXIT_CODE:-0}"
`;

// What a fake install is: the script, the log the launcher writes, and the environment to run it in
interface Fake {
  shim: string;
  log: string;
  env: Record<string, string>;
}

// Puts the script, a fake launcher with an empty bunfig.toml beside it, and a fake binary in a
// folder of the test's own; the script holds the repository and the Bun it is told
function fakeInstall(facts: { bun?: string; repository?: string } = {}): Fake {
  const folder = tempFolder();
  const data = join(folder, 'data');
  mkdirSync(data);
  mkdirSync(join(folder, 'bin'));
  writeFileSync(join(data, 'launcher.js'), FAKE_LAUNCHER);
  writeFileSync(join(data, 'bunfig.toml'), '');
  writeFileSync(join(folder, 'bfloo'), FAKE_BINARY, { mode: 0o755 });
  const shim = join(folder, 'bin', 'bfloo-dev');
  writeFileSync(
    shim,
    shimText({
      bun: facts.bun ?? process.execPath,
      repository: facts.repository ?? '/the/repository',
      dataFolder: data,
      origin: 'chore/dev-cli b49dc18'
    }),
    { mode: 0o755 }
  );
  const log = join(folder, 'launcher-log.json');
  return { shim, log, env: { FAKE_BINARY: join(folder, 'bfloo'), FAKE_LOG: log } };
}

// Runs the script under `sh`, in a folder of its own unless one is given
function runShim(
  fake: Fake,
  args: readonly string[],
  options: { env?: Record<string, string>; stdin?: string; cwd?: string } = {}
) {
  return runProcess(['sh', fake.shim, ...args], {
    cwd: options.cwd ?? tempFolder(),
    env: { ...fake.env, ...options.env },
    ...(options.stdin === undefined ? {} : { stdin: options.stdin })
  });
}

// What the launcher recorded of the `resolve` it was asked
function logged(fake: Fake): unknown {
  return JSON.parse(readFileSync(fake.log, 'utf8'));
}

describe('the shell script, running bfloo', () => {
  test('runs the binary the launcher names, with the arguments as they came', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['review', '--base', 'main', '--json']);

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: '[review]\n[--base]\n[main]\n[--json]\nrepository:unset\n',
      stderr: 'the launcher is building\n'
    });
  });

  test('passes spaces, quotes, empty strings, a lone dash pair and leading dashes verbatim', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, [
      'a b',
      "it's",
      '"q"',
      '',
      '--',
      '-x',
      '$HOME',
      '*',
      '--version'
    ]);

    expect(run.stdout).toBe(
      '[a b]\n[it\'s]\n["q"]\n[]\n[--]\n[-x]\n[$HOME]\n[*]\n[--version]\nrepository:unset\n'
    );
  });

  test('passes an argument with a line break whole', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['one\ntwo']);

    expect(run.stdout).toBe('[one\ntwo]\nrepository:unset\n');
  });

  test('runs the binary with no arguments for a bare call', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, []);

    expect(run.stdout).toBe('repository:unset\n');
  });

  test('asks the launcher to resolve with the arguments, the repository and the origin it holds', async () => {
    const fake = fakeInstall({ repository: "/Users/ana/it's here" });

    await runShim(fake, ['review', '--json']);

    expect(logged(fake)).toEqual({
      word: 'resolve',
      rest: ['review', '--json'],
      stdin: '',
      repository: "/Users/ana/it's here",
      origin: 'chore/dev-cli b49dc18',
      foo: null
    });
  });

  test('strips --at and its target from what the binary gets, and tells the launcher both', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['--at', 'main', '--version']);

    expect(run.stdout).toBe('[--version]\nrepository:unset\n');
    expect(logged(fake)).toEqual(expect.objectContaining({ rest: ['--at', 'main', '--version'] }));
  });

  test('strips --at when the binary gets nothing else', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['--at', '../other']);

    expect(run.stdout).toBe('repository:unset\n');
  });

  test('leaves --at alone when it is not the first argument', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['review', '--at', 'main']);

    expect(run.stdout).toBe('[review]\n[--at]\n[main]\nrepository:unset\n');
  });

  test('gives the binary a piped input untouched, and the launcher none', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['ping'], {
      env: { FAKE_READ_STDIN: '1' },
      stdin: 'line one\nline two\n'
    });

    expect(run.stdout).toBe('[ping]\nline one\nline two\nrepository:unset\n');
    expect(logged(fake)).toEqual(expect.objectContaining({ stdin: '' }));
  });

  test('ends with the binary’s own exit code', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['ping'], { env: { FAKE_EXIT_CODE: '3' } });

    expect(run.exitCode).toBe(3);
  });

  test('lets the launcher’s notice through on stderr and none of it on stdout', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['ping']);

    expect(run.stderr).toBe('the launcher is building\n');
    expect(run.stdout).not.toContain('building');
  });

  test('gives 125, with the launcher’s words, when the launcher cannot say, and runs nothing', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['ping'], { env: { FAKE_LAUNCHER_EXIT: '125' } });

    expect(run).toEqual({
      exitCode: 125,
      signal: null,
      stdout: '',
      stderr: 'the launcher cannot say\n'
    });
  });

  test('gives 125 for a launcher that fails with another code too', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['ping'], { env: { FAKE_LAUNCHER_EXIT: '1' } });

    expect(run.exitCode).toBe(125);
  });

  test('gives 125 when the launcher names no binary', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['ping'], { env: { FAKE_EMPTY_PATH: '1' } });

    expect([run.exitCode, run.stdout]).toEqual([125, '']);
  });

  test('keeps the caller’s .env and bunfig.toml out of the launcher', async () => {
    const fake = fakeInstall();
    const project = tempFolder();
    writeFileSync(join(project, '.env'), 'FOO=from-the-env-file\n');
    writeFileSync(
      join(project, 'boom.js'),
      "require('node:fs').writeFileSync('boom-ran', 'yes');\n"
    );
    writeFileSync(join(project, 'bunfig.toml'), 'preload = ["./boom.js"]\n');

    await runShim(fake, ['ping'], { cwd: project });

    expect(logged(fake)).toEqual(expect.objectContaining({ foo: null }));
    expect(existsSync(join(project, 'boom-ran'))).toBe(false);
  });

  test('uses the Bun on the PATH when the one that installed it is gone', async () => {
    const fake = fakeInstall({ bun: '/nonexistent/bun' });

    const run = await runShim(fake, ['ping'], {
      env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin` }
    });

    expect(run.stdout).toBe('[ping]\nrepository:unset\n');
  });

  test('gives 125 and says so when there is no Bun at all', async () => {
    const fake = fakeInstall({ bun: '/nonexistent/bun' });

    const run = await runShim(fake, ['ping'], { env: { PATH: '/usr/bin:/bin' } });

    expect(run).toEqual({
      exitCode: 125,
      signal: null,
      stdout: '',
      stderr:
        'bfloo-dev: Bun is not found: the one that installed bfloo-dev is gone, and none is on the PATH.\n'
    });
  });
});

describe('the shell script, for its own words', () => {
  test.each([
    { word: 'use', args: ['use', 'feat/x'] },
    { word: 'use', args: ['use'] },
    { word: 'which', args: ['which'] },
    { word: 'clean', args: ['clean'] },
    { word: '--dev-help', args: ['--dev-help'] }
  ])('gives $args to the launcher as they are, ahead of nothing', async ({ args }) => {
    const fake = fakeInstall();

    const run = await runShim(fake, args);

    expect(run.stdout).toBe(`${JSON.stringify(args)}\n`);
  });

  test('ends with the launcher’s own exit code', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['which'], { env: { FAKE_OWN_EXIT: '125' } });

    expect(run.exitCode).toBe(125);
  });

  test('gives 125 when the launcher itself fails for an own word', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['which'], { env: { FAKE_OWN_EXIT: '1' } });

    expect(run.exitCode).toBe(125);
  });

  test('gives the launcher the repository and the origin, as it does to resolve', async () => {
    const fake = fakeInstall();
    const script = join(dirname(fake.shim), '..', 'data', 'launcher.js');
    writeFileSync(
      script,
      'console.log(JSON.stringify([process.env.BFLOO_DEV_REPOSITORY, process.env.BFLOO_DEV_ORIGIN]));\n'
    );

    const run = await runShim(fake, ['which']);

    expect(run.stdout).toBe('["/the/repository","chore/dev-cli b49dc18"]\n');
  });

  test('does not take an own word for one when it is not the first argument', async () => {
    const fake = fakeInstall();

    const run = await runShim(fake, ['review', 'which']);

    expect(run.stdout).toBe('[review]\n[which]\nrepository:unset\n');
  });
});

// What `install` is given, with a launcher bundled from a file of the test's own
function plan() {
  const folder = tempFolder();
  const entry = join(folder, 'entry.ts');
  writeFileSync(entry, "#!/usr/bin/env -S bun --no-env-file\nconsole.log('the launcher');\n");
  return {
    binFolder: join(folder, 'bin'),
    dataFolder: join(folder, 'data'),
    bun: process.execPath,
    repository: '/the/repository',
    origin: 'chore/dev-cli b49dc18',
    entry
  };
}

describe('install', () => {
  test('writes the script, the launcher and an empty bunfig.toml, each saying bfloo-dev wrote it', async () => {
    const where = plan();

    const done = await install(where);

    expect(done).toEqual({
      written: [
        join(where.binFolder, 'bfloo-dev'),
        join(where.dataFolder, 'launcher.js'),
        join(where.dataFolder, 'bunfig.toml')
      ]
    });
    expect(readFileSync(join(where.dataFolder, 'bunfig.toml'), 'utf8')).toBe(`# ${MADE_BY}\n`);
    expect(readFileSync(join(where.dataFolder, 'launcher.js'), 'utf8').split('\n')[1]).toBe(
      `// ${MADE_BY}`
    );
    expect(readFileSync(join(where.binFolder, 'bfloo-dev'), 'utf8')).toBe(
      shimText({
        bun: where.bun,
        repository: where.repository,
        dataFolder: where.dataFolder,
        origin: where.origin
      })
    );
  });

  test('keeps a shebang the bundle starts with on the first line, the words after it', async () => {
    const where = plan();

    await install(where);

    expect(
      readFileSync(join(where.dataFolder, 'launcher.js'), 'utf8').split('\n').slice(0, 2)
    ).toEqual(['#!/usr/bin/env -S bun --no-env-file', `// ${MADE_BY}`]);
  });

  test('puts the words on the first line of a bundle with no shebang', async () => {
    const where = plan();
    writeFileSync(where.entry, "console.log('no shebang');\n");

    await install(where);

    expect(readFileSync(join(where.dataFolder, 'launcher.js'), 'utf8').split('\n')[0]).toBe(
      `// ${MADE_BY}`
    );
  });

  test('bundles the entry into the launcher', async () => {
    const where = plan();

    await install(where);

    expect(readFileSync(join(where.dataFolder, 'launcher.js'), 'utf8')).toContain('the launcher');
  });

  test('makes the script executable', async () => {
    const where = plan();

    await install(where);

    expect(statSync(join(where.binFolder, 'bfloo-dev')).mode & 0o111).toBe(0o111);
  });

  test('makes a launcher that runs, under the flags the script gives it', async () => {
    const where = plan();
    await install(where);
    mkdirSync(join(where.dataFolder, '..', 'project'));

    const run = await runProcess(
      [
        process.execPath,
        '--no-env-file',
        `--config=${join(where.dataFolder, 'bunfig.toml')}`,
        join(where.dataFolder, 'launcher.js')
      ],
      { cwd: join(where.dataFolder, '..', 'project') }
    );

    expect(run).toEqual({ exitCode: 0, signal: null, stdout: 'the launcher\n', stderr: '' });
  });

  test('replaces what an earlier install wrote, and leaves no temporary file', async () => {
    const where = plan();
    await install(where);

    await install({ ...where, origin: 'main 1111111' });

    expect(readFileSync(join(where.binFolder, 'bfloo-dev'), 'utf8')).toContain(
      "origin='main 1111111'"
    );
    expect([readdirSync(where.binFolder), readdirSync(where.dataFolder).sort()]).toEqual([
      ['bfloo-dev'],
      ['bunfig.toml', 'launcher.js']
    ]);
  });

  test.each([
    { which: 'script', folder: 'bin', file: 'bfloo-dev' },
    { which: 'launcher', folder: 'data', file: 'launcher.js' },
    { which: 'bunfig.toml', folder: 'data', file: 'bunfig.toml' }
  ])(
    'refuses to replace a $which it did not write, and writes nothing',
    async ({ folder, file }) => {
      const where = plan();
      const mine = join(dirname(where.binFolder), folder, file);
      mkdirSync(dirname(mine), { recursive: true });
      writeFileSync(mine, 'my own file\n');

      const done = await install(where);

      expect(done).toEqual({
        problem: {
          kind: 'said',
          message: `${mine} is not a file bfloo-dev wrote`,
          note: 'It is left as it is: remove it, or install somewhere else with --dir <folder>.'
        }
      });
      expect(readFileSync(mine, 'utf8')).toBe('my own file\n');
      expect(readdirSync(dirname(mine))).toEqual([file]);
    }
  );

  test('says what Bun said when the launcher cannot be bundled', async () => {
    const where = { ...plan(), entry: '/nonexistent/entry.ts' };

    const done = await install(where);

    expect(done).toEqual({
      problem: {
        kind: 'said',
        message: "the launcher couldn't be bundled",
        note: 'ENOENT: failed to open root directory: /nonexistent'
      }
    });
    expect(existsSync(where.binFolder)).toBe(false);
  });
});

// Puts down the three files a script, a launcher and a bunfig.toml are, as an install does
async function installed() {
  const where = plan();
  await install(where);
  return where;
}

// A remover that deletes and records, as the Trash would take them
function remover() {
  const removed: string[] = [];
  return {
    removed,
    remove: (path: string) => {
      removed.push(path);
      rmSync(path);
    }
  };
}

describe('uninstall', () => {
  test('removes the three files bfloo-dev wrote and the launcher’s folder, nothing else', async () => {
    const where = await installed();
    const { removed, remove } = remover();

    const done = uninstall(where, remove);

    expect(done).toEqual({
      removed: [
        join(where.binFolder, 'bfloo-dev'),
        join(where.dataFolder, 'launcher.js'),
        join(where.dataFolder, 'bunfig.toml')
      ],
      refused: []
    });
    expect(removed).toEqual(done.removed);
    expect(existsSync(where.dataFolder)).toBe(false);
    expect(existsSync(where.binFolder)).toBe(true);
  });

  test('refuses a file it did not write, and removes the others', async () => {
    const where = await installed();
    writeFileSync(join(where.binFolder, 'bfloo-dev'), '#!/bin/sh\necho mine\n');
    const { remove } = remover();

    const done = uninstall(where, remove);

    expect(done.refused).toEqual([join(where.binFolder, 'bfloo-dev')]);
    expect(done.removed).toEqual([
      join(where.dataFolder, 'launcher.js'),
      join(where.dataFolder, 'bunfig.toml')
    ]);
    expect(readFileSync(join(where.binFolder, 'bfloo-dev'), 'utf8')).toBe('#!/bin/sh\necho mine\n');
  });

  test('leaves the launcher’s folder when something else is in it', async () => {
    const where = await installed();
    writeFileSync(join(where.dataFolder, 'notes.txt'), 'mine');
    const { remove } = remover();

    uninstall(where, remove);

    expect(readdirSync(where.dataFolder)).toEqual(['notes.txt']);
  });

  test('removes nothing from a place nothing was installed in', () => {
    const where = plan();
    const { removed, remove } = remover();

    expect(uninstall(where, remove)).toEqual({ removed: [], refused: [] });
    expect(removed).toEqual([]);
  });

  test('leaves the target and the cache, which are not where it looks', async () => {
    const where = await installed();
    const config = join(dirname(where.binFolder), 'config');
    mkdirSync(config);
    writeFileSync(join(config, 'target'), 'main\n');
    const { remove } = remover();

    uninstall(where, remove);

    expect(readdirSync(config)).toEqual(['target']);
  });
});
