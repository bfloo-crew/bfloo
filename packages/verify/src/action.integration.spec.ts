// The Action's shell steps (action.yml), each run for real under bash with stand-ins for what
// they call (docker, gh, openssl and bfloo itself): what a step prints, writes to the job's files
// and exits with, and the `if` that decides whether a step runs. A workflow can't run locally, so
// this holds the steps' behaviour; the self-test workflow holds the Action as a whole

import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { nameProblem } from '../../cli/src/config/schema/mappings.ts';
import { bannerMarkdown } from '../../cli/src/report/comment-images.ts';
import { COMMENT_MARKER } from '../../cli/src/report/constants.ts';
import { ROOT } from './test/checks.ts';

// What a step needs to run: its script, its `if` and the expressions of its `env:`, as written
interface Step {
  run: string;
  condition: string;
  env: Record<string, string>;
}

// What one run of a step left behind
interface StepRun {
  exitCode: number;
  stdout: string;
  stderr: string;
  /** The `key=value` lines the step appended to $GITHUB_OUTPUT. */
  outputs: string;
  /** The lines the step appended to $GITHUB_ENV. */
  environment: string;
  /** The text the step appended to $GITHUB_STEP_SUMMARY. */
  summary: string;
  /** What the stand-ins were called with, one call per line. */
  calls: string;
}

// Whether a value is an object with keys, so its fields can be read
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The step of action.yml with this name, its script and its `if`
function stepNamed(name: string): Step {
  // 1. The steps of the composite action
  const action: unknown = Bun.YAML.parse(readFileSync(join(ROOT, 'action.yml'), 'utf8'));
  const steps = isRecord(action) && isRecord(action.runs) ? action.runs.steps : undefined;
  if (!Array.isArray(steps)) throw new Error('action.yml has no steps');

  // 2. The one with the name
  for (const step of steps) {
    if (isRecord(step) && step.name === name && typeof step.run === 'string') {
      return {
        run: step.run,
        condition: typeof step.if === 'string' ? step.if : '',
        env: Object.fromEntries(
          Object.entries(isRecord(step.env) ? step.env : {}).flatMap(([key, value]) =>
            typeof value === 'string' ? [[key, value]] : []
          )
        )
      };
    }
  }
  throw new Error(`action.yml has no step named "${name}"`);
}

// The names of the action's steps, in order; a step with no name is an empty one
function stepNames(): string[] {
  const action: unknown = Bun.YAML.parse(readFileSync(join(ROOT, 'action.yml'), 'utf8'));
  const steps = isRecord(action) && isRecord(action.runs) ? action.runs.steps : undefined;
  if (!Array.isArray(steps)) throw new Error('action.yml has no steps');
  return steps.map((step) => (isRecord(step) && typeof step.name === 'string' ? step.name : ''));
}

// The `id` of the action's step with this name, which a later step reads its outcome by; none when
// no step has the name or it has no id
function stepIdOf(name: string): string | undefined {
  const action: unknown = Bun.YAML.parse(readFileSync(join(ROOT, 'action.yml'), 'utf8'));
  const steps = isRecord(action) && isRecord(action.runs) ? action.runs.steps : undefined;
  if (!Array.isArray(steps)) throw new Error('action.yml has no steps');
  const found = steps.find((step) => isRecord(step) && step.name === name);
  return isRecord(found) && typeof found.id === 'string' ? found.id : undefined;
}

// The step names a script keeps in its `names=(…)` list, in the order it checks them
function namesSaid(step: Step): string[] {
  const list = /names=\(([^)]*)\)/u.exec(step.run)?.[1] ?? '';
  return [...list.matchAll(/"([^"]*)"/gu)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]]
  );
}

// The names, among those a script says, whose outcome its `outcomes=(…)` list does not read from
// the step's own id through an `env:` entry, or that have no such entry
function outcomesNotOwn(step: Step): string[] {
  const list = /outcomes=\(([^)]*)\)/u.exec(step.run)?.[1] ?? '';
  const variables = [...list.matchAll(/\$(\w+)/gu)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]]
  );
  return namesSaid(step).filter((name, index) => {
    const id = stepIdOf(name);
    const variable = variables[index];
    return (
      id === undefined ||
      variable === undefined ||
      step.env?.[variable] !== `\${{ steps.${id}.outcome }}`
    );
  });
}

// A script for a stand-in, written executable into the folder the steps find it in
function stub(folder: string, name: string, body: string): void {
  const path = join(folder, name);
  writeFileSync(path, `#!/bin/bash\n${body}\n`);
  chmodSync(path, 0o755);
}

// The folder of one test: the stand-ins in `bin`, the job's files, and a record of their calls
let work = '';

beforeEach(() => {
  // 1. The folder, and the stand-ins every step may call
  work = mkdtempSync(join(tmpdir(), 'bfloo-action-spec-'));
  const bin = join(work, 'bin');
  mkdirSync(bin);

  // 2. docker: logs its call, joined on one line and, in `$STUB_LOG.args`, one bracketed
  // argument per line (a split argument shows only there); `port` answers with the host port
  // docker chose
  stub(
    bin,
    'docker',
    [
      'echo "docker $*" >> "$STUB_LOG"',
      'printf "[%s]\\n" "$@" >> "$STUB_LOG.args"',
      'if [ "$1" = port ]; then echo "127.0.0.1:49153"; fi'
    ].join('\n')
  );

  // 3. openssl: a random value that shows how long it was asked to be
  stub(bin, 'openssl', 'echo "pw-$3"');

  // 4. gh: logs its call; the account the token writes as is the Action's own bot unless
  // STUB_VIEWER names another, or `denied`; the pull request's head is the step's own HEAD unless
  // STUB_PR_HEAD says another, or STUB_PULL is `denied`; a write succeeds, or is refused; a read
  // is refused, or answers with the pages given, each comment written by the Action's own bot
  // unless it has a `user` of its own
  stub(
    bin,
    'gh',
    [
      'echo "gh $*" >> "$STUB_LOG"',
      'case "$*" in',
      '  *graphql*)',
      '    if [ "${STUB_VIEWER:-}" = denied ]; then',
      '      echo "HTTP 403: Resource not accessible by integration" >&2',
      '      exit 1',
      '    fi',
      '    printf \'{"data":{"viewer":{"login":"%s"}}}\' "${STUB_VIEWER:-github-actions[bot]}"',
      '    exit 0 ;;',
      '  */pulls/*)',
      '    if [ "${STUB_PULL:-}" = denied ]; then',
      '      echo "HTTP 403: Resource not accessible by integration" >&2',
      '      exit 1',
      '    fi',
      '    printf \'{"head":{"sha":"%s"}}\' "${STUB_PR_HEAD:-$HEAD}"',
      '    exit 0 ;;',
      'esac',
      'case "$*" in *--method*)',
      '  if [ "${STUB_POST:-}" = denied ]; then',
      '    echo "HTTP 403: Resource not accessible by integration" >&2',
      '    exit 1',
      '  fi',
      '  exit 0 ;;',
      'esac',
      'if [ "${STUB_GET:-}" = denied ]; then',
      '  echo "HTTP 403: Resource not accessible by integration" >&2',
      '  exit 1',
      'fi',
      'printf "%s" "${STUB_PAGES:-[]}" | jq -c \'[.[] | if has("user") then . else .user = {login: "github-actions[bot]"} end]\''
    ].join('\n')
  );

  // 5. git: logs its call; the tag list given, or a failure as when GitHub cannot be reached
  stub(
    bin,
    'git',
    [
      'echo "git $*" >> "$STUB_LOG"',
      'if [ "${STUB_GIT:-}" = unreachable ]; then',
      '  echo "fatal: unable to access \'https://github.com/bfloo-crew/bfloo/\'" >&2',
      '  exit 128',
      'fi',
      'printf "%s" "${STUB_TAGS:-}"'
    ].join('\n')
  );
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

// Runs a step's script under bash with the variables given and the stand-ins first on the PATH
function runStep(step: Step, env: Record<string, string>): StepRun {
  // 1. The job's files, empty, in the test's folder: outside a test there is none, and they would be
  // written into the repository
  if (work === '') throw new Error('A step is run inside a test, where its folder exists');
  const files = {
    GITHUB_OUTPUT: join(work, 'output'),
    GITHUB_ENV: join(work, 'env'),
    GITHUB_STEP_SUMMARY: join(work, 'summary'),
    STUB_LOG: join(work, 'calls')
  };
  for (const path of Object.values(files)) writeFileSync(path, '');

  // 2. The run, with only the variables given (the step's `env:` is the test's to state)
  const result = Bun.spawnSync(['bash', '-c', step.run], {
    cwd: work,
    env: {
      PATH: `${join(work, 'bin')}:${process.env.PATH ?? ''}`,
      RUNNER_TEMP: work,
      ...files,
      ...env
    }
  });

  // 3. What it said and left; a step ended by a signal has no code to say
  if (result.exitCode === null) {
    throw new Error(`The step was ended by ${result.signalCode ?? 'a signal'}.`);
  }
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
    outputs: readFileSync(files.GITHUB_OUTPUT, 'utf8'),
    environment: readFileSync(files.GITHUB_ENV, 'utf8'),
    summary: readFileSync(files.GITHUB_STEP_SUMMARY, 'utf8'),
    calls: readFileSync(files.STUB_LOG, 'utf8')
  };
}

// The marker every comment of bfloo starts with
const MARKER = '<!-- bfloo:review -->';

// The grey banner of a review that could not run on main, as the step that chooses the banner
// hands it on to the steps that write the comment (`BANNER`) when the Action is not used at a
// release's tag, and as the CLI's development build writes it
const NOT_RUN_BANNER =
  '<picture><source media="(max-width: 1219px)" srcset="https://raw.githubusercontent.com/bfloo-crew/bfloo/main/assets/comment/banner-not-run-narrow.svg" width="280" height="48"><img src="https://raw.githubusercontent.com/bfloo-crew/bfloo/main/assets/comment/banner-not-run.svg" width="720" height="48" alt="bfloo review could not run"></picture>';

// The repository the Action is released from, as `github.action_repository` gives it
const REPOSITORY = 'bfloo-crew/bfloo';

// The pull request's head commit a run reviewed, which the comment steps compare with the head the
// pull request has when they write
const HEAD_COMMIT = '1f2e3d4c5b6a79881f2e3d4c5b6a79881f2e3d4c';

// The commit of a pull request pushed to again, after a run began
const NEWER_COMMIT = '9a8b7c6d5e4f30219a8b7c6d5e4f30219a8b7c6d';

// A commit the Action is used at by its full hash
const COMMIT = '7552a1c25c14965e9e03a73a0c60079dc0d826a3';

// Another commit, which a tag may name, or an annotated tag's own object
const OTHER = 'a33dc4d3b0ab1d4eb9b1d3f2e3c3b0a1b2c3d4e5';

// One line of `git ls-remote --tags`: the commit, a tab and the tag's ref
function tagLine(commit: string, tag: string): string {
  return `${commit}\trefs/tags/${tag}\n`;
}

// The `version` output of a run of the step that reads the release
function versionOf(run: StepRun): string {
  const line = run.outputs.split('\n').find((entry) => entry.startsWith('version='));
  return line?.slice('version='.length) ?? 'no version output';
}

describe('Read the release the Action is at', () => {
  const step = stepNamed('Read the release the Action is at');

  // The banner line the step hands on, for the ref the Action is used at in this repository
  function bannerFor(ref: string, tags = ''): string {
    const run = runStep(step, { ACTION_REPOSITORY: REPOSITORY, ACTION_REF: ref, STUB_TAGS: tags });
    const line = run.outputs.split('\n').find((entry) => entry.startsWith('line='));
    return line?.slice('line='.length) ?? 'no line output';
  }

  test('takes the repository and the ref through env: and writes neither into its script', () => {
    expect(step.run).not.toContain('${{');
    expect(step.env).toEqual({
      ACTION_REPOSITORY: '${{ github.action_repository }}',
      ACTION_REF: '${{ github.action_ref }}'
    });
  });

  test.each([
    ['v0.1.0', '0.1.0'],
    ['v1.2.3', '1.2.3'],
    ['v10.20.30', '10.20.30'],
    ['v1.2.3-rc.1', '1.2.3-rc.1'],
    ['v1.2.3-rc.12', '1.2.3-rc.12']
  ])('links the banner at the tag %s, as the CLI of that release does', (ref, version) => {
    expect(bannerFor(ref)).toBe(bannerMarkdown('not-run', version));
    expect(bannerFor(ref)).toContain(`/bfloo-crew/bfloo/${ref}/assets/comment/`);
  });

  test.each([
    '',
    'main',
    'v1',
    'v1.2',
    '1.2.3',
    'V1.2.3',
    'v01.2.3',
    'v1.2.03',
    'v1.2.3-rc.0',
    'v1.2.3-rc.01',
    'v1.2.3-beta.1',
    'v1.2.3+build',
    'v1.2.3.4',
    'feat/x',
    'a33dc4d3b0ab1d4eb9b1d3f2e3c3b0a1b2c3d4e5',
    'v1.2.3 ',
    'v1.2.3\nv1.2.4'
  ])('links the banner on main, as a development build does, for the ref %j', (ref) => {
    expect(bannerFor(ref)).toBe(NOT_RUN_BANNER);
    expect(bannerFor(ref)).toBe(bannerMarkdown('not-run', '0.0.0-dev'));
  });

  // The `version` output the step hands on, for the ref the Action is used at in this repository
  function versionFor(ref: string): string {
    return versionOf(runStep(step, { ACTION_REPOSITORY: REPOSITORY, ACTION_REF: ref }));
  }

  test.each([
    ['v0.1.0', '0.1.0'],
    ['v1.2.3', '1.2.3'],
    ['v10.20.30', '10.20.30'],
    ['v1.2.3-rc.1', '1.2.3-rc.1'],
    ['main', ''],
    ['', ''],
    ['v1', ''],
    ['v01.2.3', ''],
    ['v1.2.3-rc.0', ''],
    ['v1.2.3\nv1.2.4', ''],
    ['a33dc4d3b0ab1d4eb9b1d3f2e3c3b0a1b2c3d4e5', '']
  ])('gives the version of the ref %j: %j', (ref, version) => {
    expect(versionFor(ref)).toBe(version);
  });

  // The run of the step at a commit's full hash, with the tag list git gives, or git unreachable
  function atHash(tags: string, git: 'reachable' | 'unreachable' = 'reachable'): StepRun {
    return runStep(step, {
      ACTION_REPOSITORY: REPOSITORY,
      ACTION_REF: COMMIT,
      STUB_TAGS: tags,
      STUB_GIT: git
    });
  }

  test('asks the repository’s own address for its tags at a full hash, with no token', () => {
    const run = atHash('');

    expect(run.calls).toContain('ls-remote --tags https://github.com/bfloo-crew/bfloo');
    expect(run.calls).not.toMatch(/token|@github\.com/i);
  });

  test.each([
    ['a lightweight tag', tagLine(COMMIT, 'v0.1.0'), '0.1.0'],
    [
      'an annotated tag, by the commit it names',
      `${tagLine(OTHER, 'v0.1.0')}${tagLine(COMMIT, 'v0.1.0^{}')}`,
      '0.1.0'
    ],
    ['a candidate', tagLine(COMMIT, 'v0.1.0-rc.2'), '0.1.0-rc.2'],
    [
      'a candidate and its final, as the final',
      `${tagLine(COMMIT, 'v0.1.0-rc.2')}${tagLine(COMMIT, 'v0.1.0')}`,
      '0.1.0'
    ],
    [
      'two finals, as the higher by number',
      `${tagLine(COMMIT, 'v0.10.0')}${tagLine(COMMIT, 'v0.9.0')}`,
      '0.10.0'
    ],
    [
      'two candidates, as the higher by number',
      `${tagLine(COMMIT, 'v0.1.0-rc.10')}${tagLine(COMMIT, 'v0.1.0-rc.9')}`,
      '0.1.0-rc.10'
    ],
    [
      'a release tag among others, leaving a moving tag and another commit’s tag out',
      `${tagLine(COMMIT, 'v1')}${tagLine(OTHER, 'v0.2.0')}${tagLine(COMMIT, 'v0.1.0')}`,
      '0.1.0'
    ]
  ])('builds the release a full hash is when %s names it', (_case, tags, version) => {
    const run = atHash(tags);

    expect(run.exitCode).toBe(0);
    expect(versionOf(run)).toBe(version);
    expect(run.stdout).toContain(`The commit ${COMMIT} is the release v${version}.`);
  });

  test('links the banner at the tag a full hash is the release of', () => {
    expect(bannerFor(COMMIT, tagLine(COMMIT, 'v0.1.0-rc.2'))).toBe(
      bannerMarkdown('not-run', '0.1.0-rc.2')
    );
  });

  test.each([
    ['no tag at all', ''],
    ['only another commit’s release tag', tagLine(OTHER, 'v0.1.0')],
    ['only tags of no release’s shape', `${tagLine(COMMIT, 'v1')}${tagLine(COMMIT, 'nightly')}`]
  ])('builds a development build at a full hash with %s, and warns of nothing', (_case, tags) => {
    const run = atHash(tags);

    expect(run.exitCode).toBe(0);
    expect(versionOf(run)).toBe('');
    expect(run.stdout).not.toContain('::warning');
  });

  test('builds a development build and warns why when the tags cannot be listed', () => {
    const run = atHash(tagLine(COMMIT, 'v0.1.0'), 'unreachable');

    expect(run.exitCode).toBe(0);
    expect(versionOf(run)).toBe('');
    expect(run.stdout).toContain(
      `::warning title=Bfloo::The tags of bfloo-crew/bfloo could not be listed, so which release the commit ${COMMIT} is cannot be told`
    );
  });

  test.each(['a33dc4d', 'v0.1.0', 'main', 'feat/x', ''])(
    'never lists tags for the ref %j, which is no full hash',
    (ref) => {
      expect(runStep(step, { ACTION_REPOSITORY: REPOSITORY, ACTION_REF: ref }).calls).toBe('');
    }
  );

  test.each([
    ['a fork', 'someone/bfloo'],
    ['a repository of the same name elsewhere', 'bfloo-crew/bfloo-fork'],
    ['no repository, as `uses: ./` gives', '']
  ])('builds a development build for %s, at a release tag or its hash', (_case, repository) => {
    const atTag = runStep(step, { ACTION_REPOSITORY: repository, ACTION_REF: 'v0.1.0' });
    const atCommit = runStep(step, {
      ACTION_REPOSITORY: repository,
      ACTION_REF: COMMIT,
      STUB_TAGS: tagLine(COMMIT, 'v0.1.0')
    });

    expect([versionOf(atTag), versionOf(atCommit)]).toEqual(['', '']);
    expect(atCommit.calls).toBe('');
  });

  test('reads the repository’s name in any case, as GitHub does', () => {
    expect(
      versionOf(runStep(step, { ACTION_REPOSITORY: 'Bfloo-Crew/Bfloo', ACTION_REF: 'v0.1.0' }))
    ).toBe('0.1.0');
  });

  test('comes first, so every step after it can read what it chose', () => {
    expect(stepNames()[0]).toBe('Read the release the Action is at');
    expect(stepIdOf('Read the release the Action is at')).toBe('release');
  });
});

// What the step that chooses this run's comment hands on, for the two inputs it reads and the
// folder the runner checked the repository out in
function chosenFor(inputs: { directory?: string; database?: string; workspace?: string }): {
  marker: string;
  about: string;
} {
  // 1. The step, run with the inputs as the Action gives them: the folder's default is the workspace
  const workspace = inputs.workspace ?? '/home/runner/work/shop/shop';
  const run = runStep(stepNamed('Choose the comment of this run'), {
    WORKSPACE: workspace,
    WORKING_DIRECTORY: inputs.directory ?? workspace,
    DATABASE: inputs.database ?? ''
  });

  // 2. Its two outputs, each one line: a name that could add a line could set an output of its own
  const outputs = /^marker=(.*)\nabout=(.*)\n$/u.exec(run.outputs);
  if (outputs === null) throw new Error(`Not the two outputs: ${run.outputs}${run.stderr}`);
  return { marker: outputs[1] ?? '', about: outputs[2] ?? '' };
}

describe('Choose the comment of this run', () => {
  const step = stepNamed('Choose the comment of this run');

  test('takes the folder and the database through env: and writes none into its script', () => {
    expect(step.run).not.toContain('${{');
    expect(step.env).toEqual({
      WORKSPACE: '${{ github.workspace }}',
      WORKING_DIRECTORY: '${{ inputs.working-directory }}',
      DATABASE: '${{ inputs.database }}'
    });
  });

  test('comes before any step that can fail, so a failed build still finds its comment', () => {
    expect(stepNames()[1]).toBe('Choose the comment of this run');
    expect(stepIdOf('Choose the comment of this run')).toBe('own');
  });

  test('keeps the line the CLI writes for a project at the root that names no database', () => {
    expect(COMMENT_MARKER).toBe(MARKER);
    expect(chosenFor({})).toEqual({ marker: COMMENT_MARKER, about: '' });
  });

  test.each([
    [
      { database: 'billing' },
      '<!-- bfloo:review database=billing -->',
      'This review is for the database `billing`.'
    ],
    [
      { directory: 'apps/api' },
      '<!-- bfloo:review dir=apps/api -->',
      'This review is for the project in `apps/api`.'
    ],
    [
      { directory: 'apps/api', database: 'billing' },
      '<!-- bfloo:review dir=apps/api database=billing -->',
      'This review is for the database `billing` in `apps/api`.'
    ]
  ])('holds the folder and the database of %j', (inputs, marker, about) => {
    expect(chosenFor(inputs)).toEqual({ marker, about });
  });

  test.each([
    'apps/api',
    'apps/api/',
    './apps/api',
    './/apps//./api/',
    'apps/web/../api',
    '/home/runner/work/shop/shop/apps/api',
    '/home/runner/work/shop/shop/apps/api/'
  ])('writes the folder the same when the workflow spells it %s', (directory) => {
    expect(chosenFor({ directory }).marker).toBe('<!-- bfloo:review dir=apps/api -->');
  });

  test.each(['', '.', './', '/home/runner/work/shop/shop/', 'apps/..'])(
    'names no folder for the repository’s root, spelled %j',
    (directory) => {
      expect(chosenFor({ directory })).toEqual({ marker: MARKER, about: '' });
    }
  );

  test.each([
    ['/srv/other', '/srv/other'],
    ['..', '/home/runner/work/shop'],
    ['/home/runner/work/shop/shop2', '/home/runner/work/shop/shop2']
  ])('keeps the whole path of a folder outside the workspace, %s', (directory, written) => {
    expect(chosenFor({ directory }).marker).toBe(`<!-- bfloo:review dir=${written} -->`);
  });

  test('encodes what a folder’s name could end the line, the output or a code span with', () => {
    const { marker, about } = chosenFor({ directory: 'a --> b\nmarker=x`é' });

    expect(marker).toBe('<!-- bfloo:review dir=a%20--%3E%20b%0Amarker%3Dx%60%C3%A9 -->');
    expect(about).toBe('This review is for the project in `a%20--%3E%20b%0Amarker%3Dx%60%C3%A9`.');
  });

  test.each(['billing', 'a', 'app-2_x'])(
    'writes the database %j, a name the config can hold',
    (database) => {
      expect(nameProblem(database)).toBeUndefined();
      expect(chosenFor({ database })).toEqual({
        marker: `<!-- bfloo:review database=${database} -->`,
        about: `This review is for the database \`${database}\`.`
      });
    }
  );

  test.each([
    'Billing',
    '2app',
    '_',
    '-a',
    'a b',
    'a.b',
    'é',
    'billing -->',
    'billing\n',
    'billing\nx',
    'billing\nmarker=x'
  ])('writes the database %j, a name the config can not hold, as _ and says none', (database) => {
    expect(nameProblem(database)).toBe(
      "A name is lowercase letters, digits, '-' and '_', starting with a letter."
    );
    expect(chosenFor({ database })).toEqual({
      marker: '<!-- bfloo:review database=_ -->',
      about: ''
    });
  });
});

describe('Start a throwaway PostgreSQL', () => {
  const step = stepNamed('Start a throwaway PostgreSQL');

  test('masks the password, keeps it off the command line and hands on the address with TLS off', () => {
    const run = runStep(step, { ENGINE_IMAGE: 'postgres:16' });

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('::add-mask::pw-24');
    expect(run.calls).not.toContain('pw-24');
    expect(run.outputs).toBe('container=bfloo-replay-pw-6\n');
    expect(run.environment).toBe(
      'BFLOO_REPLAY_DATABASE_URL=postgresql://postgres:pw-24@127.0.0.1:49153/postgres?sslmode=disable\n'
    );
  });

  test('starts nothing when the job already provides a database', () => {
    const run = runStep(step, {
      ENGINE_IMAGE: 'postgres:16',
      BFLOO_REPLAY_DATABASE_URL: 'postgresql://own'
    });

    expect(run.exitCode).toBe(0);
    expect(run.calls).toBe('');
    expect(run.outputs).toBe('container=\n');
  });

  test('treats an address emptied by an earlier use as none', () => {
    const run = runStep(step, { ENGINE_IMAGE: 'postgres:16', BFLOO_REPLAY_DATABASE_URL: '' });

    expect(run.outputs).toBe('container=bfloo-replay-pw-6\n');
  });

  test('starts the image it is given, as one argument', () => {
    const run = runStep(step, { ENGINE_IMAGE: 'postgres:17; touch x' });

    expect(run.exitCode).toBe(0);
    expect(readFileSync(join(work, 'calls.args'), 'utf8')).toContain('[postgres:17; touch x]\n');
    expect(existsSync(join(work, 'x'))).toBe(false);
  });

  test('starts nothing when no image is named, so the Bfloo CLI starts its own', () => {
    const run = runStep(step, { ENGINE_IMAGE: '' });

    expect(run.exitCode).toBe(0);
    expect(run.calls).toBe('');
    expect(run.outputs).toBe('container=\n');
    expect(run.environment).toBe('');
    expect(run.stdout).toContain('the Bfloo CLI starts its own');
  });
});

describe('action.yml', () => {
  // The metadata the Action declares, parsed
  const action: unknown = Bun.YAML.parse(readFileSync(join(ROOT, 'action.yml'), 'utf8'));

  // The default of one input, or undefined when it has none
  function defaultOf(name: string): unknown {
    const input = isRecord(action) && isRecord(action.inputs) ? action.inputs[name] : undefined;
    return isRecord(input) ? input.default : undefined;
  }

  test('starts no database by default: engine-image and engine-version default to empty', () => {
    expect(defaultOf('engine-image')).toBe('');
    expect(defaultOf('engine-version')).toBe('');
  });

  // The Bfloo CLI's table of images is the one place a digest is held
  test('names no postgres: image of its own, digest or tag', () => {
    const text = readFileSync(join(ROOT, 'action.yml'), 'utf8');

    // A tag starts with a letter or digit; the address built below is `postgres:${password}`
    expect(text).not.toMatch(/\bpostgres:[a-z0-9]/i);
    expect(text).not.toMatch(/@sha256:/);
  });
});

describe('Build bfloo', () => {
  const step = stepNamed('Build bfloo');

  // What the step runs, with `bun` a stand-in that logs its call, in an action folder that holds
  // the files the step looks at; the version it is given, empty or not
  function build(version: string): StepRun {
    const action = join(work, 'action');
    mkdirSync(join(action, 'packages', 'cli', 'dist'), { recursive: true });
    writeFileSync(join(action, 'packages', 'cli', 'dist', 'bfloo'), '');
    chmodSync(join(action, 'packages', 'cli', 'dist', 'bfloo'), 0o755);
    stub(join(work, 'bin'), 'bun', 'echo "bun $*" >> "$STUB_LOG"');
    return runStep(step, { ACTION_PATH: action, VERSION: version, HUSKY: '0' });
  }

  test('takes the version from the first step through env: and writes none into its script', () => {
    expect(step.run).not.toContain('${{');
    expect(step.env.VERSION).toBe('${{ steps.release.outputs.version }}');
  });

  test('passes --version to the CLI’s own build script when the Action is at a release', () => {
    const run = build('0.1.0');

    expect(run.exitCode).toBe(0);
    expect(run.calls).toBe(
      'bun install --frozen-lockfile\nbun run --cwd packages/cli build --version 0.1.0\n'
    );
  });

  test('builds with no --version when the Action is not at a release', () => {
    const run = build('');

    expect(run.exitCode).toBe(0);
    expect(run.calls).toBe('bun install --frozen-lockfile\nbun run build\n');
    expect(run.calls).not.toContain('--version');
  });
});

describe('Remove the throwaway PostgreSQL', () => {
  const step = stepNamed('Remove the throwaway PostgreSQL');

  test('removes the container and empties the address the job keeps', () => {
    const run = runStep(step, { CONTAINER: 'bfloo-replay-x' });

    expect(run.exitCode).toBe(0);
    expect(run.calls).toBe('docker rm --force --volumes bfloo-replay-x\n');
    expect(run.environment).toBe('BFLOO_REPLAY_DATABASE_URL=\n');
  });

  // Whether a step runs is GitHub's to decide from its `if`, so the text is what can be held
  test('runs after a failure, and only when a container was started', () => {
    expect(step.condition).toContain('always()');
    expect(step.condition).toContain("steps.database.outputs.container != ''");
  });
});

describe('Review the migrations', () => {
  const step = stepNamed('Review the migrations');

  // The variables the step declares, with bfloo (a stand-in) in the action's folder
  function reviewEnv(bfloo: string): Record<string, string> {
    const dist = join(work, 'action', 'packages', 'cli', 'dist');
    mkdirSync(dist, { recursive: true });
    stub(dist, 'bfloo', bfloo);
    return {
      ACTION_PATH: join(work, 'action'),
      MIGRATE: 'migrate',
      INSTALL: '',
      URL_VARIABLE: 'DATABASE_URL',
      TIME_LIMIT: '10',
      BASE: 'base',
      HEAD: 'head',
      WORKING_DIRECTORY: work,
      DATABASE: '',
      ENGINE_VERSION: '',
      HEAD_BRANCH: '',
      BASE_BRANCH: '',
      REPOSITORY_URL: '',
      RUN_URL: '',
      BANNER: NOT_RUN_BANNER,
      MARKER,
      ABOUT: ''
    };
  }

  // The file the run named in an output (`comment`, `summary`); empty when nothing wrote it
  function fileOf(run: StepRun, output: string): string {
    const line = run.outputs.split('\n').find((entry) => entry.startsWith(`${output}=`));
    const path = line?.slice(output.length + 1) ?? '';
    return existsSync(path) ? readFileSync(path, 'utf8') : '';
  }

  // The comment file the run named in its outputs; empty when nothing wrote it
  function commentOf(run: StepRun): string {
    return fileOf(run, 'comment');
  }

  // The summary file the run named in its outputs; empty when nothing wrote it
  function summaryOf(run: StepRun): string {
    return fileOf(run, 'summary');
  }

  test('writes the form of a review that could not run when the CLI wrote no comment: the marker, the grey banner, the sentence, the end of the error in a dropdown', () => {
    const run = runStep(step, reviewEnv("echo 'base `deadbeef` names no commit' >&2\nexit 4"));

    expect(run.exitCode).toBe(0);
    expect(run.outputs).toContain('exit-code=4\n');
    expect(commentOf(run)).toBe(
      [
        MARKER,
        NOT_RUN_BANNER,
        '',
        '**Could not review:** the Bfloo CLI could not make the review, in the step "Review the migrations" (exit code 4).',
        '',
        '<details>',
        '<summary>The last line it printed</summary>',
        '',
        '```text',
        'base deadbeef names no commit',
        '```',
        '',
        '</details>',
        ''
      ].join('\n')
    );
  });

  test('starts that form with this run’s own line and says what the review is for', () => {
    const { marker, about } = chosenFor({ directory: 'apps/api', database: 'billing' });
    const run = runStep(step, {
      ...reviewEnv('echo x >&2\nexit 4'),
      MARKER: marker,
      ABOUT: about
    });

    expect(step.env).toMatchObject({
      MARKER: '${{ steps.own.outputs.marker }}',
      ABOUT: '${{ steps.own.outputs.about }}'
    });
    expect(commentOf(run)).toStartWith(`${marker}\n${NOT_RUN_BANNER}\n\n**Could not review:** `);
    expect(commentOf(run)).toContain(
      '(exit code 4).\n\nThis review is for the database `billing` in `apps/api`.\n\n<details>\n'
    );
  });

  test('uses the banner the first step chose, through env:', () => {
    expect(step.env.BANNER).toBe('${{ steps.release.outputs.line }}');
    expect(
      commentOf(runStep(step, { ...reviewEnv('echo x >&2\nexit 4'), BANNER: 'THE BANNER' }))
    ).toContain('\nTHE BANNER\n');
  });

  test('masks the password of an address in the end of the error, the mark the CLI uses', () => {
    const run = runStep(
      step,
      reviewEnv(
        [
          "echo 'connecting to postgres://app:hunter2@db.example.com:5432/app failed' >&2",
          "echo 'redis://:pw@h and mysql+ssl://root:r00t!@h/x and a://u:one@h b://v:two@g' >&2",
          "echo 'postgres://app@db/app, postgres://db:5432/app, 12:30 and https://x.test/a stay' >&2",
          'exit 4'
        ].join('\n')
      )
    );

    const comment = commentOf(run);

    expect(comment).toContain('connecting to postgres://app:***@db.example.com:5432/app failed');
    expect(comment).toContain(
      'redis://:***@h and mysql+ssl://root:***@h/x and a://u:***@h b://v:***@g'
    );
    expect(comment).toContain(
      'postgres://app@db/app, postgres://db:5432/app, 12:30 and https://x.test/a stay'
    );
    expect(comment).not.toMatch(/hunter2|r00t|:pw@|:one@|:two@/u);
    expect(summaryOf(run)).toBe(comment);
  });

  test.each([
    ['2', 'the Bfloo CLI refused the call'],
    ['3', 'the Bfloo CLI crashed'],
    ['4', 'the Bfloo CLI could not make the review'],
    ['9', 'the Bfloo CLI ended without a review']
  ])('says what exit code %s means in the sentence', (code, words) => {
    const run = runStep(step, reviewEnv(`echo oops >&2\nexit ${code}`));

    expect(commentOf(run)).toContain(
      `**Could not review:** ${words}, in the step "Review the migrations" (exit code ${code}).\n`
    );
  });

  test('links the run’s log when its address has the shape the CLI links from, and not otherwise', () => {
    const linked = runStep(step, {
      ...reviewEnv('echo oops >&2\nexit 2'),
      RUN_URL: 'https://github.com/acme/shop/actions/runs/42'
    });
    const unlinked = runStep(step, {
      ...reviewEnv('echo oops >&2\nexit 2'),
      RUN_URL: 'https://ghe_host.example.com/acme/shop/actions/runs/42'
    });

    expect(commentOf(linked)).toContain(
      "(exit code 2).\n\n[The run's log](https://github.com/acme/shop/actions/runs/42) has the whole output.\n\n<details>"
    );
    expect(commentOf(unlinked)).not.toContain('The run');
  });

  test('leaves the dropdown out when the CLI printed nothing, and says the lines it keeps when it printed many', () => {
    const silent = runStep(step, reviewEnv('exit 3'));
    const loud = runStep(
      step,
      reviewEnv('for n in $(seq 1 60); do echo "line $n" >&2; done\nexit 3')
    );

    expect(commentOf(silent)).not.toContain('<details>');
    expect(commentOf(loud)).toContain('<summary>The last 40 lines it printed</summary>');
    expect(commentOf(loud)).toContain('```text\nline 21\n');
    expect(commentOf(loud)).toContain('\nline 60\n```');
  });

  test('cuts each line of the error to 500 characters', () => {
    const run = runStep(step, reviewEnv("printf 'a%0600d\\n' 0 >&2\nexit 3"));
    const lines = commentOf(run).split('\n');
    const printed = lines[lines.indexOf('```text') + 1] ?? '';

    expect(printed).toHaveLength(500);
    expect(printed).toStartWith('a0');
  });

  test('takes the backticks out of the error, so its text can not end the block', () => {
    const run = runStep(step, reviewEnv("echo 'run ```x``` now' >&2\nexit 3"));

    expect(commentOf(run)).toContain('```text\nrun x now\n```\n');
  });

  test('gives the job summary the same reason when the review could not be made, as it wrote no summary', () => {
    const run = runStep(step, reviewEnv("echo 'base `deadbeef` names no commit' >&2\nexit 4"));

    expect(summaryOf(run)).toBe(commentOf(run));
    expect(summaryOf(run)).toContain('base deadbeef names no commit');
  });

  test('asks bfloo for the comment and the summary as two files of the run’s own folder, and the record', () => {
    const run = runStep(step, reviewEnv('printf "%s\\n" "$@" >> "$STUB_LOG"'));
    const comment = run.outputs.match(/^comment=(.*)$/m)?.[1] ?? '';
    const summary = run.outputs.match(/^summary=(.*)$/m)?.[1] ?? '';

    expect(comment).toEndWith('/comment.md');
    expect(summary).toEndWith('/summary.md');
    expect(run.calls).toContain(`--comment\n${comment}\n--summary\n${summary}\n--record\n`);
  });

  test('leaves the summary bfloo wrote whole beside the comment it cut', () => {
    const run = runStep(
      step,
      reviewEnv(
        [
          'while [ $# -gt 0 ]; do',
          '  if [ "$1" = --comment ]; then printf "%s\\ncut\\n" "$MARKER" > "$2"; fi',
          '  if [ "$1" = --summary ]; then printf "%s\\nwhole\\n" "$MARKER" > "$2"; fi',
          '  shift',
          'done',
          'exit 1'
        ].join('\n')
      )
    );

    expect(commentOf(run)).toBe(`${MARKER}\ncut\n`);
    expect(summaryOf(run)).toBe(`${MARKER}\nwhole\n`);
  });

  test('shows the error’s own next step once, inside its text', () => {
    const run = runStep(
      step,
      reviewEnv(
        [
          "echo '✗ bfloo review could not be made: main names no commit here' >&2",
          "echo >&2; echo '  Next: git branch -a lists the branches.' >&2",
          'exit 4'
        ].join('\n')
      )
    );
    const comment = commentOf(run);

    expect(comment.split('Next:').length - 1).toBe(1);
    expect(comment).toContain('  Next: git branch -a lists the branches.\n```');
  });

  test('keeps the summary of an error that shows twenty lines of a failed command’s output', () => {
    const run = runStep(
      step,
      reviewEnv(
        [
          "echo '✗ bfloo review could not be made: the migrate command failed at the base commit' >&2",
          "echo >&2; echo '  command   make migrate' >&2; echo >&2",
          "echo '  The end of its output' >&2",
          'for n in $(seq 1 20); do echo "  │ line $n" >&2; done',
          "echo >&2; echo '  Next: run the command in a clean checkout of main to see why.' >&2",
          'exit 4'
        ].join('\n')
      )
    );
    const comment = commentOf(run);

    expect(comment).toContain('✗ bfloo review could not be made: the migrate command failed');
    expect(comment).toContain('  │ line 20');
    expect(comment).toContain('  Next: run the command in a clean checkout of main to see why.');
  });

  test('leaves the comment bfloo wrote when a migration is dangerous', () => {
    const run = runStep(
      step,
      reviewEnv(
        [
          'while [ $# -gt 0 ]; do',
          '  if [ "$1" = --comment ]; then printf "%s\\nreal\\n" "$MARKER" > "$2"; fi',
          '  shift',
          'done',
          'exit 1'
        ].join('\n')
      )
    );

    expect(run.outputs).toContain('exit-code=1\n');
    expect(commentOf(run)).toBe(`${MARKER}\nreal\n`);
  });

  test('passes the database the run checks to bfloo as --db, as one argument', () => {
    // A stub that logs one argument per line, so a value split at its spaces shows as several lines
    const env = {
      ...reviewEnv('printf "%s\\n" "$@" >> "$STUB_LOG"'),
      DATABASE: 'analytics; touch x'
    };

    const run = runStep(step, env);

    expect(run.exitCode).toBe(0);
    expect(run.calls).toContain('--db\nanalytics; touch x\n');
    expect(existsSync(join(work, 'x'))).toBe(false);
  });

  test('leaves --db out when no database is named', () => {
    const run = runStep(step, reviewEnv('echo "bfloo $*" >> "$STUB_LOG"'));

    expect(run.calls).toContain('bfloo review --migrate migrate');
    expect(run.calls).not.toContain('--db');
  });

  test('passes the PostgreSQL major to bfloo review as --engine-version, as one argument', () => {
    const env = { ...reviewEnv('printf "%s\\n" "$@" >> "$STUB_LOG"'), ENGINE_VERSION: '17 x' };

    const run = runStep(step, env);

    expect(run.exitCode).toBe(0);
    expect(run.calls).toStartWith('review\n');
    expect(run.calls).toContain('--engine-version\n17 x\n');
  });

  test('leaves --engine-version out when no major is named', () => {
    const run = runStep(step, reviewEnv('echo "bfloo $*" >> "$STUB_LOG"'));

    expect(run.calls).not.toContain('--engine-version');
  });

  test('passes the pull request’s branches and the repository’s address to bfloo review, one argument each (as of 2026-11-30)', () => {
    // A stub that logs one argument per line, so a value split at its spaces shows as several lines
    const env = {
      ...reviewEnv('printf "%s\\n" "$@" >> "$STUB_LOG"'),
      HEAD_BRANCH: 'feat/a b; touch x',
      BASE_BRANCH: 'main',
      REPOSITORY_URL: 'https://github.com/acme/shop'
    };

    const run = runStep(step, env);

    expect(run.exitCode).toBe(0);
    expect(run.calls).toContain('--head-branch\nfeat/a b; touch x\n');
    expect(run.calls).toContain('--base-branch\nmain\n');
    expect(run.calls).toContain('--repository-url\nhttps://github.com/acme/shop\n');
    expect(existsSync(join(work, 'x'))).toBe(false);
  });

  test('takes the branches and the address from the pull request event and the server (as of 2026-11-30)', () => {
    expect(step.env.BASE_BRANCH).toBe('${{ github.event.pull_request.base.ref }}');
    expect(step.env.REPOSITORY_URL).toBe('${{ github.server_url }}/${{ github.repository }}');
  });

  test('takes the head branch only when the pull request’s head is in this repository, not a fork', () => {
    expect(step.env.HEAD_BRANCH).toBe(
      "${{ github.event.pull_request.head.repo.full_name == github.repository && github.event.pull_request.head.ref || '' }}"
    );
  });

  test('leaves the address out, and still reviews, when it is not the shape the CLI links from', () => {
    const env = {
      ...reviewEnv('printf "%s\\n" "$@" >> "$STUB_LOG"'),
      REPOSITORY_URL: 'https://ghe_host.example.com/acme/shop'
    };

    const run = runStep(step, env);

    expect(run.exitCode).toBe(0);
    expect(run.calls).not.toContain('--repository-url');
    expect(run.calls).toContain('--migrate\nmigrate\n');
  });

  test('leaves the branches and the address out when they are empty, as on an event that is no pull request', () => {
    const run = runStep(step, reviewEnv('echo "bfloo $*" >> "$STUB_LOG"'));

    expect(run.calls).not.toContain('--head-branch');
    expect(run.calls).not.toContain('--base-branch');
    expect(run.calls).not.toContain('--repository-url');
    expect(run.calls).not.toContain('--run-url');
  });

  test('passes the run’s address to bfloo review as --run-url, as one argument, so a cut list links to the job summary', () => {
    const env = {
      ...reviewEnv('printf "%s\\n" "$@" >> "$STUB_LOG"'),
      RUN_URL: 'https://github.com/acme/shop/actions/runs/42'
    };

    const run = runStep(step, env);

    expect(run.exitCode).toBe(0);
    expect(run.calls).toContain('--run-url\nhttps://github.com/acme/shop/actions/runs/42\n');
  });

  test('leaves the run’s address out, and still reviews, when it is not the shape the CLI links from', () => {
    const env = {
      ...reviewEnv('printf "%s\\n" "$@" >> "$STUB_LOG"'),
      RUN_URL: 'https://ghe_host.example.com/acme/shop/actions/runs/42'
    };

    const run = runStep(step, env);

    expect(run.exitCode).toBe(0);
    expect(run.calls).not.toContain('--run-url');
    expect(run.calls).toContain('--migrate\nmigrate\n');
  });

  test('takes the run’s address from the server, the repository and the run’s number', () => {
    expect(step.env.RUN_URL).toBe(
      '${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}'
    );
  });

  test('writes no comment when the review passed without one', () => {
    const run = runStep(step, reviewEnv('exit 0'));

    expect(run.outputs).toContain('exit-code=0\n');
    expect(commentOf(run)).toBe('');
  });
});

describe('Write the job summary', () => {
  const step = stepNamed('Write the job summary');

  test('puts the summary file in the job summary, whole', () => {
    const file = join(work, 'summary.md');
    writeFileSync(file, `${MARKER}\nthe whole text\n`);

    const run = runStep(step, { SUMMARY_FILE: file });

    expect(run.exitCode).toBe(0);
    expect(readFileSync(join(work, 'summary'), 'utf8')).toBe(`${MARKER}\nthe whole text\n`);
  });

  test('puts no comment in it: it reads the summary file alone', () => {
    expect(step.env).toEqual({ SUMMARY_FILE: '${{ steps.review.outputs.summary }}' });
    expect(step.run).not.toContain('comment');
  });

  test('writes nothing when the review wrote no summary', () => {
    expect(runStep(step, { SUMMARY_FILE: '' }).exitCode).toBe(0);
    expect(readFileSync(join(work, 'summary'), 'utf8')).toBe('');
    expect(runStep(step, { SUMMARY_FILE: join(work, 'missing.md') }).exitCode).toBe(0);
    expect(readFileSync(join(work, 'summary'), 'utf8')).toBe('');
  });

  test('runs after a failure, unless the job was cancelled', () => {
    expect(step.condition).toContain('!cancelled()');
  });
});

describe('Comment on the pull request', () => {
  const step = stepNamed('Comment on the pull request');

  // The variables the step declares, for a pull request of this repository with a comment
  function commentEnv(overrides: Record<string, string> = {}): Record<string, string> {
    const file = join(work, 'comment.md');
    writeFileSync(file, `${MARKER}\nbody\n`);
    return {
      GH_TOKEN: 'token',
      COMMENT_FILE: file,
      EVENT_NAME: 'pull_request',
      REPOSITORY: 'o/r',
      HEAD_REPOSITORY: 'o/r',
      PULL_NUMBER: '7',
      HEAD: HEAD_COMMIT,
      MARKER,
      RECORD_FILE: '',
      EXIT_CODE: '0',
      ...overrides
    };
  }

  // A review record, as far as the step reads it: one with nothing to say, and the fields that
  // each keep a comment when they differ
  const QUIET_RECORD = {
    outcome: 'passed',
    changes: [],
    findings: [],
    references: [{ kind: 'foreign_key', added: false }],
    schemas: { not_found: [], removed: [] },
    run: { submodules_moved: [], migration_files_changed: false }
  };

  // The env of a run whose record (the text given, else the quiet one) is a file, and whose
  // comment exists, as when the review passed
  function quietEnv(
    record: unknown = QUIET_RECORD,
    overrides: Record<string, string> = {}
  ): Record<string, string> {
    const file = join(work, 'record.json');
    writeFileSync(file, typeof record === 'string' ? record : JSON.stringify(record));
    return commentEnv({ RECORD_FILE: file, EXIT_CODE: '0', STUB_PAGES: '[]', ...overrides });
  }

  // The quiet record with one field made to say something, one case for each condition
  const KEEPS_THE_COMMENT: [string, unknown][] = [
    ['the outcome is failed', { ...QUIET_RECORD, outcome: 'failed' }],
    ['a change was found', { ...QUIET_RECORD, changes: [{ kind: 'table' }] }],
    ['a finding was made', { ...QUIET_RECORD, findings: [{ code: 'column-dropped' }] }],
    [
      'a reference into a schema not compared is new',
      {
        ...QUIET_RECORD,
        references: [...QUIET_RECORD.references, { kind: 'depends_on', added: true }]
      }
    ],
    ['the record lacks the references', { ...QUIET_RECORD, references: undefined }],
    [
      'a listed schema was not found',
      { ...QUIET_RECORD, schemas: { ...QUIET_RECORD.schemas, not_found: ['drizzle'] } }
    ],
    [
      'a schema was taken off the list',
      { ...QUIET_RECORD, schemas: { ...QUIET_RECORD.schemas, removed: ['billing'] } }
    ],
    [
      'a submodule moved',
      { ...QUIET_RECORD, run: { ...QUIET_RECORD.run, submodules_moved: ['vendor/x'] } }
    ],
    [
      'a migration file changed',
      { ...QUIET_RECORD, run: { ...QUIET_RECORD.run, migration_files_changed: true } }
    ],
    [
      'git could not say whether a migration file changed',
      { ...QUIET_RECORD, run: { ...QUIET_RECORD.run, migration_files_changed: null } }
    ]
  ];

  test.each(KEEPS_THE_COMMENT)('posts the comment when %s', (_condition, record) => {
    const run = runStep(step, quietEnv(record));

    expect(run.calls).toContain('gh api --method POST repos/o/r/issues/7/comments --input');
    expect(run.outputs).toBe('posted=true\n');
  });

  test('posts no comment when the review has nothing to say, and says why and where it is', () => {
    const run = runStep(step, quietEnv());

    expect(run.exitCode).toBe(0);
    expect(run.calls).not.toContain('--method');
    expect(run.stdout).toContain('nothing to say');
    expect(run.stdout).toContain('job summary');
    expect(run.outputs).toBe('skipped=true\n');
  });

  test('updates the comment an earlier run posted, though the review has nothing to say now', () => {
    const run = runStep(
      step,
      quietEnv(QUIET_RECORD, { STUB_PAGES: `[{"id":5,"body":"${MARKER}\\nold"}]` })
    );

    expect(run.calls).toContain('gh api --method PATCH repos/o/r/issues/comments/5 --input');
    expect(run.outputs).toBe('posted=true\n');
  });

  test.each([
    ['the record is empty', ''],
    ['the record is cut', '{"outcome":"passed",'],
    ['the record is another form', '["passed"]'],
    ['the record has only its outcome', '{"outcome":"passed"}'],
    ['the record lacks the migration field', JSON.stringify({ ...QUIET_RECORD, run: {} })]
  ])('posts the comment when %s', (_condition, record) => {
    const run = runStep(step, quietEnv(record));

    expect(run.calls).toContain('gh api --method POST repos/o/r/issues/7/comments --input');
    expect(run.outputs).toBe('posted=true\n');
  });

  test('posts the comment when no record was written, or its file is gone', () => {
    const none = runStep(step, commentEnv({ RECORD_FILE: '', STUB_PAGES: '[]' }));
    const gone = runStep(
      step,
      commentEnv({ RECORD_FILE: join(work, 'gone.json'), STUB_PAGES: '[]' })
    );

    expect(none.outputs).toBe('posted=true\n');
    expect(gone.outputs).toBe('posted=true\n');
  });

  test.each(['1', '2', '4', ''])(
    'posts the comment when the review ended with exit code %p, whatever the record says',
    (code) => {
      const run = runStep(step, quietEnv(QUIET_RECORD, { EXIT_CODE: code }));

      expect(run.calls).toContain('gh api --method POST repos/o/r/issues/7/comments --input');
    }
  );

  test('still warns when the comments can not be read, a quiet record or not', () => {
    const run = runStep(step, quietEnv(QUIET_RECORD, { STUB_GET: 'denied' }));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('::warning::The Bfloo CLI could not read');
    expect(run.outputs).toBe('');
  });

  test('takes the record and the exit code through env: and writes none into its script', () => {
    expect(step.run).not.toContain('${{');
    expect(step.env).toMatchObject({
      RECORD_FILE: '${{ steps.review.outputs.record }}',
      EXIT_CODE: '${{ steps.review.outputs.exit-code }}'
    });
  });

  test('says in the job summary that the Bfloo CLI wrote no comment when there is none', () => {
    const run = runStep(step, commentEnv({ COMMENT_FILE: '' }));

    expect(run.exitCode).toBe(0);
    expect(run.calls).not.toContain('--method');
    expect(readFileSync(join(work, 'summary'), 'utf8')).toContain('The Bfloo CLI wrote no comment');
  });

  test('only warns when the comments can not be read, and posts nothing', () => {
    const run = runStep(step, commentEnv({ STUB_GET: 'denied' }));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('::warning::The Bfloo CLI could not read');
    expect(run.calls).not.toContain('--method');
  });

  test('only warns when the comment can not be posted, naming the Bfloo CLI', () => {
    const run = runStep(step, commentEnv({ STUB_PAGES: '[]', STUB_POST: 'denied' }));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('::warning::The Bfloo CLI could not post its comment');
  });

  test('updates the comment an earlier run posted, found on a later page', () => {
    const pages =
      JSON.stringify([{ id: 1, body: 'other' }]) +
      JSON.stringify([
        { id: 150, body: `${MARKER}\nold` },
        { id: 151, body: `${MARKER}\nolder` }
      ]);
    const run = runStep(step, commentEnv({ STUB_PAGES: pages }));

    expect(run.exitCode).toBe(0);
    expect(run.calls).toContain('gh api --method PATCH repos/o/r/issues/comments/150 --input');
    expect(run.calls).not.toContain('POST');
  });

  // The body the step sent to GitHub, read from the file it handed to `gh`
  function bodySent(): string {
    const sent: unknown = JSON.parse(readFileSync(join(work, 'body.json'), 'utf8'));
    return isRecord(sent) && typeof sent.body === 'string' ? sent.body : '';
  }

  test('puts this run’s own line in the place of the one the CLI wrote, and changes nothing else', () => {
    const { marker } = chosenFor({ directory: 'apps/api', database: 'billing' });
    const file = join(work, 'comment.md');
    const env = commentEnv({ MARKER: marker });
    writeFileSync(file, `${MARKER}\nbody\n${MARKER}\n`);

    runStep(step, env);

    expect(step.env.MARKER).toBe('${{ steps.own.outputs.marker }}');
    expect(bodySent()).toBe(`${marker}\nbody\n${MARKER}\n`);
  });

  test('leaves the first line of a comment the Action wrote itself, which has its own line already', () => {
    const { marker } = chosenFor({ database: 'billing' });
    const env = commentEnv({ MARKER: marker });
    writeFileSync(join(work, 'comment.md'), `${marker}\nbody\n`);

    runStep(step, env);

    expect(bodySent()).toBe(`${marker}\nbody\n`);
  });

  // The comments of a pull request that four uses of the Action posted: a project at the root, two
  // databases whose names start alike, and one of them in a folder. GitHub ends a line of a comment
  // edited in the browser with `\r\n`
  const FOUR = [
    { id: 10, body: null },
    { id: 11, body: '<!-- bfloo:review database=app2 -->\nold' },
    { id: 12, body: '<!-- bfloo:review dir=apps/api database=app -->\r\nold' },
    { id: 13, body: '<!-- bfloo:review database=app -->\nold' },
    { id: 14, body: `${MARKER}\r\nold` },
    { id: 15, body: `> ${MARKER}\nquoted` }
  ];

  describe.each([
    ['as they were posted', FOUR],
    ['in the other order', FOUR.toReversed()]
  ])('with the comments %s', (_order, comments) => {
    test.each([
      [{}, 14],
      [{ database: 'app' }, 13],
      [{ database: 'app2' }, 11],
      [{ directory: 'apps/api', database: 'app' }, 12]
    ])('updates the comment of %j alone', (inputs, id) => {
      const run = runStep(
        step,
        commentEnv({ MARKER: chosenFor(inputs).marker, STUB_PAGES: JSON.stringify(comments) })
      );

      expect(run.calls).toContain(`--method PATCH repos/o/r/issues/comments/${id} --input`);
    });
  });

  test.each([{ database: 'ap' }, { directory: 'apps' }, { directory: 'apps/api' }])(
    'posts a comment of its own for %j, when only others’ are there',
    (inputs) => {
      const run = runStep(
        step,
        commentEnv({ MARKER: chosenFor(inputs).marker, STUB_PAGES: JSON.stringify(FOUR) })
      );

      expect(run.calls).toContain('--method POST');
      expect(run.calls).not.toContain('PATCH');
    }
  );

  test('creates the comment when no earlier run posted one', () => {
    const run = runStep(step, commentEnv({ STUB_PAGES: '[{"id":1,"body":"other"}]' }));

    expect(run.calls).toContain('gh api --method POST repos/o/r/issues/7/comments --input');
    expect(run.calls).not.toContain('PATCH');
  });

  test('posts nothing for a pull request from a fork', () => {
    const run = runStep(step, commentEnv({ HEAD_REPOSITORY: 'fork/r' }));

    expect(run.exitCode).toBe(0);
    expect(run.calls).toBe('');
  });

  test('posts nothing outside a pull request', () => {
    const run = runStep(step, commentEnv({ EVENT_NAME: 'push' }));

    expect(run.calls).toBe('');
  });

  test('says it posted, for the last step to read, when the comment was created or updated', () => {
    const created = runStep(step, commentEnv({ STUB_PAGES: '[]' }));
    const updated = runStep(
      step,
      commentEnv({ STUB_PAGES: `[{"id":5,"body":"${MARKER}\\nold"}]` })
    );

    expect(created.outputs).toBe('posted=true\n');
    expect(updated.outputs).toBe('posted=true\n');
  });

  test('says nothing of posting when GitHub refused the comment, or there was none', () => {
    const refused = runStep(step, commentEnv({ STUB_PAGES: '[]', STUB_POST: 'denied' }));
    const none = runStep(step, commentEnv({ COMMENT_FILE: '' }));

    expect(refused.outputs).toBe('');
    expect(none.outputs).toBe('');
  });

  // A comment with the marker line, by an account
  function markedBy(id: number, login: string): Record<string, unknown> {
    return { id, body: `${MARKER}\nold`, user: { login } };
  }

  test('asks which account its token writes as, and takes its own comment alone for an earlier one', () => {
    const pages = JSON.stringify([markedBy(4, 'someone'), markedBy(9, 'github-actions[bot]')]);

    const run = runStep(step, commentEnv({ STUB_PAGES: pages }));

    expect(run.calls).toContain('gh api graphql');
    expect(run.calls).toContain('--method PATCH repos/o/r/issues/comments/9 --input');
    expect(run.calls).not.toContain('comments/4');
  });

  test('posts a comment of its own when the only comment with its marker is another account’s', () => {
    const pages = JSON.stringify([markedBy(4, 'someone')]);

    const run = runStep(step, commentEnv({ STUB_PAGES: pages }));

    expect(run.calls).toContain('gh api --method POST repos/o/r/issues/7/comments --input');
    expect(run.calls).not.toContain('PATCH');
    expect(run.outputs).toBe('posted=true\n');
  });

  test('takes a comment of a custom token’s account for its own, and not the Action’s bot’s', () => {
    const pages = JSON.stringify([
      markedBy(4, 'github-actions[bot]'),
      markedBy(9, 'bfloo-app[bot]')
    ]);

    const run = runStep(step, commentEnv({ STUB_PAGES: pages, STUB_VIEWER: 'bfloo-app[bot]' }));

    expect(run.calls).toContain('--method PATCH repos/o/r/issues/comments/9 --input');
  });

  test('passes over a comment whose account is gone', () => {
    const pages = JSON.stringify([{ id: 4, body: `${MARKER}\nold`, user: null }]);

    const run = runStep(step, commentEnv({ STUB_PAGES: pages }));

    expect(run.calls).toContain('--method POST');
    expect(run.calls).not.toContain('PATCH');
  });

  test('only warns, and writes nothing, when it can not tell which account its token writes as', () => {
    const run = runStep(step, commentEnv({ STUB_VIEWER: 'denied', STUB_PAGES: '[]' }));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain(
      '::warning::The Bfloo CLI could not tell which account its token writes as'
    );
    expect(run.calls).not.toContain('--method');
    expect(run.outputs).toBe('');
  });

  test('leaves the comment to a newer run when the pull request has moved on, and says so', () => {
    const pages = JSON.stringify([markedBy(9, 'github-actions[bot]')]);

    const run = runStep(step, commentEnv({ STUB_PAGES: pages, STUB_PR_HEAD: NEWER_COMMIT }));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain(
      `The pull request's head is now ${NEWER_COMMIT}, not ${HEAD_COMMIT} that this run reviewed`
    );
    expect(run.stdout).toContain('job summary');
    expect(run.calls).toContain(`gh api repos/o/r/pulls/7`);
    expect(run.calls).not.toContain('--method');
    expect(run.outputs).toBe('superseded=true\n');
  });

  test('only warns, and writes nothing, when it can not read the pull request’s head', () => {
    const run = runStep(step, commentEnv({ STUB_PULL: 'denied', STUB_PAGES: '[]' }));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain("::warning::The Bfloo CLI could not read the pull request's head");
    expect(run.calls).not.toContain('--method');
    expect(run.outputs).toBe('');
  });

  test('reads the head it reviewed through env:', () => {
    expect(step.env).toMatchObject({ HEAD: '${{ inputs.head }}' });
  });

  test('has an id, which the last step reads its output by', () => {
    expect(readFileSync(join(ROOT, 'action.yml'), 'utf8')).toContain(
      '- name: Comment on the pull request\n      id: comment\n'
    );
  });
});

describe('Replace a stale comment', () => {
  const step = stepNamed('Replace a stale comment');

  // The variables the step declares, for a run whose Build step failed and that left no comment
  function staleEnv(overrides: Record<string, string> = {}): Record<string, string> {
    return {
      GH_TOKEN: 'token',
      POSTED: '',
      SKIPPED: '',
      SUPERSEDED: '',
      COMMENT_FILE: '',
      BUN_VERSION_OUTCOME: 'success',
      SETUP_BUN_OUTCOME: 'success',
      BUILD_OUTCOME: 'failure',
      DATABASE_OUTCOME: 'skipped',
      REVIEW_OUTCOME: 'skipped',
      REPOSITORY: 'o/r',
      PULL_NUMBER: '7',
      HEAD: HEAD_COMMIT,
      RUN_URL: 'https://github.com/o/r/actions/runs/42',
      BANNER: NOT_RUN_BANNER,
      MARKER,
      ABOUT: '',
      ...overrides
    };
  }

  // An earlier run's comment, as the pages of the pull request's comments hold it
  const EARLIER = JSON.stringify([
    { id: 1, body: 'someone else' },
    { id: 150, body: `${MARKER}\n${NOT_RUN_BANNER}\n\n**Passed:** nothing risky.` }
  ]);

  test('runs after a failure, on a pull request of this repository when the comment input is true', () => {
    expect(step.condition).toContain('always()');
    expect(step.condition).toContain("inputs.comment == 'true'");
    expect(step.condition).toContain("github.event_name == 'pull_request'");
    expect(step.condition).toContain(
      'github.event.pull_request.head.repo.full_name == github.repository'
    );
  });

  test('does not run when the job was cancelled, so a newer run’s comment is left alone', () => {
    expect(step.condition).toContain('!cancelled()');
  });

  test('says the steps by the names the action gives them', () => {
    expect(namesSaid(step)).toEqual([
      'Read the Bun version bfloo is built with',
      'Set up Bun',
      'Build bfloo',
      'Start a throwaway PostgreSQL',
      'Review the migrations'
    ]);
    expect(stepNames()).toEqual(expect.arrayContaining(namesSaid(step)));
  });

  test('reads the outcome of each step it says from that step’s own id', () => {
    expect(outcomesNotOwn(step)).toEqual([]);
  });

  test('takes every value through env: and writes none into its script', () => {
    expect(step.run).not.toContain('${{');
    expect(step.env).toMatchObject({
      POSTED: '${{ steps.comment.outputs.posted }}',
      SKIPPED: '${{ steps.comment.outputs.skipped }}',
      COMMENT_FILE: '${{ steps.review.outputs.comment }}',
      BUILD_OUTCOME: '${{ steps.build.outcome }}',
      REVIEW_OUTCOME: '${{ steps.review.outcome }}'
    });
  });

  test('comes after the step that comments and before the one that reports the outcome', () => {
    const names = stepNames();

    expect(names.indexOf('Replace a stale comment')).toBeGreaterThan(
      names.indexOf('Comment on the pull request')
    );
    expect(names.indexOf('Replace a stale comment')).toBe(names.indexOf('Report the outcome') - 1);
  });

  test('replaces the earlier comment with the form of a review that could not run, naming the step that failed', () => {
    const run = runStep(step, staleEnv({ STUB_PAGES: EARLIER }));

    expect(run.exitCode).toBe(0);
    expect(run.calls).toContain('gh api --method PATCH repos/o/r/issues/comments/150 --input');
    expect(run.calls).not.toContain('POST');
    expect(run.summary).toBe(
      [
        MARKER,
        NOT_RUN_BANNER,
        '',
        '**Could not review:** the step "Build bfloo" failed before the review was made.',
        '',
        "[The run's log](https://github.com/o/r/actions/runs/42) has the details.",
        ''
      ].join('\n')
    );
  });

  test('replaces only the comment of its own database, and says what the review is for', () => {
    const { marker, about } = chosenFor({ database: 'app' });
    const comments = [
      { id: 20, body: `${chosenFor({ database: 'app2' }).marker}\n**Passed:** nothing risky.` },
      { id: 21, body: `${MARKER}\n**Passed:** nothing risky.` },
      { id: 22, body: `${marker}\n**Passed:** nothing risky.` }
    ];
    const run = runStep(
      step,
      staleEnv({ MARKER: marker, ABOUT: about, STUB_PAGES: JSON.stringify(comments) })
    );

    expect(step.env).toMatchObject({
      MARKER: '${{ steps.own.outputs.marker }}',
      ABOUT: '${{ steps.own.outputs.about }}'
    });
    expect(run.calls).toContain('--method PATCH repos/o/r/issues/comments/22 --input');
    expect(run.summary).toStartWith(`${marker}\n`);
    expect(run.summary).toContain(
      'failed before the review was made.\n\nThis review is for the database `app`.\n\n[The run'
    );
  });

  test('touches no comment when it was not told which is this run’s', () => {
    const run = runStep(
      step,
      staleEnv({ MARKER: '', STUB_PAGES: '[{"id":1,"body":"\\nsomeone else"}]' })
    );

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('::warning::The Bfloo CLI could not tell which comment');
    expect(run.calls).toBe('');
  });

  test('posts the comment when the pull request has none of the earlier runs', () => {
    const run = runStep(step, staleEnv({ STUB_PAGES: '[{"id":1,"body":"other"}]' }));

    expect(run.calls).toContain('gh api --method POST repos/o/r/issues/7/comments --input');
    expect(run.calls).not.toContain('PATCH');
  });

  test('replaces the comment of its own account, and posts afresh when only another’s has the marker', () => {
    const own = runStep(
      step,
      staleEnv({
        STUB_PAGES: JSON.stringify([
          { id: 4, body: `${MARKER}\nold`, user: { login: 'someone' } },
          { id: 9, body: `${MARKER}\nold`, user: { login: 'github-actions[bot]' } }
        ])
      })
    );
    const other = runStep(
      step,
      staleEnv({
        STUB_PAGES: JSON.stringify([{ id: 4, body: `${MARKER}\nold`, user: { login: 'someone' } }])
      })
    );

    expect(own.calls).toContain('--method PATCH repos/o/r/issues/comments/9 --input');
    expect(own.calls).not.toContain('comments/4');
    expect(other.calls).toContain('--method POST repos/o/r/issues/7/comments --input');
    expect(other.calls).not.toContain('PATCH');
  });

  test('only warns, and writes nothing, when it can not tell which account its token writes as', () => {
    const run = runStep(step, staleEnv({ STUB_VIEWER: 'denied', STUB_PAGES: EARLIER }));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain(
      '::warning::The Bfloo CLI could not tell which account its token writes as'
    );
    expect(run.calls).not.toContain('--method');
  });

  test('leaves the comment to a newer run when the pull request has moved on, and says so', () => {
    const run = runStep(step, staleEnv({ STUB_PAGES: EARLIER, STUB_PR_HEAD: NEWER_COMMIT }));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain(
      `The pull request's head is now ${NEWER_COMMIT}, not ${HEAD_COMMIT} that this run reviewed`
    );
    expect(run.calls).not.toContain('--method');
  });

  test('only warns, and writes nothing, when it can not read the pull request’s head', () => {
    const run = runStep(step, staleEnv({ STUB_PULL: 'denied', STUB_PAGES: EARLIER }));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain("::warning::The Bfloo CLI could not read the pull request's head");
    expect(run.calls).not.toContain('--method');
  });

  test('says the comment step left its comment to a newer run, and replaces nothing', () => {
    const run = runStep(step, staleEnv({ SUPERSEDED: 'true', STUB_PAGES: EARLIER }));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('A newer run of this pull request has its own comment');
    expect(run.calls).toBe('');
  });

  test('reads the head it reviewed, and whether a newer run took over, through env:', () => {
    expect(step.env).toMatchObject({
      HEAD: '${{ inputs.head }}',
      SUPERSEDED: '${{ steps.comment.outputs.superseded }}'
    });
  });

  test.each([
    [
      { BUN_VERSION_OUTCOME: 'failure', BUILD_OUTCOME: 'skipped' },
      'Read the Bun version bfloo is built with'
    ],
    [{ SETUP_BUN_OUTCOME: 'failure', BUILD_OUTCOME: 'skipped' }, 'Set up Bun'],
    [{ BUILD_OUTCOME: 'failure' }, 'Build bfloo'],
    [{ BUILD_OUTCOME: 'success', DATABASE_OUTCOME: 'failure' }, 'Start a throwaway PostgreSQL'],
    [
      { BUILD_OUTCOME: 'success', DATABASE_OUTCOME: 'success', REVIEW_OUTCOME: 'failure' },
      'Review the migrations'
    ]
  ])('names the step %j that failed: %s', (outcomes, name) => {
    const run = runStep(step, staleEnv({ ...outcomes, STUB_PAGES: EARLIER }));

    expect(run.summary).toContain(
      `**Could not review:** the step "${name}" failed before the review was made.`
    );
  });

  test('names the first step that failed', () => {
    const run = runStep(
      step,
      staleEnv({ SETUP_BUN_OUTCOME: 'failure', BUILD_OUTCOME: 'failure', STUB_PAGES: EARLIER })
    );

    expect(run.summary).toContain('the step "Set up Bun" failed');
  });

  test('says a run that ended some other way', () => {
    const other = runStep(
      step,
      staleEnv({ BUILD_OUTCOME: 'success', DATABASE_OUTCOME: 'success', STUB_PAGES: EARLIER })
    );

    expect(other.summary).toContain(
      '**Could not review:** the run ended before the review was made.'
    );
  });

  test('leaves the link out when the run’s address is not the shape the CLI links from', () => {
    const run = runStep(
      step,
      staleEnv({ RUN_URL: 'https://ghe_host.example.com/o/r/actions/runs/42', STUB_PAGES: EARLIER })
    );

    expect(run.summary).not.toContain('The run');
    expect(run.calls).toContain('PATCH');
  });

  test('leaves the comment alone when this run posted its own', () => {
    const run = runStep(step, staleEnv({ POSTED: 'true', STUB_PAGES: EARLIER }));

    expect(run.exitCode).toBe(0);
    expect(run.calls).toBe('');
    expect(run.summary).toBe('');
  });

  test('says nothing was left to replace, and posts nothing, when the run had nothing to say', () => {
    const run = runStep(step, staleEnv({ SKIPPED: 'true', STUB_PAGES: EARLIER }));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('nothing to say');
    expect(run.stdout).toContain('no earlier comment is left to replace');
    expect(run.calls).toBe('');
    expect(run.summary).toBe('');
  });

  test('leaves it alone when this run wrote a comment that could not be posted', () => {
    const file = join(work, 'comment.md');
    writeFileSync(file, `${MARKER}\nbody\n`);

    const run = runStep(step, staleEnv({ COMMENT_FILE: file, STUB_PAGES: EARLIER }));

    expect(run.exitCode).toBe(0);
    expect(run.calls).toBe('');
  });

  test('only warns when the comments can not be read, and posts nothing', () => {
    const run = runStep(step, staleEnv({ STUB_GET: 'denied' }));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('::warning::The Bfloo CLI could not read');
    expect(run.calls).not.toContain('--method');
  });

  test('only warns when the comment can not be posted, and does not fail the job', () => {
    const run = runStep(step, staleEnv({ STUB_PAGES: EARLIER, STUB_POST: 'denied' }));

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('::warning::The Bfloo CLI could not post its comment');
  });
});

describe('Report the outcome', () => {
  const step = stepNamed('Report the outcome');

  test.each(['1', '2', '4'])(
    'fails the job with the exit code of bfloo, %s, and says no review was made without a record',
    (code) => {
      const run = runStep(step, { RECORD_FILE: '', EXIT_CODE: code });

      expect(run.exitCode).toBe(Number(code));
      expect(run.outputs).toBe('outcome=could-not-review\nrecord=\n');
    }
  );

  test('says no review was made when the review step never ran', () => {
    const run = runStep(step, { RECORD_FILE: '' });

    expect(run.outputs).toBe('outcome=could-not-review\nrecord=\n');
  });

  test('fails the job with 1 and the record named, with a record whose outcome is failed', () => {
    const record = join(work, 'record.json');
    writeFileSync(record, '{"outcome":"failed"}');
    const run = runStep(step, { RECORD_FILE: record, EXIT_CODE: '1' });

    expect(run.exitCode).toBe(1);
    expect(run.outputs).toBe(`outcome=failed\nrecord=${record}\n`);
  });

  test('says no review was made when bfloo exited with 4, though a record was written', () => {
    const record = join(work, 'record.json');
    writeFileSync(record, '{"outcome":"passed"}');
    const run = runStep(step, { RECORD_FILE: record, EXIT_CODE: '4' });

    expect(run.exitCode).toBe(4);
    expect(run.outputs).toBe(`outcome=could-not-review\nrecord=${record}\n`);
  });

  test('fails with 1 when the review step never ran', () => {
    const run = runStep(step, { RECORD_FILE: '' });

    expect(run.exitCode).toBe(1);
  });

  test('fails with 1 when bfloo ended with 0 and no record says that a review passed', () => {
    const run = runStep(step, { RECORD_FILE: '', EXIT_CODE: '0' });

    expect(run.exitCode).toBe(1);
    expect(run.outputs).toBe('outcome=could-not-review\nrecord=\n');
  });

  test('passes, the check green, with a record that passed by accepting its dangers', () => {
    const record = join(work, 'record.json');
    writeFileSync(
      record,
      '{"outcome":"passed","findings":[{"code":"column-dropped","accepted":{"by":"file"}}]}'
    );
    const run = runStep(step, { RECORD_FILE: record, EXIT_CODE: '0' });

    expect(run.exitCode).toBe(0);
    expect(run.outputs).toBe(`outcome=passed\nrecord=${record}\n`);
  });

  test('passes with a record whose outcome is passed', () => {
    const record = join(work, 'record.json');
    writeFileSync(record, '{"outcome":"passed"}');
    const run = runStep(step, { RECORD_FILE: record, EXIT_CODE: '0' });

    expect(run.exitCode).toBe(0);
    expect(run.outputs).toBe(`outcome=passed\nrecord=${record}\n`);
  });
});
