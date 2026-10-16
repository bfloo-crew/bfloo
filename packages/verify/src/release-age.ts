// The release-age rule for a pull request's lockfile: every package version it adds to bun.lock is
// at least as old as bunfig.toml's minimumReleaseAge. A local `bun install` holds the rule by
// itself; Dependabot regenerates bun.lock without bunfig.toml, so the packages a bumped version
// pulls in could otherwise be minutes old (as of 2026-10-16). CI runs it through
// release-age-check.ts, since it needs the registry

// Project
import { lockedPackages } from './lockfile.ts';

/**
 * Lists the package versions the head lockfile installs that the base lockfile doesn't.
 *
 * @param baseLock - bun.lock as the pull request found it, parsed, or `null` when there was none.
 * @param headLock - bun.lock as the pull request leaves it, parsed.
 * @returns Each added package's `name@version`, in the head lockfile's order.
 */
export function addedPackages(baseLock: unknown, headLock: unknown): string[] {
  const before = new Set(lockedPackages(baseLock));
  return lockedPackages(headLock).filter((id) => !before.has(id));
}

/**
 * Splits a package's `name@version` into its name and version.
 *
 * @param id - The package as bun.lock writes it, e.g. `@types/bun@1.4.2`.
 * @returns The name, e.g. `@types/bun`, and the version, e.g. `1.4.2`.
 */
export function splitId(id: string): { name: string; version: string } {
  // From the second character: a scoped name starts with its own `@`
  const at = id.indexOf('@', 1);
  return { name: id.slice(0, at), version: id.slice(at + 1) };
}

/**
 * Whether a version was published too recently to use.
 *
 * @param published - When the registry says the version was published, an ISO 8601 timestamp, or
 * `undefined` when it has no date for it.
 * @param now - The moment to judge at, in milliseconds since the epoch.
 * @param minimumSeconds - The youngest age allowed, in seconds: bunfig.toml's `minimumReleaseAge`.
 * @returns `true` when it is younger than that, and when its date is missing or unreadable, so an
 * unknown age never passes.
 */
export function tooNew(
  published: string | undefined,
  now: number,
  minimumSeconds: number
): boolean {
  const time = published === undefined ? Number.NaN : Date.parse(published);
  return Number.isNaN(time) || now - time < minimumSeconds * 1000;
}
