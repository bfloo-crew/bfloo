// Reads the parts of a GitHub Actions workflow parsed from YAML (its jobs, their steps and what
// each waits for), for the rules that judge one file's shape: release-workflow.ts and
// tap-workflow.ts. A parse is `unknown`, so every reader narrows at run time and answers a part
// of the wrong shape with an empty one, which the rules then report as missing

/**
 * Whether a value is a plain object, a parsed YAML mapping.
 *
 * @param value - Any parsed value.
 * @returns `true` for a mapping; `false` for a list, text, a number, `null` and the rest.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether a value is text.
 *
 * @param value - Any parsed value.
 * @returns `true` for a string.
 */
export function isString(value: unknown): value is string {
  return typeof value === 'string';
}

/**
 * A value as a list.
 *
 * @param value - Any parsed value.
 * @returns The value when it is a list; an empty list otherwise.
 */
export function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * A value as a mapping.
 *
 * @param value - Any parsed value.
 * @returns The value when it is a mapping; an empty mapping otherwise.
 */
export function recordOf(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

/**
 * Every job of a workflow, by its id.
 *
 * @param parsed - The workflow parsed as YAML.
 * @returns Each job that is a mapping, with its id, in the file's order.
 */
export function jobsOf(parsed: unknown): [string, Record<string, unknown>][] {
  const jobs: [string, Record<string, unknown>][] = [];
  for (const [id, job] of Object.entries(recordOf(recordOf(parsed).jobs))) {
    if (isRecord(job)) jobs.push([id, job]);
  }
  return jobs;
}

/**
 * The steps of a job.
 *
 * @param job - The job's mapping.
 * @returns Each step that is a mapping, in order; none for a job that calls another workflow.
 */
export function stepsOf(job: Record<string, unknown>): Record<string, unknown>[] {
  return listOf(job.steps).filter(isRecord);
}

/**
 * The jobs a job waits for.
 *
 * @param job - The job's mapping.
 * @returns The ids in its `needs`, which is one id or a list of them.
 */
export function needsOf(job: Record<string, unknown>): string[] {
  return isString(job.needs) ? [job.needs] : listOf(job.needs).filter(isString);
}

/**
 * Every text inside a value, at any depth.
 *
 * @param value - Any parsed value.
 * @returns The strings it holds, in order, keys left out.
 */
export function stringsIn(value: unknown): string[] {
  if (isString(value)) return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (isRecord(value)) return Object.values(value).flatMap(stringsIn);
  return [];
}

/**
 * Whether an expression (`${{ … }}`) inside a value reads a context, in any form: `secrets.X`,
 * `secrets['X']` and `toJSON(secrets)` alike, which a search for `secrets.` alone lets through.
 *
 * @param value - Any parsed value.
 * @param context - The context's name, such as `secrets` or `vars`.
 * @returns `true` when one of the value's expressions names the context as a word.
 */
export function readsContext(value: unknown, context: string): boolean {
  const word = new RegExp(`\\b${context}\\b`);
  return stringsIn(value).some((text) =>
    [...text.matchAll(/\$\{\{([\s\S]*?)\}\}/g)].some(([, inside]) => word.test(inside ?? ''))
  );
}
