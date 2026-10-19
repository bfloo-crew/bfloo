#!/usr/bin/env -S bun --no-env-file
// Development only: `bun run playground`, from the repository's root, for a person to try the built
// bfloo by hand. It is never part of the binary. Run bare, it:
// 1. claims a folder, ~/bfloo-playground/<n>, the next number no folder or container holds;
// 2. starts a PostgreSQL 16 container from the harness's pinned image, on a port Docker picks on
//    127.0.0.1, labelled as a playground's, so a test run's sweep never removes it;
// 3. makes the folder a project for it, a git repository of its own, the address in a .env;
// 4. says where it is, how to run bfloo there, and how to clean up, then exits: the database keeps
//    running in Docker until the clean-up.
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

import {
  dockerProblem,
  hasStopped,
  labelledContainers,
  lastLines,
  pullImage,
  removeRunContainers,
  startPostgres,
  waitUntilReady
} from './runner/container.ts';
import { binaryPath, imageFrom, PLAYGROUND_LABEL, POSTGRES_DOCKERFILE } from './runner/plan.ts';
import {
  claimFolder,
  makePlayground,
  playgroundsFolder,
  removePlaygrounds
} from './runner/playground.ts';

// The folder playgrounds are made in
const root = playgroundsFolder(homedir());

// The built bfloo a person runs there, the CLI's own build
const binary = binaryPath(join(import.meta.dirname, '..', '..', 'cli'), process.platform);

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

// Makes a playground: its folder claimed, its database started and waited for, then its project;
// whatever fails, or stops it, removes what this run made, and the run ends with why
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

  // 3. Undone on the way out: this run's container and its folder, which it alone made, and the
  // folder playgrounds go in when nothing else is left there
  const undo = () => {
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
    // 4. The database, from the image the tests pin, labelled with the playground's name
    const image = imageFrom(readFileSync(POSTGRES_DOCKERFILE, 'utf8'));
    await pullImage(image);
    const server = await startPostgres(image, name, undefined, PLAYGROUND_LABEL);
    await waitUntilReady(server, () => hasStopped(name, PLAYGROUND_LABEL));

    // 5. Its project, a git repository of its own where git is installed and works
    makePlayground(folder, server);
    gitInit(folder);

    // 6. Where it is, how to run bfloo there, and how to clean up
    console.log(
      [
        `Playground ${name} is ready: PostgreSQL 16 on ${server.host}:${server.port}, ` +
          'its address in .env.',
        '',
        `  cd ${quoted(folder)}`,
        `  ${quoted(binary)} check`,
        '',
        "Build bfloo first with `bun run build` if it isn't there. When you're done, from bfloo's",
        'repository: bun run playground --clean'
      ].join('\n')
    );
  } catch (error) {
    // 7. A failure: the container's last lines when it stopped, then what this run made removed
    const said = hasStopped(name, PLAYGROUND_LABEL) ? lastLines(name, PLAYGROUND_LABEL) : '';
    undo();
    console.error(
      `The playground couldn't be made: ${error instanceof Error ? error.message : String(error)}` +
        (said === '' ? '' : `\nIts container's last lines:\n${said}`)
    );
    process.exit(1);
  } finally {
    for (const signal of SIGNALS) {
      process.off(signal, stop);
    }
  }
}

// Makes a folder a git repository of its own, saying so when git is missing or refuses
function gitInit(folder: string): void {
  // git run once, a missing git or a failure said, the playground made all the same
  try {
    const done = Bun.spawnSync(['git', 'init', '--quiet'], { cwd: folder, stdin: 'ignore' });
    if (!done.success) {
      console.error(
        `git init failed, so the playground is no git repository: ${done.stderr.toString().trim()}`
      );
    }
  } catch {
    console.error("git isn't installed, so the playground is no git repository.");
  }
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
    console.error(`Left ${folder}: the playground script didn't make it.`);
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
