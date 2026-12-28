// The compiled `bfloo`, run as a person runs it: its output and exit codes, a pipe closed early,
// `bfloo env`, `bfloo init` from a pipe, every licence text `bfloo licenses` has inside, with the
// release workflow's check of them, a review that passes and a gate that blocks, a run ended by a
// signal, a folder's `.env` and `bunfig.toml` and a script named in the environment kept out, each
// beside plain Bun's behaviour, `BUN_BE_BUN` refused, and the build script's `--version`,
// `--outfile`, `--target` and `--compile-executable-path`, with a crash that names its source, a Bun
// that can't be trimmed, and a wrong call, a failed compile and a package without a licence text
// ended as they should

import { Glob } from 'bun';
import { describe, expect, onTestFinished, test } from 'bun:test';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

import { errorCode } from '@bfloo/error-code';
import {
  bflooBinary,
  createRepo,
  type DatabaseConnection,
  describePostgres,
  eventually,
  freshDatabase,
  git,
  gitEnvironment,
  runBfloo,
  runProcess,
  tempFolder
} from '@bfloo/test-harness';

import { BUILD_USAGE } from '../scripts/build-options.ts';
import { licenceTexts, textLines } from '../scripts/licence-texts.ts';
import { CONFIG_DOCS } from './config/constants.ts';
import { Licences_BunSchema } from './licences/schema.ts';
import { BFLOO_HELP as HELP } from './program/help.fixtures.ts';
import { SOUND } from './test/config.fixtures.ts';

// A project reaching its database by DATABASE_URL, which the config reads from the files listed in
// `envFiles`, and a `.env` in its folder setting it
function envProject(envFiles: string): string {
  const folder = tempFolder();
  mkdirSync(join(folder, 'bfloo'));
  writeFileSync(
    join(folder, 'bfloo', 'config.yaml'),
    `env_files: ${envFiles}\ndatabases:\n  main: { schemas: [public] }\n` +
      'environments:\n  local:\n    connections:\n      main: { url: { env: DATABASE_URL } }\n'
  );
  writeFileSync(join(folder, '.env'), 'DATABASE_URL=postgres://app:secret@db/app\n');
  return folder;
}

// A folder set up the way a project could be: its bunfig.toml preloads a script that leaves a file
// named `ran`, so a run that reads the folder's bunfig.toml shows it
function trap(): string {
  const folder = tempFolder();
  writeFileSync(join(folder, 'bunfig.toml'), 'preload = ["./preload.ts"]\n');
  writeFileSync(join(folder, 'preload.ts'), "await Bun.write('ran', '');\n");
  return folder;
}

// The CLI's package folder
const HERE = join(import.meta.dirname, '..');

// A copy of the CLI's package in a folder of its own, for a test to change before it is built: the
// build script and what it reads, the repository's own licence, and links to the packages it bundles
// but for `yaml`, which is copied
function copyOfCli(): string {
  const copy = join(tempFolder(), 'packages', 'cli');
  for (const folder of ['licences', 'scripts', 'src']) {
    cpSync(join(HERE, folder), join(copy, folder), { recursive: true });
  }
  cpSync(join(HERE, '..', '..', 'LICENSE'), join(copy, '..', '..', 'LICENSE'));
  const packages = join(copy, 'node_modules');
  mkdirSync(packages);
  for (const name of ['@bfloo', 'zod']) {
    symlinkSync(join(HERE, 'node_modules', name), join(packages, name));
  }
  const yaml = realpathSync(join(HERE, 'node_modules', 'yaml'));
  cpSync(yaml, join(packages, 'yaml'), { recursive: true });
  return copy;
}

// The build script of a copy of the CLI whose package `yaml` came without its licence file
function buildWithoutLicence(): string {
  const copy = copyOfCli();
  rmSync(join(copy, 'node_modules', 'yaml', 'LICENSE'));
  return join(copy, 'scripts', 'build.ts');
}

// The build script of a copy of the CLI whose every run throws, on the second line of a file
function buildThatCrashes(): string {
  const copy = copyOfCli();
  writeFileSync(
    join(copy, 'src', 'program', 'run.ts'),
    "export async function run(): Promise<never> {\n  throw new Error('made to crash');\n}\n"
  );
  return join(copy, 'scripts', 'build.ts');
}

// What Bun marks the part of itself with that `--trim` reads
const TRIM_MARK = 'bun_trim';

// The Bun that runs the spec, without that mark
function withoutTrimMark(): Buffer {
  const bun = readFileSync(process.execPath);
  let at = bun.indexOf(TRIM_MARK);
  while (at !== -1) {
    bun.write('bun_none', at);
    at = bun.indexOf(TRIM_MARK, at);
  }
  return bun;
}

describe('the compiled bfloo', () => {
  test('prints its version on stdout', async () => {
    const run = await runBfloo(['--version'], { cwd: tempFolder() });

    expect(run).toEqual({ exitCode: 0, signal: null, stdout: '0.0.0-dev\n', stderr: '' });
  });

  // The build is made in the test's own folder, never in dist, which the other binary specs run.
  // It covers a relative `--outfile` (resolved against the folder the script starts in) and a stale
  // file at the path, which the run proves replaced; that the removal comes first, so a failed
  // build leaves nothing runnable, the compile's own overwrite would hide here
  test('prints the version a release build stamped, when built with --version', async () => {
    const folder = tempFolder();
    const built = join(folder, 'out', 'bfloo');
    // A stale file already at the path, which the build must replace
    mkdirSync(join(folder, 'out'));
    writeFileSync(built, 'stale');

    const build = await runProcess(
      [
        process.execPath,
        join(import.meta.dirname, '..', 'scripts', 'build.ts'),
        '--version',
        '0.1.0-rc.1',
        '--outfile',
        'out/bfloo'
      ],
      { cwd: folder, timeout: 120_000 }
    );
    const run = await runProcess([built, '--version'], { cwd: folder });

    expect(build).toMatchObject({ exitCode: 0, signal: null, stderr: '' });
    expect(readFileSync(built).length).toBeGreaterThan(1000);
    expect(run).toEqual({ exitCode: 0, signal: null, stdout: '0.1.0-rc.1\n', stderr: '' });
    // Only the binary: the source map the compile writes beside it is gone
    expect(readdirSync(join(folder, 'out'))).toEqual(['bfloo']);

    // The same binary links the manual at its own tag: in its help, in its licences, where it
    // names its own version too, and in the header of the config a dry run of `init` would write,
    // in a project folder made as the init specs make one
    const help = await runProcess([built, '--help'], { cwd: folder });
    const licences = await runProcess([built, 'licenses', '--full'], { cwd: folder });
    const dry = await runProcess([built, 'init', '--dry-run'], {
      cwd: initRepo(),
      env: gitEnvironment()
    });

    expect(help.stdout).toContain(
      'Manual       https://github.com/bfloo-crew/bfloo/blob/v0.1.0-rc.1/manual/cli/README.md\n'
    );
    expect(licences.stdout).toContain(
      '\nBfloo 0.1.0-rc.1 · Apache 2.0 · https://github.com/bfloo-crew/bfloo/tree/v0.1.0-rc.1\n'
    );
    expect(licences.stdout).toContain(
      '\nHow to run bfloo with a changed one: https://github.com/bfloo-crew/bfloo/blob/v0.1.0-rc.1/manual/cli/licenses.md#run-bfloo-with-a-changed-bun\n'
    );
    expect(dry.stdout).toContain(
      '# Every option: https://github.com/bfloo-crew/bfloo/blob/v0.1.0-rc.1/manual/cli/config.md\n'
    );
  }, 150_000);

  // Both flags end to end with no download: this machine's own target, on the Bun that runs the
  // spec, which `--compile-executable-path` takes in place of a runtime Bun would fetch
  test('prints its version when built with --target and --compile-executable-path', async () => {
    const folder = tempFolder();
    const built = join(folder, 'bfloo');

    const build = await runProcess(
      [
        process.execPath,
        join(import.meta.dirname, '..', 'scripts', 'build.ts'),
        '--version',
        '0.1.0-rc.2',
        '--outfile',
        'bfloo',
        '--target',
        `bun-${process.platform}-${process.arch}`,
        '--compile-executable-path',
        process.execPath
      ],
      { cwd: folder, timeout: 120_000 }
    );
    const run = await runProcess([built, '--version'], { cwd: folder });

    expect(build).toMatchObject({ exitCode: 0, signal: null });
    expect(run).toEqual({ exitCode: 0, signal: null, stdout: '0.1.0-rc.2\n', stderr: '' });
    expect(readdirSync(folder)).toEqual(['bfloo']);
  }, 150_000);

  // A compile that fails: the executable is a file but no Bun, so the compile ends non-zero. The
  // script ends with that code, not 2 (which is for a wrong call), and leaves nothing at the path.
  // The stale file is removed before the compile, and Bun writes none when it fails here, so the
  // removal after a failed compile (build.ts, for a partial file) is not held by this test
  test("ends with the compile's exit code and leaves no file, when the compile fails", async () => {
    const folder = tempFolder();
    const notBun = join(folder, 'not-bun');
    writeFileSync(notBun, 'this is no Bun executable');
    // A stale file already at the path, which a failed build must not leave
    writeFileSync(join(folder, 'bfloo'), 'stale');

    const build = await runProcess(
      [
        process.execPath,
        join(import.meta.dirname, '..', 'scripts', 'build.ts'),
        '--outfile',
        'bfloo',
        '--target',
        `bun-${process.platform}-${process.arch}`,
        '--compile-executable-path',
        notBun
      ],
      { cwd: folder, timeout: 120_000 }
    );

    expect(build.signal).toBeNull();
    expect(build.exitCode).not.toBe(0);
    expect(build.exitCode).not.toBe(2);
    expect(readdirSync(folder)).toEqual(['not-bun']);
  }, 150_000);

  // The target reaches the compile: Bun refuses a target it does not have, by the Bun that runs the
  // spec, so the compile fails with Bun's own words and the script ends with its code, not 2
  test('passes --target to the compile, which refuses a target Bun does not have', async () => {
    const folder = tempFolder();

    const build = await runProcess(
      [
        process.execPath,
        join(import.meta.dirname, '..', 'scripts', 'build.ts'),
        '--outfile',
        'bfloo',
        '--target',
        'bun-nowhere-x64',
        '--compile-executable-path',
        process.execPath
      ],
      { cwd: folder, timeout: 120_000 }
    );

    expect(build.signal).toBeNull();
    expect(build.exitCode).not.toBe(0);
    expect(build.exitCode).not.toBe(2);
    expect(build.stderr).toContain('Unsupported target "nowhere" in "bun-nowhere-x64"');
    expect(readdirSync(folder)).toEqual([]);
  }, 150_000);

  // A stale file at the path, which a refused build must not leave either
  test('refuses to build with a package that has no licence text, naming it, and leaves no file', async () => {
    const folder = tempFolder();
    writeFileSync(join(folder, 'bfloo'), 'stale');

    const build = await runProcess(
      [process.execPath, buildWithoutLicence(), '--outfile', 'bfloo'],
      { cwd: folder, timeout: 120_000 }
    );

    expect(build).toEqual({
      exitCode: 1,
      signal: null,
      stdout: '',
      stderr: expect.stringMatching(
        /^No binary was built, [^\n]+:\n {2}yaml \S+ \(ISC\) holds no licence text, in a file or in its README\n$/
      )
    });
    expect(readdirSync(folder)).toEqual([]);
  }, 150_000);

  // A Bun that can't be trimmed, as Homebrew's: the one that runs the spec, without the mark that its
  // parts can be told apart. The binary has the whole of it, which `BUN_BE_BUN` shows
  test('builds on a Bun that cannot be trimmed, and says that the whole of it goes in', async () => {
    const folder = tempFolder();
    writeFileSync(join(folder, 'bun'), withoutTrimMark(), { mode: 0o755 });
    writeFileSync(join(folder, 'script.ts'), "console.log('ran');\n");

    const build = await runProcess(
      [
        process.execPath,
        join(HERE, 'scripts', 'build.ts'),
        '--outfile',
        'bfloo',
        '--target',
        `bun-${process.platform}-${process.arch}`,
        '--compile-executable-path',
        'bun'
      ],
      { cwd: folder, timeout: 120_000 }
    );
    const run = await runProcess([join(folder, 'bfloo'), '--version'], { cwd: folder });
    const asBun = await runProcess([join(folder, 'bfloo'), './script.ts'], {
      cwd: folder,
      env: { BUN_BE_BUN: '1' }
    });

    expect(build).toMatchObject({ exitCode: 0, signal: null, stderr: '' });
    expect(build.stdout).toContain('its command line cannot be left out');
    expect(run).toEqual({ exitCode: 0, signal: null, stdout: '0.0.0-dev\n', stderr: '' });
    expect(asBun).toEqual({ exitCode: 0, signal: null, stdout: 'ran\n', stderr: '' });
  }, 150_000);

  // The lines a person reports name the source file and its line, wherever the binary was built
  test('names the source file and line in a crash', async () => {
    const folder = tempFolder();

    const build = await runProcess([process.execPath, buildThatCrashes(), '--outfile', 'bfloo'], {
      cwd: folder,
      timeout: 120_000
    });
    const run = await runProcess([join(folder, 'bfloo'), '--version'], { cwd: folder });

    expect(build).toMatchObject({ exitCode: 0, signal: null, stderr: '' });
    expect(run).toMatchObject({ exitCode: 3, signal: null, stdout: '' });
    expect(run.stderr).toStartWith('✗ bfloo crashed: made to crash\n');
    expect(run.stderr).toContain('src/program/run.ts:2:');
  }, 150_000);

  // An executable that is no file is a wrong call: stopped before anything is removed or made
  test('refuses a --compile-executable-path that is no file, without compiling', async () => {
    const folder = tempFolder();

    const build = await runProcess(
      [
        process.execPath,
        join(import.meta.dirname, '..', 'scripts', 'build.ts'),
        '--target',
        'bun-linux-x64',
        '--compile-executable-path',
        'nowhere/bun'
      ],
      { cwd: folder }
    );

    expect(build.exitCode).toBe(2);
    expect(build.stdout).toBe('');
    expect(build.stderr).toStartWith("'nowhere/bun' is no file");
    expect(build.stderr).toEndWith(`\n${BUILD_USAGE}\n`);
    expect(readdirSync(folder)).toEqual([]);
  });

  // A wrong call stops before any compile: the problem and the usage on stderr, exit code 2
  test('refuses a wrong call to the build script, without compiling', async () => {
    const folder = tempFolder();

    const build = await runProcess(
      [process.execPath, join(import.meta.dirname, '..', 'scripts', 'build.ts'), '--version', 'v1'],
      { cwd: folder }
    );

    expect(build.exitCode).toBe(2);
    expect(build.stdout).toBe('');
    expect(build.stderr).toStartWith("'v1' is not a version to stamp");
    expect(build.stderr).toEndWith(`\n${BUILD_USAGE}\n`);
    expect(readdirSync(folder)).toEqual([]);
  });

  // A folder at the `--outfile` path is a wrong call too: exit code 2, not a stack trace
  test('refuses an --outfile that names a folder', async () => {
    const folder = tempFolder();

    const build = await runProcess(
      [process.execPath, join(import.meta.dirname, '..', 'scripts', 'build.ts'), '--outfile', '.'],
      { cwd: folder }
    );

    expect(build.exitCode).toBe(2);
    expect(build.stdout).toBe('');
    expect(build.stderr).toStartWith("'.' is a folder");
    expect(build.stderr).toEndWith(`\n${BUILD_USAGE}\n`);
    expect(readdirSync(folder)).toEqual([]);
  });

  // stdout is a pipe here, so the help's headings come without colour
  test('says the config is fine, then prints its help, when run with nothing inside a sound project', async () => {
    const folder = tempFolder();
    mkdirSync(join(folder, 'bfloo'));
    writeFileSync(
      join(folder, 'bfloo', 'config.yaml'),
      'databases:\n  main: { schemas: [public] }\n' +
        'environments:\n  local:\n    connections:\n      main: { url: { env: DATABASE_URL } }\n'
    );

    const run = await runBfloo([], { cwd: folder });

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: `✓ bfloo/config.yaml is fine\n\n${HELP}`,
      stderr: ''
    });
    // The development build links the manual on main, written out here and not from the build's
    // own constant
    expect(run.stdout).toContain(
      'Manual       https://github.com/bfloo-crew/bfloo/blob/main/manual/cli/README.md\n'
    );
  });

  test("shows its config's problems when run with nothing inside a project", async () => {
    const folder = tempFolder();
    mkdirSync(join(folder, 'bfloo'));
    writeFileSync(
      join(folder, 'bfloo', 'config.yaml'),
      [
        'databases:',
        '  main: { schemas: [public] }',
        'environments:',
        '  local:',
        '    conections:',
        '      main: { url: { env: DATABASE_URL } }',
        ''
      ].join('\n')
    );
    mkdirSync(join(folder, 'src'));

    const run = await runBfloo([], { cwd: join(folder, 'src') });

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout: '',
      stderr: [
        '✗ ../bfloo/config.yaml has 1 problem',
        '',
        '  1  ../bfloo/config.yaml:5:5  environments.local.conections',
        "     Unknown key 'conections': did you mean connections?",
        '',
        '  Next: put it right in ../bfloo/config.yaml.',
        '  See every config option: ' + CONFIG_DOCS,
        ''
      ].join('\n')
    });
  });

  test('says no project is here, and how to start one, when run with nothing outside one', async () => {
    const run = await runBfloo([], { cwd: tempFolder() });

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout:
        '– No Bfloo project here: no bfloo/config.yaml in this folder or any folder above it.\n' +
        'Next: bfloo init starts one.\n\n' +
        HELP,
      stderr: ''
    });
  });

  test('refuses an unknown command on stderr, with exit code 2', async () => {
    const run = await runBfloo(['chekc'], { cwd: tempFolder() });

    expect(run).toEqual({
      exitCode: 2,
      signal: null,
      stdout: '',
      stderr: '✗ bfloo has no command chekc\n\n  Next: bfloo --help lists every command.\n'
    });
  });

  test('refuses an unknown option as one line of JSON on stdout with --json, with exit code 2', async () => {
    const run = await runBfloo(['review', '--nope', '--json'], { cwd: tempFolder() });

    expect(run).toEqual({
      exitCode: 2,
      signal: null,
      stdout:
        '{"problems":[{"kind":"invalid_option","message":"bfloo review has no option --nope."}]}\n',
      stderr: ''
    });
  });

  test('refuses a review given no base and no migrate command on stderr, with exit code 2', async () => {
    const run = await runBfloo(['review'], { cwd: tempFolder() });

    expect(run).toEqual({
      exitCode: 2,
      signal: null,
      stdout: '',
      stderr: [
        '✗ bfloo review needs 2 more options',
        '',
        "  --base <ref>          the pull request's base, a branch or a commit",
        '  --migrate <command>   the command that runs your migrations',
        '',
        '  Next: bfloo review --help lists every option.',
        ''
      ].join('\n')
    });
  });

  test('ends a review that could not be made on stderr, with exit code 4', async () => {
    // A folder with a config, which a review needs, and no git repository
    const folder = tempFolder();
    mkdirSync(join(folder, 'bfloo'));
    writeFileSync(join(folder, 'bfloo', 'config.yaml'), SOUND);

    const run = await runBfloo(['review', '--base', 'main', '--migrate', 'true'], { cwd: folder });

    expect({ exitCode: run.exitCode, signal: run.signal, stdout: run.stdout }).toEqual({
      exitCode: 4,
      signal: null,
      stdout: ''
    });
    expect(run.stderr).toStartWith(
      '✗ bfloo review could not be made: this folder is in no git repository\n'
    );
  });
});

// Runs the command after it with stdout a pipe whose reader is gone, as when
// `bfloo --help | head -1` has read its line: the reader end is closed before the command starts,
// so its first write fails
const CLOSED_PIPE = 'mkfifo pipe && exec 3<>pipe 4>pipe 3<&- && rm pipe && exec "$@" >&4';

describe('a pipe its reader closed', () => {
  // The positive control: a Bun program that doesn't handle it ends with a stack trace and code 1
  test('ends plain bun with exit code 1', async () => {
    const folder = tempFolder();

    const run = await runProcess(
      ['bash', '-c', CLOSED_PIPE, 'bash', process.execPath, '-e', 'process.stdout.write("x")'],
      { cwd: folder }
    );

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout: '',
      stderr: expect.stringContaining('EPIPE: broken pipe')
    });
  });

  test('leaves bfloo to end with its own exit code, saying nothing', async () => {
    const folder = tempFolder();

    const run = await runProcess(['bash', '-c', CLOSED_PIPE, 'bash', bflooBinary(), '--help'], {
      cwd: folder
    });

    expect(run).toEqual({ exitCode: 0, signal: null, stdout: '', stderr: '' });
  });

  // Every licence text is far more than a pipe holds, so bfloo still writes when its reader ends
  test('leaves bfloo to end the same way when its reader stops after one line', async () => {
    const run = await runProcess(
      [
        'bash',
        '-c',
        '"$1" licenses --full | head -1; echo "exit code ${PIPESTATUS[0]}"',
        'bash',
        bflooBinary()
      ],
      { cwd: tempFolder() }
    );

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: expect.stringMatching(/^bfloo licenses · [^\n]+\nexit code 0\n$/),
      stderr: ''
    });
  });
});

// What Bun is made of, as the committed file holds it and the build puts it into the program
const BUN = Licences_BunSchema.parse(
  JSON.parse(readFileSync(join(import.meta.dirname, '..', 'licences', 'bun.json'), 'utf8'))
);

// Each part `bfloo licenses --full` shows after its list: what stands under its rule
function partsOf(stdout: string): string[] {
  return stdout.split(`\n${'─'.repeat(72)}\n`).slice(1);
}

// The names of Bun's parts, itself the first, whose texts are not all there to the letter, in order
// and to the end of the part
function notWhole(shown: readonly string[]): string[] {
  return [BUN.itself, ...BUN.parts]
    .filter(({ name, texts }, at) => {
      const part = shown[at] ?? '';
      const whole = texts.map((key) => BUN.texts[key]?.join('\n')).join('\n\n');
      return !part.startsWith(name) || !part.endsWith(`\n\n${whole}\n`);
    })
    .map(({ name }) => name);
}

// The npm packages shown whose texts are not all there to the letter and to the end of the part, by
// what is installed: each is looked for at the name and the version the part's first line says
function npmNotWhole(shown: readonly string[]): string[] {
  const store = join(import.meta.dirname, '..', '..', '..', 'node_modules', '.bun');
  return shown.filter((part) => {
    // 1. The package's folder, whose name in the store can end in `+` and a mark of what it needs
    const [name = '', version = ''] = part.split(' ');
    const folders = new Glob(`${name}@${version}{,+*}/node_modules/${name}`);
    const [folder] = folders.scanSync({ cwd: store, onlyFiles: false, dot: true });
    if (folder === undefined) return true;

    // 2. Its texts, as the build finds them (`licence-texts.unit.spec.ts` holds how)
    const texts = licenceTexts({
      names: readdirSync(join(store, folder)),
      read: (file) => readFileSync(join(store, folder, file), 'utf8')
    });
    const whole = texts.map((text) => textLines(text).join('\n')).join('\n\n');
    return whole === '' || !part.endsWith(`\n\n${whole}\n`);
  });
}

// A licence file, by its path from the CLI's folder, as the command shows it: without the blank
// lines at its end
function licenceAt(path: string): string {
  return `${readFileSync(join(import.meta.dirname, '..', path), 'utf8').trimEnd()}\n`;
}

// What is read here of the release workflow: the steps of the job that runs each platform's binary
const ReleaseWorkflow_Schema = z.object({
  jobs: z.object({
    verify: z.object({
      steps: z.array(z.object({ name: z.string().optional(), run: z.string().optional() }))
    })
  })
});

// The script of a step of that job, by the step's name
function releaseStep(name: string): string {
  const file = join(import.meta.dirname, '..', '..', '..', '.github', 'workflows', 'release.yml');
  const { jobs } = ReleaseWorkflow_Schema.parse(Bun.YAML.parse(readFileSync(file, 'utf8')));
  const step = jobs.verify.steps.find((one) => one.name === name);
  if (step?.run === undefined) throw new Error(`release.yml runs nothing named "${name}"`);
  return step.run;
}

describe('bfloo licenses', () => {
  test('writes every text of Bfloo and of all that is inside through a pipe, to the letter', async () => {
    const run = await runBfloo(['licenses', '--full'], { cwd: tempFolder() });
    const [own, ...inside] = partsOf(run.stdout);

    expect({ ...run, stdout: '' }).toEqual({ exitCode: 0, signal: null, stdout: '', stderr: '' });
    expect(own).toBe(
      'Bfloo 0.0.0-dev · Apache 2.0 · https://github.com/bfloo-crew/bfloo/tree/main\n\n' +
        licenceAt('../../LICENSE')
    );
    expect(notWhole(inside)).toEqual([]);

    // Every npm package inside, written out here and not read from the build: a new one is a line
    // more, once a person has looked at its licence
    const packages = inside.slice(1 + BUN.parts.length);

    expect(npmNotWhole(packages)).toEqual([]);
    expect(packages.map((part) => part.split(' ')[0])).toEqual([
      'pg',
      'pg-cloudflare',
      'pg-connection-string',
      'pg-int8',
      'pg-pool',
      'pg-protocol',
      'pg-types',
      'pgpass',
      'postgres-array',
      'postgres-bytea',
      'postgres-date',
      'postgres-interval',
      'split2',
      'xtend',
      'yaml',
      'zod'
    ]);
    // The last text of all, whose end is the end of what was written
    expect(inside.at(-1)).toEndWith(`\n\n${licenceAt('node_modules/zod/LICENSE')}`);
  });

  // The workflow looks for a line of this output, and runs only for a release: a line worded
  // another way fails here first. The runner may force colours, which the line can't have
  test('passes the check the release workflow makes of its texts, colours forced or not', async () => {
    const folder = tempFolder();
    mkdirSync(join(folder, 'bin'));
    symlinkSync(bflooBinary(), join(folder, 'bin', 'bfloo'));

    const script = releaseStep('The binary prints its licence texts, for the Bun inside it');
    const run = await runProcess(['bash', '-c', script], {
      cwd: folder,
      env: { RUNNER_TEMP: folder, FORCE_COLOR: '1' }
    });

    expect(run).toEqual({ exitCode: 0, signal: null, stdout: '', stderr: '' });
  });

  test('says from source that only a built bfloo has them, with exit code 1', async () => {
    const run = await runProcess(
      [process.execPath, join(import.meta.dirname, 'main.ts'), 'licenses'],
      { cwd: tempFolder() }
    );

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout: '',
      stderr: expect.stringMatching(/^✗ This bfloo runs from source, [^\n]+\n/)
    });
  });
});

describe('bfloo env', () => {
  test('says where each variable comes from, from a listed .env, and prints no value', async () => {
    const run = await runBfloo(['env'], { cwd: envProject('[.env]') });

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: [
        'bfloo env · all set · local reads 1 variable',
        '',
        '  local   reads .env',
        '  └─ ✓ DATABASE_URL   .env, line 1',
        ''
      ].join('\n'),
      stderr: ''
    });
  });

  test("takes a variable from the shell before a listed .env, and names the .env's value", async () => {
    const run = await runBfloo(['env'], {
      cwd: envProject('[.env]'),
      env: { DATABASE_URL: 'postgres://shell/app' }
    });

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: [
        'bfloo env · all set · local reads 1 variable',
        '',
        '  local   reads .env',
        '  └─ ✓ DATABASE_URL   the shell (.env, line 1, has another value, not used)',
        ''
      ].join('\n'),
      stderr: ''
    });
  });
});

// A repository in a folder named `shop`, which names the database init writes, whose `.env.local`
// sets the database's address, with a password in it
function initRepo(): string {
  // 1. An empty repository in a folder named `shop`
  const repo = createRepo('shop');

  // 2. The address
  writeFileSync(join(repo, '.env.local'), 'DATABASE_URL=postgres://app:hunter2@localhost/app\n');
  return repo;
}

// stdin is a pipe here, so no question is asked: the guess is taken, and said
describe('bfloo init', () => {
  test('writes the config from a piped run, its summary on stdout, no value in it', async () => {
    const repo = initRepo();

    const run = await runBfloo(['init'], { cwd: repo, env: gitEnvironment() });

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: [
        'bfloo init · done, with a warning · wrote bfloo/config.yaml',
        '',
        '  ⚠ The schemas to compare, public, are a starting point, not read from your database (bfloo init never connects): check them in bfloo/config.yaml, and list every schema your migrations make',
        '',
        '  database      shop',
        '  schemas       public',
        '  environment   local, reads DATABASE_URL from .env.local',
        '  ✓ .gitignore made, with .env.local',
        '',
        '  Next',
        '  1. bfloo env    where each variable comes from',
        '  2. bfloo ping   connect, read-only, and check it',
        ''
      ].join('\n'),
      stderr: ''
    });
    expect(existsSync(join(repo, 'bfloo', 'config.yaml'))).toBe(true);
  });

  test('gives one line of JSON with --json', async () => {
    const run = await runBfloo(['init', '--json'], { cwd: initRepo(), env: gitEnvironment() });

    expect({ ...run, stdout: JSON.parse(run.stdout) }).toMatchObject({
      exitCode: 0,
      signal: null,
      stdout: { written: true, config: 'bfloo/config.yaml' },
      stderr: ''
    });
  });

  test('refuses a second run on stderr, with exit code 1', async () => {
    const repo = initRepo();
    await runBfloo(['init'], { cwd: repo, env: gitEnvironment() });

    const run = await runBfloo(['init'], { cwd: repo, env: gitEnvironment() });

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout: '',
      stderr: expect.stringMatching(/^✗ bfloo\/config\.yaml is here already\n/)
    });
  });
});

// A binary built with Bun's defaults reads `.env` and `bunfig.toml` from the folder it runs in:
// the .env's values would reach bfloo's environment, and a preload in a project's bunfig.toml
// would run inside bfloo. scripts/build.ts turns both off; these hold each half
describe('a .env in the folder', () => {
  // The positive control: without the build's switch, Bun reads the folder's .env by itself
  test('reaches the environment of plain bun', async () => {
    const run = await runProcess(
      [process.execPath, '-e', 'console.log(process.env.DATABASE_URL ?? "unset")'],
      { cwd: envProject('[]') }
    );

    expect(run.stdout).toBe('postgres://app:secret@db/app\n');
  });

  test("doesn't reach bfloo when the config doesn't list it", async () => {
    const run = await runBfloo(['env'], { cwd: envProject('[]') });

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: [
        'bfloo env · 1 not set · local reads 1 variable',
        '',
        '  local   reads only the shell',
        '  └─ ✗ DATABASE_URL   not set: looked in the shell',
        '',
        '  Next: set it in the shell or in a file the environment reads, then bfloo ping',
        ''
      ].join('\n'),
      stderr: ''
    });
  });
});

// libpq's variables, as a developer's shell may hold them, each a way pg would reach elsewhere or
// as someone else if it read them: PGOPTIONS's role shows in what the server says of the session
const PG_VARIABLES = {
  PGHOST: 'nowhere.invalid',
  PGPORT: '1',
  PGUSER: 'nobody',
  PGPASSWORD: 'wrong',
  PGDATABASE: 'nowhere',
  PGSSLMODE: 'verify-full',
  PGSSLNEGOTIATION: 'direct',
  PGOPTIONS: '-c role=pg_read_all_data'
};

// main.ts takes PG* out of bfloo's environment, which no unit spec reaches
describePostgres("libpq's PG* variables in the shell", () => {
  // The positive control: plain pg, given no options, takes PGOPTIONS's role
  test('change the role plain pg connects as', async () => {
    const { connection } = await freshDatabase();
    const code = [
      "const { Client } = await import('pg');",
      'const client = new Client(JSON.parse(process.env.SERVER));',
      'await client.connect();',
      "console.log((await client.query('SELECT current_user AS role')).rows[0].role);",
      'await client.end();'
    ].join('\n');

    const run = await runProcess([process.execPath, '--no-env-file', '-e', code], {
      cwd: import.meta.dirname,
      env: {
        SERVER: JSON.stringify({ ...connection, tls: undefined }),
        PGOPTIONS: PG_VARIABLES.PGOPTIONS
      },
      timeout: 10_000
    });

    expect(run.stdout).toBe('pg_read_all_data\n');
  });

  test("don't reach bfloo ping, which connects as the config says", async () => {
    const { connection } = await freshDatabase();
    const { user, password, host, port, database } = connection;

    const run = await runBfloo(['ping'], {
      cwd: envProject('[]'),
      env: {
        ...PG_VARIABLES,
        DATABASE_URL: `postgres://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}`
      },
      timeout: 15_000
    });

    expect({ exitCode: run.exitCode, line: run.stdout.split('\n')[3] }).toEqual({
      exitCode: 0,
      line: expect.stringMatching(/ {3}postgres \(superuser\) {3}no TLS, this machine$/)
    });
  }, 20_000);

  // PGPASSWORD holds the right password here: a connection that took it would get in
  test("leave an address without a password without one, PGPASSWORD's right one unused", async () => {
    const { connection } = await freshDatabase();
    const { user, password, host, port, database } = connection;

    const run = await runBfloo(['ping'], {
      cwd: envProject('[]'),
      env: {
        ...PG_VARIABLES,
        PGPASSWORD: password,
        DATABASE_URL: `postgres://${user}@${host}:${port}/${database}`
      },
      timeout: 15_000
    });

    expect({ exitCode: run.exitCode, line: run.stdout.split('\n')[3] }).toEqual({
      exitCode: 1,
      line: '  └─ ✗ main   the server asks for a password, and DATABASE_URL gives none'
    });
  }, 20_000);
});

// A server on 127.0.0.1 that takes connections and never answers, closed when the test ends, and
// a promise of the first connection, the cue that bfloo is waiting on it
async function silentServer() {
  const connected = Promise.withResolvers<void>();
  const server = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: { open: () => connected.resolve(), data: () => {} }
  });
  onTestFinished(() => server.stop(true));
  return { port: server.port, connected: connected.promise };
}

// main.ts stops the progress on a signal, then ends the run with the code a shell gives it. Off a
// terminal, `ping`'s transient progress writes nothing, so what the stop shows (the stopped
// lines, the cursor given back) is the terminal package's specs', not these
// (packages/terminal/src/progress.unit.spec.ts); these hold the codes, and that the run ends
describe('a signal while bfloo ping waits on a server', () => {
  test.each([
    { signal: 'SIGINT', code: 130 },
    { signal: 'SIGTERM', code: 143 },
    { signal: 'SIGHUP', code: 129 }
  ] as const)('ends the run with exit code $code for $signal', async ({ signal, code }) => {
    const server = await silentServer();
    const child = Bun.spawn([bflooBinary(), 'ping'], {
      cwd: envProject('[]'),
      env: {
        PATH: process.env.PATH ?? '',
        DATABASE_URL: `postgres://app@127.0.0.1:${server.port}/app`
      },
      stdout: 'ignore',
      stderr: 'ignore'
    });

    await server.connected;
    child.kill(signal);

    expect({ code: await child.exited, signal: child.signalCode }).toEqual({ code, signal: null });
  });
});

// The address of a database as a person's CI would set it
function addressOf({ user, password, host, port, database }: DatabaseConnection): string {
  return `postgresql://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

// A repository of the project's config (`SOUND`) and two commits, `main~1` and `main`, with a
// migration in each
function migratingRepo(): string {
  // 1. The config and the migrations, a commit each
  const repo = createRepo();
  mkdirSync(join(repo, 'bfloo'));
  mkdirSync(join(repo, 'migrations'));
  const commit = (path: string, text: string) => {
    writeFileSync(join(repo, path), text);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'commit');
  };
  commit('bfloo/config.yaml', SOUND);
  commit('migrations/001.sql', 'CREATE TABLE users (id integer PRIMARY KEY);');
  commit('migrations/002.sql', 'CREATE TABLE posts (id integer PRIMARY KEY);');
  return repo;
}

// The command that runs the test migrator, with the bun that runs the tests
const MIGRATE = `"${process.execPath}" "${join(import.meta.dirname, 'test', 'migrator.fixtures.ts')}"`;

// The two commands a CI runs, from their arguments to their verdict, the throwaway a database the
// test made (so no container starts). What each verdict says is the commands' own specs'; these
// hold that the compiled build reaches one, and puts it on the right stream with its exit code
describePostgres('a run that reaches its verdict', () => {
  test('passes a review of a pull request that adds a table, its comment and record written', async () => {
    const { connection } = await freshDatabase();
    const out = tempFolder();
    const comment = join(out, 'comment.md');
    const record = join(out, 'record.json');

    const run = await runBfloo(
      [
        'review',
        '--base',
        'main~1',
        '--head',
        'main',
        '--migrate',
        MIGRATE,
        '--comment',
        comment,
        '--record',
        record
      ],
      {
        cwd: migratingRepo(),
        env: {
          ...gitEnvironment(),
          TMPDIR: tempFolder(),
          BFLOO_REPLAY_DATABASE_URL: addressOf(connection)
        },
        timeout: 60_000
      }
    );

    expect(run).toEqual({
      exitCode: 0,
      signal: null,
      stdout: expect.stringMatching(/^bfloo review · passed · [^]*\n {2}\+ posts {3}table added\n/),
      stderr: ''
    });
    expect(run.stdout).toEndWith(
      `\n  Wrote the comment to ${comment}.\n  Wrote the record to ${record}.\n`
    );
    expect(readFileSync(comment, 'utf8')).toStartWith('<!-- bfloo:review -->\n');
    expect(JSON.parse(readFileSync(record, 'utf8'))).toMatchObject({
      bfloo_version: '0.0.0-dev',
      changes: [{ type: 'table-added' }],
      outcome: 'passed'
    });
  }, 90_000);

  // The target is empty, where the deployed commit makes `users`: drift, which blocks
  test('blocks a gate whose target has drifted, as one line of JSON with exit code 1', async () => {
    const target = await freshDatabase();
    const throwaway = await freshDatabase();

    const run = await runBfloo(
      [
        'gate',
        '--json',
        '--env',
        'local',
        '--deployed',
        'main~1',
        '--head',
        'main',
        '--migrate',
        MIGRATE
      ],
      {
        cwd: migratingRepo(),
        env: {
          ...gitEnvironment(),
          TMPDIR: tempFolder(),
          DATABASE_URL: addressOf(target.connection),
          BFLOO_REPLAY_DATABASE_URL: addressOf(throwaway.connection)
        },
        timeout: 60_000
      }
    );

    expect(run).toEqual({
      exitCode: 1,
      signal: null,
      stdout: expect.stringMatching(/^\{.*\}\n$/),
      stderr: ''
    });
    expect(JSON.parse(run.stdout)).toMatchObject({
      drift: [{ type: 'table-removed', table: { name: 'users' } }],
      changes: [{ type: 'table-added' }],
      outcome: 'blocked'
    });
  }, 90_000);
});

// The pid in a file, or `NaN` while the file is not there or holds none
function pidIn(file: string): number {
  return existsSync(file) ? Number.parseInt(readFileSync(file, 'utf8'), 10) : Number.NaN;
}

// Whether a process is gone: signal 0 only asks, and ESRCH says no such process exists
function isGone(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return errorCode(error) === 'ESRCH';
  }
}

// Runs `bfloo` with these arguments on a migrate command that starts a child of its own and waits
// for it, the run's throwaway a database the test made (so no container starts), until the child
// is running; then sends the signal, and gives how bfloo ended, what it printed on each stream, and
// whether the child is gone. Nothing outlives the test, whatever happened: bfloo and the child are
// killed, either one already gone left alone
async function interruptedRun(
  args: string[],
  signal: NodeJS.Signals,
  variables: Record<string, string>
) {
  // 1. The migrate command: its child's pid goes in a file, which says the command has started
  const pidFile = join(tempFolder(), 'child.pid');
  const migrate = `sleep 600 & echo $! > "${pidFile}"; wait`;

  // 2. bfloo, with its checkouts made in a folder of the test's
  const child = Bun.spawn([bflooBinary(), ...args, '--migrate', migrate], {
    cwd: migratingRepo(),
    env: { ...gitEnvironment(), TMPDIR: tempFolder(), ...variables },
    stdout: 'pipe',
    stderr: 'pipe'
  });
  const stdout = new Response(child.stdout).text();
  const stderr = new Response(child.stderr).text();

  // 3. The child's pid, kept as soon as it is read: `tempFolder()` removes the pid file before a
  // callback registered after it runs, so the callback below could not read it
  let pid = Number.NaN;
  onTestFinished(() => {
    child.kill('SIGKILL');
    if (Number.isNaN(pid)) return;
    try {
      process.kill(pid, 'SIGKILL');
    } catch (error) {
      if (errorCode(error) !== 'ESRCH') throw error;
    }
  });

  // 4. The signal, once the command's child runs
  await eventually(
    () => {
      pid = pidIn(pidFile);

      expect(pid).not.toBeNaN();
    },
    { timeout: 30_000 }
  );
  child.kill(signal);

  // 5. How bfloo ended, then the child's end
  const ended = { code: await child.exited, signal: child.signalCode };
  await eventually(() => expect(isGone(pid)).toBe(true), { timeout: 15_000 });
  return { ended, stdout: await stdout, stderr: await stderr };
}

// With `--json` no progress starts and no question is asked, and the migrate command, which runs
// in a process group of its own so the terminal's Ctrl+C does not reach it, is stopped by an 'exit'
// handler that only a process ending through `process.exit` runs: so main.ts must handle the
// signals of a run that shows nothing too (`lib/command.ts`'s `runCommand`)
describePostgres('a signal while a --json run waits on the migrate command', () => {
  test.each([
    { signal: 'SIGINT', code: 130 },
    { signal: 'SIGTERM', code: 143 },
    { signal: 'SIGHUP', code: 129 }
  ] as const)(
    'ends bfloo review with exit code $code for $signal and stops the command and its child',
    async ({ signal, code }) => {
      const { connection } = await freshDatabase();

      const run = await interruptedRun(
        ['review', '--json', '--base', 'main~1', '--head', 'main'],
        signal,
        { BFLOO_REPLAY_DATABASE_URL: addressOf(connection) }
      );

      expect(run).toEqual({ ended: { code, signal: null }, stdout: '', stderr: '' });
    },
    90_000
  );

  // The gate reads its target first, then replays on the throwaway: two databases
  test('ends bfloo gate with exit code 143 for SIGTERM and stops the command and its child', async () => {
    const target = await freshDatabase();
    const throwaway = await freshDatabase();

    const run = await interruptedRun(
      ['gate', '--json', '--env', 'local', '--deployed', 'main~1', '--head', 'main'],
      'SIGTERM',
      {
        DATABASE_URL: addressOf(target.connection),
        BFLOO_REPLAY_DATABASE_URL: addressOf(throwaway.connection)
      }
    );

    expect(run).toEqual({ ended: { code: 143, signal: null }, stdout: '', stderr: '' });
  }, 90_000);
});

describe('a bunfig.toml in the folder', () => {
  // The positive control: without the build's switch, Bun runs the preload, so the trap works
  test('runs its preload in plain bun', async () => {
    const folder = trap();

    await runProcess([process.execPath, '-e', '0'], { cwd: folder });

    expect(existsSync(join(folder, 'ran'))).toBe(true);
  });

  test('runs no preload in the compiled bfloo', async () => {
    const folder = trap();

    const run = await runBfloo(['--version'], { cwd: folder });

    expect(run).toEqual({ exitCode: 0, signal: null, stdout: '0.0.0-dev\n', stderr: '' });
    expect(existsSync(join(folder, 'ran'))).toBe(false);
  });
});

// The ways a variable in the environment names a script for Bun to run before the program
const LOADERS = [
  { way: '--preload in BUN_OPTIONS', env: { BUN_OPTIONS: '--preload=./script.ts' } },
  { way: '--require in BUN_OPTIONS', env: { BUN_OPTIONS: '--require=./script.ts' } },
  { way: '--import in BUN_OPTIONS', env: { BUN_OPTIONS: '--import=./script.ts' } },
  { way: 'a config named in BUN_OPTIONS', env: { BUN_OPTIONS: '--config=./named.toml' } }
];

// A folder with that script, which leaves a file named `ran`, the config that preloads it, under a
// name Bun doesn't look for by itself, and a program for plain Bun
function namedScript(): string {
  const folder = tempFolder();
  writeFileSync(join(folder, 'script.ts'), "await Bun.write('ran', '');\n");
  writeFileSync(join(folder, 'named.toml'), 'preload = ["./script.ts"]\n');
  writeFileSync(join(folder, 'program.ts'), 'console.log(1);\n');
  return folder;
}

describe('a script named in the environment', () => {
  // The positive control: plain Bun runs the script when the variable names it, and only then
  test.each(LOADERS)('runs in plain bun: $way', async ({ env }) => {
    const folder = namedScript();

    await runProcess([process.execPath, './program.ts'], { cwd: folder });
    const ranUnnamed = existsSync(join(folder, 'ran'));
    await runProcess([process.execPath, './program.ts'], { cwd: folder, env });

    expect([ranUnnamed, existsSync(join(folder, 'ran'))]).toEqual([false, true]);
  });

  test.each(LOADERS)('never runs in the compiled bfloo, which stops: $way', async ({ env }) => {
    const folder = namedScript();

    const run = await runBfloo(['--version'], { cwd: folder, env });

    expect(run).toMatchObject({ exitCode: 1, signal: null, stdout: '' });
    expect(run.stderr).toContain('Code generation from strings disallowed');
    expect(existsSync(join(folder, 'ran'))).toBe(false);
  });

  test('opens no debugger in the compiled bfloo, which stops', async () => {
    const run = await runBfloo(['--version'], {
      cwd: tempFolder(),
      env: { BUN_INSPECT: 'ws://127.0.0.1:0/debugger' }
    });

    expect(run).toMatchObject({ exitCode: 1, signal: null, stdout: '' });
    expect(run.stderr).toContain('BUN_INSPECT cannot be used');
  });

  // The variable an editor's terminal sets for every program started in it
  test("leaves the run as it is, with one line of Bun's on stderr, for an editor's debugger", async () => {
    const run = await runBfloo(['--version'], {
      cwd: tempFolder(),
      env: { BUN_INSPECT_CONNECT_TO: 'ws://127.0.0.1:0/debugger' }
    });

    expect(run).toMatchObject({ exitCode: 0, signal: null, stdout: '0.0.0-dev\n' });
    expect(run.stderr).toMatch(/^warn: BUN_INSPECT_CONNECT_TO is ignored [^\n]*\n$/);
  });
});

// Skipped where the binary has Bun's command line inside, as on Homebrew's Bun, which can't be
// trimmed: it is then no smaller than the Bun it was built on. Never in CI, whose Bun can be
// eslint-disable-next-line no-restricted-syntax -- TODO(test-harness): a gate of the harness for a Bun that can be trimmed, which lists the suite it skipped after the run as it does for Docker
describe.skipIf(
  statSync(bflooBinary()).size >= statSync(process.execPath).size && (process.env.CI ?? '') === ''
)('BUN_BE_BUN in the environment', () => {
  test('ends the compiled bfloo with an error, as no Bun to act as is inside', async () => {
    const run = await runBfloo(['gate'], { cwd: tempFolder(), env: { BUN_BE_BUN: '1' } });

    expect(run).toMatchObject({ exitCode: 70, signal: null, stdout: '' });
    expect(run.stderr).toContain('BUN_BE_BUN is set');
  });
});
