// Whether a run of bfloo is over, asked by every sweep of what an interrupted run left behind (its
// containers, its git worktrees), as of 2026-11-23. A process's id means something only where it was
// given: a container and another machine each number their own. So what a run leaves is marked with
// the place its id belongs to, the id, and the latest moment the run can still be going (as of
// 2026-12-23), and a sweep elsewhere never takes a run it can't see for one that is gone

import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, readlinkSync } from 'node:fs';
import { getuid, kill, pid, platform } from 'node:process';

// What Linux makes anew at each start of the machine, the same in each of its containers
const LINUX_BOOT_ID = '/proc/sys/kernel/random/boot_id';

// The PID namespace of the process that reads it, as a link: two processes are in one namespace
// exactly when their links read the same (`man 7 namespaces`)
const LINUX_PID_NAMESPACE = '/proc/self/ns/pid';

// The program that says macOS's boot session, by its whole path, so no PATH decides which runs
const MACOS_SYSCTL = '/usr/sbin/sysctl';

// The milliseconds that program may take: it answers in a few
const SYSCTL_TIME_LIMIT = 2000;

// How many characters of the hash a place is told by: 48 bits, more than enough for the machines
// that share one Docker
const PLACE_LENGTH = 12;

/** What tells whose something is that a run made, and until when that run can be going. */
export interface RunMark {
  /** The place the process's id belongs to ({@link processPlace}), letters and digits. */
  place: string;
  /** The id of the bfloo process. */
  processId: number;
  /** The latest moment the run can still be going, in milliseconds since 1970. */
  until: number;
}

/** What a sweep judges a mark by: where it runs itself, the time, and which processes it sees. */
export interface Sweeper {
  /** The sweep's own place; `undefined` when it can't be told. */
  place: string | undefined;
  /** The time now, in milliseconds since 1970. */
  now: number;
  /** Says whether a process of the sweep's own place runs. */
  isRunning: (processId: number) => boolean;
}

/**
 * Says which user runs bfloo, for what must be told by whose it is (a folder or a config another
 * user may have made).
 *
 * @returns The user's id; `undefined` where the system has none, as on Windows.
 */
export function currentUser(): number | undefined {
  return getuid?.();
}

/**
 * Says whether a process with an id runs on this machine. `kill` with signal 0 checks without
 * sending anything; a process of another user's answers `EPERM`, and is running all the same.
 *
 * @param processId - The process's id.
 * @returns `true` when the process exists; `false` when it is gone.
 */
export function isRunning(processId: number): boolean {
  try {
    kill(processId, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

// What names the place on Linux: this start of the machine and the PID namespace; `undefined` when
// `/proc` doesn't say
function linuxPlace(): string | undefined {
  try {
    return `${readFileSync(LINUX_BOOT_ID, 'utf8').trim()} ${readlinkSync(LINUX_PID_NAMESPACE)}`;
  } catch {
    return undefined;
  }
}

// What names the place on macOS, which has no PID namespaces: this start of the machine;
// `undefined` when the system doesn't say
function macosPlace(): string | undefined {
  const asked = spawnSync(MACOS_SYSCTL, ['-n', 'kern.bootsessionuuid'], {
    encoding: 'utf8',
    timeout: SYSCTL_TIME_LIMIT
  });
  const session = asked.status === 0 ? asked.stdout.trim() : '';
  return session === '' ? undefined : session;
}

/**
 * Tells the place this process's id belongs to: within one place an id names one process, and in
 * another the same id names another process or none. On Linux it is this start of the machine and
 * the PID namespace, so each container has a place of its own unless it shares its host's ids (a
 * namespace's number may be given again once the namespace is gone, when every run in it is over);
 * on macOS, this start of the machine. The computer's name is not used: two containers can have the
 * same one, and a Mac's changes with its network. It is hashed, so what carries it says nothing of
 * the machine.
 *
 * @param system - The system bfloo runs on, as Node names it; left out: this one.
 * @returns Twelve hexadecimal digits, the same for every process of one place; `undefined` when the
 * system doesn't say, or is neither Linux nor macOS.
 */
export function processPlace(system: string = platform): string | undefined {
  // 1. What names it, by system
  let named: string | undefined;
  if (system === 'linux') named = linuxPlace();
  if (system === 'darwin') named = macosPlace();

  // 2. Hashed, and cut to a length that fits a label and a folder's name
  return named === undefined
    ? undefined
    : createHash('sha256').update(named).digest('hex').slice(0, PLACE_LENGTH);
}

/**
 * Makes the mark of this run, for what it leaves on the machine to carry. Where the place can't be
 * told, one is made up at random, which no sweep's place equals: such a mark is over only once its
 * time is.
 *
 * @param until - The latest moment the run can still be going, in milliseconds since 1970.
 * @param placeOf - What tells the place, {@link processPlace}; a spec gives one that can't.
 * @returns The mark.
 */
export function ownMark(
  until: number,
  placeOf: () => string | undefined = () => processPlace()
): RunMark {
  return {
    place: placeOf() ?? `unknown${randomBytes(PLACE_LENGTH / 2).toString('hex')}`,
    processId: pid,
    until
  };
}

/**
 * Makes what a sweep of this process judges by: its own place, the time now and the machine's
 * processes.
 *
 * @returns The sweeper.
 */
export function ownSweeper(): Sweeper {
  return { place: processPlace(), now: Date.now(), isRunning };
}

/**
 * Says whether the run that made a mark is certainly over: its time has passed, or its process is
 * gone from the very place the sweep looks in. A run in another place, or one whose sweep can't
 * tell its own place, is over only by its time. Pure but for the check it is given.
 *
 * @param mark - The mark of what may be left behind.
 * @param sweeper - What the sweep judges by.
 * @returns `true` when nothing uses what carries the mark any more.
 */
export function isOver(mark: RunMark, sweeper: Sweeper): boolean {
  // 1. Past the latest moment it can be going, wherever it ran
  if (sweeper.now > mark.until) return true;

  // 2. Else only where its id means the same process, which a place that can't be told never is,
  // and that process is gone
  return mark.place === sweeper.place && !sweeper.isRunning(mark.processId);
}
