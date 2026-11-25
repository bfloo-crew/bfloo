// What the container steps decide before Docker is asked: a pull tried up to three times, with a
// wait between the tries and its failure said with the image and the count, and a server's major
// compared with the one its image was chosen for, and the version number a server answers with.
// `pullImage` runs in a child process whose PATH holds a stand-in `docker` first, which starts no
// container: a spec never changes its own environment

import { describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { runProcess } from '../process.ts';
import { tempFolder } from '../temp-folder.ts';
import { majorProblem, pullWithRetries, versionNumberFrom } from './container.ts';

// The child's script: pulls the image with no wait between tries and prints `pulled`, or the
// failure's message
const PULL_SCRIPT =
  `import { pullImage } from '${join(import.meta.dirname, 'container.ts')}';\n` +
  "await pullImage('postgres:16-alpine', true, async () => {}).then(\n" +
  "  () => console.log('pulled'),\n" +
  '  (error) => console.log(error.message)\n' +
  ');\n';

// Runs `pullImage` against a stand-in `docker`: `image inspect` succeeds when the image is cached,
// and `pull` fails with 'denied' for its first `failures` calls, then works. Returns what the
// child printed, and how many `pull` calls the stand-in got.
async function pullWith(options: { cached: boolean; failures: number }) {
  // 1. The stand-in, logging the first word of each call, and the child's script
  const folder = tempFolder();
  const log = join(folder, 'calls.log');
  const stand =
    '#!/bin/sh\n' +
    `echo "$1" >> '${log}'\n` +
    `if [ "$1" = image ]; then exit ${options.cached ? 0 : 1}; fi\n` +
    `if [ "$1" = pull ] && [ "$(grep -c '^pull$' '${log}')" -le ${options.failures} ]; then\n` +
    "  echo 'denied' >&2\n  exit 1\nfi\n" +
    'exit 0\n';
  writeFileSync(join(folder, 'docker'), stand, { mode: 0o755 });
  writeFileSync(join(folder, 'pull.ts'), PULL_SCRIPT);

  // 2. The child, with the stand-in first on its PATH and Bun's own folder after it
  const run = await runProcess([process.execPath, join(folder, 'pull.ts')], {
    cwd: folder,
    env: { PATH: `${folder}:${dirname(process.execPath)}:/usr/bin:/bin` }
  });

  // 3. What it printed, and the pulls the stand-in saw
  return {
    printed: run.stdout.trim(),
    pulls: readFileSync(log, 'utf8')
      .split('\n')
      .filter((line) => line === 'pull').length
  };
}

describe('pullImage', () => {
  test('pulls nothing for an image Docker has', async () => {
    expect(await pullWith({ cached: true, failures: 0 })).toEqual({ printed: 'pulled', pulls: 0 });
  });

  test('pulls once, and returns, when the pull works', async () => {
    expect(await pullWith({ cached: false, failures: 0 })).toEqual({
      printed: 'pulled',
      pulls: 1
    });
  });

  test('tries again after a failed pull, and returns when the second works', async () => {
    expect(await pullWith({ cached: false, failures: 1 })).toEqual({
      printed: 'pulled',
      pulls: 2
    });
  });

  test('fails after three failed pulls, with what Docker said', async () => {
    expect(await pullWith({ cached: false, failures: 3 })).toEqual({
      printed:
        'docker pull postgres:16-alpine failed, tried 3 times (a try takes five minutes at ' +
        'most): check the network, then try again. Docker said: denied',
      pulls: 3
    });
  });
});

describe('versionNumberFrom', () => {
  test.each([
    { reported: '160004', number: 160004 },
    { reported: '180000', number: 180000 }
  ])('reads $reported as a number', ({ reported, number }) => {
    expect(versionNumberFrom(reported)).toBe(number);
  });

  test.each([
    { reported: undefined, shown: 'undefined' },
    { reported: 'abc', shown: 'abc' },
    { reported: '', shown: '' },
    { reported: '16.4', shown: '16.4' }
  ])("refuses '$shown', which is no whole number", ({ reported, shown }) => {
    expect(() => versionNumberFrom(reported)).toThrow(
      new Error(`The server's version could not be read: server_version_num answered '${shown}'.`)
    );
  });
});

// A pull whose tries answer in turn as given (`undefined` for a try that works, else what Docker
// said), and what it did: how many tries it made and the waits it was asked for
function tries(answers: readonly (string | undefined)[]) {
  const waits: number[] = [];
  const done = { tries: 0, waits };
  return {
    done,
    attempt: async () => {
      const answer = answers[done.tries];
      done.tries++;
      return answer;
    },
    wait: async (milliseconds: number) => {
      done.waits.push(milliseconds);
    }
  };
}

describe('pullWithRetries', () => {
  test.each([
    { case: 'works at once', answers: [undefined], made: 1, waits: 0 },
    { case: 'fails once, then works', answers: ['timeout', undefined], made: 2, waits: 1 },
    { case: 'fails twice, then works', answers: ['a', 'b', undefined], made: 3, waits: 2 }
  ])('a pull that $case makes $made tries', async ({ answers, made, waits }) => {
    const pull = tries(answers);

    await pullWithRetries('postgres:16-alpine', pull.attempt, pull.wait);

    expect({ made: pull.done.tries, waits: pull.done.waits.length }).toEqual({ made, waits });
  });

  test('waits two seconds between the tries, and not after the last', async () => {
    const pull = tries(['a', 'b', 'c']);

    await pullWithRetries('postgres:16-alpine', pull.attempt, pull.wait).catch(() => {});

    expect(pull.done.waits).toEqual([2000, 2000]);
  });

  test('fails after three tries, naming the image, the count and the last words', async () => {
    const pull = tries(['first', 'second', ' toomanyrequests: rate limit \n']);

    const failure = await pullWithRetries('postgres:17-alpine', pull.attempt, pull.wait).catch(
      (error: unknown) => error
    );

    expect({ failure, made: pull.done.tries }).toEqual({
      failure: new Error(
        'docker pull postgres:17-alpine failed, tried 3 times (a try takes five minutes at most): ' +
          'check the network, then try again. Docker said: toomanyrequests: rate limit'
      ),
      made: 3
    });
  });

  test('leaves out what Docker said when it said nothing', async () => {
    const pull = tries(['', '', '']);

    const failure = await pullWithRetries('postgres:18-alpine', pull.attempt, pull.wait).catch(
      (error: unknown) => error
    );

    expect(failure).toEqual(
      new Error(
        'docker pull postgres:18-alpine failed, tried 3 times (a try takes five minutes at most): ' +
          'check the network, then try again.'
      )
    );
  });
});

describe('majorProblem', () => {
  test.each([
    { number: 150000, major: 15 },
    { number: 160004, major: 16 },
    { number: 170009, major: 17 },
    { number: 180001, major: 18 }
  ] as const)('finds nothing wrong with version number $number on $major', ({ number, major }) => {
    expect(majorProblem(number, major)).toBeUndefined();
  });

  test('names both majors when the server is another than its image was chosen for', () => {
    expect(majorProblem(170002, 16)).toBe(
      'The server says it is PostgreSQL 17 (server_version_num 170002), but its image was ' +
        'chosen for PostgreSQL 16: check the digest under pg16 in postgres.Dockerfile.'
    );
  });
});
