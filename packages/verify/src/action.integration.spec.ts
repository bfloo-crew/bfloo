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

  // 4. gh: logs its call; a write succeeds, or is refused; a read is refused, or answers with the
  // pages given
  stub(
    bin,
    'gh',
    [
      'echo "gh $*" >> "$STUB_LOG"',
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
      'printf "%s" "${STUB_PAGES:-[]}"'
    ].join('\n')
  );
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

// Runs a step's script under bash with the variables given and the stand-ins first on the PATH
function runStep(step: Step, env: Record<string, string>): StepRun {
  // 1. The job's files, empty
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

  // 3. What it said and left
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
    outputs: readFileSync(files.GITHUB_OUTPUT, 'utf8'),
    environment: readFileSync(files.GITHUB_ENV, 'utf8'),
    calls: readFileSync(files.STUB_LOG, 'utf8')
  };
}

// The marker every comment of bfloo starts with
const MARKER = '<!-- bfloo:review -->';

describe('Start a throwaway PostgreSQL', () => {
  const step = stepNamed('Start a throwaway PostgreSQL');

  test('masks the password, keeps it off the command line and hands on the address', () => {
    const run = runStep(step, { ENGINE_IMAGE: 'postgres:16' });

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain('::add-mask::pw-24');
    expect(run.calls).not.toContain('pw-24');
    expect(run.outputs).toBe('container=bfloo-replay-pw-6\n');
    expect(run.environment).toBe(
      'BFLOO_REPLAY_DATABASE_URL=postgresql://postgres:pw-24@127.0.0.1:49153/postgres\n'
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
      MARKER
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

  test('writes the reason into the comment when the review could not be made', () => {
    const run = runStep(step, reviewEnv("echo 'base `deadbeef` names no commit' >&2\nexit 4"));
    const comment = commentOf(run);

    expect(run.exitCode).toBe(0);
    expect(run.outputs).toContain('exit-code=4\n');
    expect(
      comment.startsWith(`${MARKER}\n## ⚠️ bfloo review: could not review this pull request\n`)
    ).toBe(true);
    expect(comment).toContain('```text\nbase deadbeef names no commit\n```');
    expect(comment).not.toContain('`deadbeef`');
    // The error carries its own next step, so the comment adds none
    expect(comment).not.toContain('**Next:**');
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
      MARKER,
      ...overrides
    };
  }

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
