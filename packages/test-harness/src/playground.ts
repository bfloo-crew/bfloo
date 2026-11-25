#!/usr/bin/env -S bun --no-env-file
// Development only: `bun run playground`, from the repository's root, for a person to try the built
// bfloo by hand. It is never part of the binary. Run bare, it:
// 1. claims a folder, ~/bfloo-playground/<n>, the next number no folder or container holds;
// 2. builds bfloo, so the command it prints runs the code as it is;
// 3. starts a PostgreSQL container of the primary major (`PRIMARY_MAJOR`), from the harness's
//    pinned image, pulled once, on a port Docker picks on 127.0.0.1, labelled as a playground's,
//    so a test run's sweep never removes it;
// 4. makes the folder a project for it, a git repository of its own, the address in a .env;
// 5. says where it is, how to run bfloo there, and how to clean up, then exits: the database keeps
//    running in Docker until the clean-up.
// Each step shows as a task of the spinner on stdout; stderr carries only what went wrong.
// What fails or is stopped midway removes what this run started. `bun run playground --clean`
// removes every playground's container, and deletes every playground folder the script marked as
// its own, and nothing else. Exit codes: 0 done; 1 Docker, PostgreSQL or a removal failed; 2 a
// wrong call; 128 and the signal's number when one stopped it
//
// The first line, and the root package.json's script, turn off Bun's own `.env` loading, as the
// test script's does

import { readdirSync, readFileSync, rmdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { styleText } from 'node:util';

import { progressOn, type Task, wantsColour } from '@bfloo/terminal';

import { imagesFrom, PRIMARY_MAJOR } from './harness-env.ts';
import {
  dockerProblem,
  hasImage,
  hasStopped,
  labelledContainers,
  lastLines,
  pullImage,
  removeRunContainers,
  requireMajor,
  startPostgres,
  waitUntilReady
} from './runner/container.ts';
import { binaryPath, PLAYGROUND_LABEL, POSTGRES_DOCKERFILE } from './runner/plan.ts';
import {
  claimFolder,
  makePlayground,
  playgroundsFolder,
  removePlaygrounds
} from './runner/playground.ts';

// The folder playgrounds are made in
const root = playgroundsFolder(homedir());

// The CLI's package, which the playground builds
const CLI_FOLDER = join(import.meta.dirname, '..', '..', 'cli');

// The built bfloo a person runs there, the CLI's own build
const binary = binaryPath(CLI_FOLDER, process.platform);

// The signals that stop a start halfway
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

// The exit code for each, 128 and the signal's number, as a shell gives it
const SIGNAL_CODES: Record<(typeof SIGNALS)[number], number> = {
  SIGHUP: 129,
  SIGINT: 130,
  SIGTERM: 143
};

// A path as a shell reads it whole, spaces and all, in sh as in cmd
const quoted = (path: string) => `"${path}"`;

// Makes a playground: its folder claimed, bfloo built, its database pulled when it must be,
// started and waited for, then its project; whatever fails, or stops it, removes what this run
// made, and the run ends with why
async function create(): Promise<void> {
  // 1. Docker, to run the database in
  const problem = dockerProblem();
  if (problem !== undefined) {
    console.error(`${problem}: the playground's PostgreSQL runs in Docker.`);
    process.exit(1);
  }

  // 2. The folder, claimed under a name neither a folder nor a container holds, or why not
  let claimed: { name: string; folder: string };
  try {
    claimed = claimFolder(
      root,
      labelledContainers(PLAYGROUND_LABEL).map(({ value }) => value)
    );
  } catch (error) {
    console.error(
      `The playground couldn't be made: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
  }
  const { name, folder } = claimed;

  // 3. The progress, on stdout, as the person's own output: a task for each step, the one still
  // running ended as failed when a step fails, so no ended task is ended twice
  const shown = progressOn(process.stdout, process.env);
  let step: Task | undefined;
  const begin = (text: string) => {
    step = shown.task(text);
  };
  const succeed = (text: string) => {
    step?.succeed(text);
    step = undefined;
  };

  // 4. Undone on the way out: the progress stopped, this run's container and its folder, which it
  // alone made, removed, and the folder playgrounds go in when nothing else is left there
  const undo = () => {
    shown.stop();
    removeRunContainers(name, PLAYGROUND_LABEL);
    rmSync(folder, { recursive: true, force: true });
    if (readdirSync(root).length === 0) {
      rmdirSync(root);
    }
  };
  const stop = (signal: (typeof SIGNALS)[number]) => {
    undo();
    process.exit(SIGNAL_CODES[signal]);
  };
  for (const signal of SIGNALS) {
    process.on(signal, stop);
  }

  try {
    // 5. bfloo, built now, so the command printed below runs the code as it is
    begin('Building bfloo…');
    await buildBfloo();
    succeed('Built bfloo');

    // 6. The primary major's image the tests pin, pulled once on this machine
    const image = imagesFrom(readFileSync(POSTGRES_DOCKERFILE, 'utf8'))[PRIMARY_MAJOR];
    const words = `PostgreSQL ${PRIMARY_MAJOR}`;
    if (!hasImage(image)) {
      const started = performance.now();
      begin(`Pulling ${words}, once on this machine…`);
      await pullImage(image, true);
      succeed(`Pulled ${words} in ${Math.round((performance.now() - started) / 1000)} s`);
    }

    // 7. The database, labelled with the playground's name, waited for, and checked to be the
    // major its image was chosen for
    begin(`Starting ${words}…`);
    const server = await startPostgres(image, PRIMARY_MAJOR, name, undefined, PLAYGROUND_LABEL);
    await waitUntilReady(server, () => hasStopped(name, PLAYGROUND_LABEL));
    await requireMajor(server, PRIMARY_MAJOR);
    succeed(`${words} on ${server.host}:${server.port}`);

    // 8. Its project, a git repository of its own where git is installed and works
    begin('Making the project…');
    makePlayground(folder, server);
    const noGit = gitInit(folder);
    if (noGit === undefined) {
      succeed(`Project in ${folder}`);
    } else {
      step?.warn(`Project in ${folder}, no git repository: ${noGit}`);
      step = undefined;
    }
    await shown.finish();

    // 9. Where it is, how to run bfloo there, and how to clean up
    console.log(readyBlock(name, folder));
  } catch (error) {
    // 10. A failure: the step that failed said so, the container's last lines when it stopped,
    // then what this run made removed
    const message = error instanceof Error ? error.message : String(error);
    step?.fail("Couldn't finish this step");
    const said = hasStopped(name, PLAYGROUND_LABEL) ? lastLines(name, PLAYGROUND_LABEL) : '';
    undo();
    console.error(
      `The playground couldn't be made: ${message}` +
        (said === '' ? '' : `\nIts container's last lines:\n${said}`)
    );
    process.exit(1);
  } finally {
    for (const signal of SIGNALS) {
      process.off(signal, stop);
    }
  }
}

// Builds bfloo with the CLI's own build, as `bun run build` does, without blocking, so the spinner
// moves and a signal stops the run; its output kept for a failure
async function buildBfloo(): Promise<void> {
  // 1. The build, both its streams read while it runs, so neither fills and stalls it
  const build = Bun.spawn([process.execPath, 'run', 'build'], {
    cwd: CLI_FOLDER,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    env: process.env
  });
  const [out, err, code] = await Promise.all([
    build.stdout.text(),
    build.stderr.text(),
    build.exited
  ]);

  // 2. A failure, with what the build said
  if (code !== 0) {
    throw new Error(`bfloo's build failed:\n${`${out}${err}`.trim()}`);
  }
}

// Makes a folder a git repository of its own: why it couldn't, when git is missing or refuses;
// nothing when it could
function gitInit(folder: string): string | undefined {
  // git run once, a missing git or a failure said, the playground made all the same
  try {
    const done = Bun.spawnSync(['git', 'init', '--quiet'], { cwd: folder, stdin: 'ignore' });
    return done.success ? undefined : `git init failed: ${done.stderr.toString().trim()}`;
  } catch {
    return "git isn't installed";
  }
}

// What the person reads once a playground is ready, set apart by rules: where it is, the commands
// to run there, highlighted where stdout is in colour, and how to clean up
function readyBlock(name: string, folder: string): string {
  // 1. Text in a style where stdout is in colour, and a rule as wide as the terminal, at most 72;
  // a terminal that gives no width, or 0, as some do, gets 72
  const colour = wantsColour({ isTTY: process.stdout.isTTY === true, env: process.env });
  const paint = (style: Parameters<typeof styleText>[0], text: string) =>
    colour ? styleText(style, text, { validateStream: false }) : text;
  const columns = process.stdout.columns ?? 0;
  const rule = paint('gray', '─'.repeat(columns > 1 ? Math.min(72, columns - 1) : 72));
  const command = (text: string) => `    ${paint(['bold', 'cyan'], text)}`;

  // 2. The block
  return [
    '',
    rule,
    paint('bold', `Playground ${name} is ready`),
    '',
    '  Try bfloo there:',
    '',
    command(`cd ${quoted(folder)}`),
    command(`${quoted(binary)} ping`),
    '',
    `  bfloo was built just now; after changing its code, run ${paint('bold', 'bun run build')}.`,
    `  When you're done, from bfloo's repository: ${paint('bold', 'bun run playground --clean')}`,
    rule
  ].join('\n');
}

// Removes every playground: each container, where Docker runs, then each folder the script marked,
// saying what it removed, left and couldn't remove; anything it couldn't remove fails the run
function clean(): void {
  // 1. The containers, by the playgrounds' label; without Docker, left for a later clean-up
  let failed = false;
  const problem = dockerProblem();
  let containers: { value: string }[] = [];
  if (problem === undefined) {
    try {
      containers = labelledContainers(PLAYGROUND_LABEL);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      failed = true;
    }
  } else {
    console.error(
      `${problem}: the playgrounds' PostgreSQL containers are left until a clean-up with Docker.`
    );
    failed = true;
  }

  // 2. Each container removed, a refusal said
  for (const { value } of containers) {
    if (removeRunContainers(value, PLAYGROUND_LABEL)) {
      console.log(`Removed playground ${value}'s PostgreSQL.`);
    } else {
      console.error(`Couldn't remove playground ${value}'s PostgreSQL: Docker refused.`);
      failed = true;
    }
  }

  // 3. The folders the script marked, those it leaves, and those it couldn't delete
  const removal = removePlaygrounds(root);
  for (const folder of removal.removed) {
    console.log(`Deleted ${folder}.`);
  }
  for (const folder of removal.left) {
    console.log(`Left ${folder}: the playground script didn't make it.`);
  }
  for (const { folder, reason } of removal.failed) {
    console.error(`Couldn't delete ${folder}: ${reason}`);
    failed = true;
  }

  // 4. Nothing there at all, said so; anything not removed fails the run
  const found = containers.length + removal.removed.length + removal.left.length;
  if (found === 0 && removal.failed.length === 0 && !failed) {
    console.log('No playground to clean up.');
  }
  process.exitCode = failed ? 1 : 0;
}

// The call: bare to make one, `--clean` to remove them all, anything else wrong
const args = process.argv.slice(2);
if (args.length === 0) {
  await create();
} else if (args.length === 1 && args[0] === '--clean') {
  clean();
} else {
  console.error('Usage: bun run playground [--clean]');
  process.exitCode = 2;
}
