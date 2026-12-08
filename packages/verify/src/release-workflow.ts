// The safety rules of the release workflow (.github/workflows/release.yml), on top of the rules
// every GitHub Actions file passes (workflow-safety.ts). The workflow publishes what users install,
// and a release cannot be taken back once it is public, so what keeps it safe is held here and not
// left to a reading: only a version tag runs it, only the publish job can write and it runs
// nothing but a download of what was built and checked, every platform's binary is run on its own
// runner before publish, and nothing a run could be tricked into trusting (a cache, a tag written
// into a script) is there. The rules are pure, judging a parsed file; its unit and integration
// specs hold them to examples and to the real file

import type { ReleaseTarget } from './release-targets.ts';
import { TAP_KEY_SECRET } from './tap-workflow.ts';
import {
  isRecord,
  isString,
  jobsOf,
  listOf,
  needsOf,
  readsContext,
  recordOf,
  stepsOf,
  stringsIn
} from './workflow-parts.ts';

/**
 * What the rules need of a platform of the release table: its name and the runner it is run on.
 */
export type WorkflowTarget = Pick<ReleaseTarget, 'platform' | 'runner'>;

// The job that publishes, the only one that may write and the one behind the `release` environment
const PUBLISH = 'publish';

// The environment the publish job runs in, where the maintainer's approval and the tag policy sit
const PUBLISH_ENVIRONMENT = 'release';

// The job that reads the tag, which every other job waits for
const PLAN = 'plan';

// The job that builds, whose output names the digest of SHA256SUMS
const BUILD = 'build';

// The name of the build job's output that holds the digest of SHA256SUMS
const SUMS_DIGEST_OUTPUT = 'sums_digest';

// The job that runs each platform's binary on its own runner, a matrix over the table's platforms
const VERIFY = 'verify';

// The job that installs from the real release and runs after publish, so publish can't need it
const AFTER_PUBLISH = 'verify-install';

// The one condition a job after publish may have: it waits for a public repository, as a private
// copy has no release to install from
const PUBLIC_ONLY = '${{ !github.event.repository.private }}';

// The expression of the digest the build job made of SHA256SUMS, which each job that holds the
// files compares its own digest with
const SUMS_DIGEST = `needs.${BUILD}.outputs.${SUMS_DIGEST_OUTPUT}`;

// The one action the publish job may use
const DOWNLOAD_ARTIFACT = 'actions/download-artifact@';

// A larger runner is billed by the minute, and the macOS 13 and 14 images are retired
const FORBIDDEN_RUNNER = /-x?large(?:-|$)|^macos-(?:13|14)(?:-|$)/;

// An expression of any kind, which no script of this workflow may hold
const EXPRESSION = /\$\{\{/;

// A token a job could write with: the workflow's own, a secret, or the variable `gh` reads one from
const TOKEN = /github\.token|secrets\.|GH_TOKEN|GITHUB_TOKEN/;

// Whether a value gives a token: the pattern above anywhere, or an expression that reads the
// secrets in any form (`secrets['X']`, `toJSON(secrets)`), which the pattern alone lets through
function givesToken(value: unknown): boolean {
  return TOKEN.test(JSON.stringify(value)) || readsContext(value, 'secrets');
}

// The one workflow a job of the release may call, which tap-workflow.ts holds to its own rules
const CALLED_WORKFLOW = './.github/workflows/tap.yml';

// What the call passes as its secrets, exactly: the App's key by its own name, which the called
// workflow reads from its environment `tap` only because the call names it
const CALLED_SECRETS = { [TAP_KEY_SECRET]: `\${{ secrets.${TAP_KEY_SECRET} }}` };

// The ids of the jobs that run each platform's binary: `verify` and any job named `verify-…` that
// comes before publish
function verifyJobIds(parsed: unknown): string[] {
  return jobsOf(parsed)
    .map(([id]) => id)
    .filter((id) => (id === VERIFY || id.startsWith(`${VERIFY}-`)) && id !== AFTER_PUBLISH);
}

// The workflow's top-level `permissions` must be an empty mapping, so a job has only what it asks
function topPermissionProblems(parsed: unknown): string[] {
  const permissions = recordOf(parsed).permissions;
  if (isRecord(permissions) && Object.keys(permissions).length === 0) return [];
  return ['the workflow must set `permissions: {}` at its top, so each job asks for what it needs'];
}

// Write access: `contents: write` in the publish job and nowhere else, and nothing else written
function writePermissionProblems(parsed: unknown): string[] {
  const problems: string[] = [];
  for (const [id, job] of jobsOf(parsed)) {
    // 1. What the job may write: every permission given as `write`, or all of them
    const permissions = job.permissions;
    const writes =
      permissions === 'write-all'
        ? ['all']
        : Object.entries(recordOf(permissions))
            .filter(([, level]) => level === 'write')
            .map(([name]) => name);

    // 2. Only publish writes, and only `contents`
    if (id !== PUBLISH && writes.length > 0) {
      problems.push(`job ${id} has write permission (${writes.join(', ')}): only ${PUBLISH} may`);
    } else if (id === PUBLISH && (writes.length !== 1 || writes[0] !== 'contents')) {
      problems.push(`job ${PUBLISH} must have exactly \`contents: write\` as its write permission`);
    }
  }
  return problems;
}

// The publish job: it exists, runs behind the `release` environment, has no checkout and uses no
// action but the artifact download
function publishProblems(parsed: unknown): string[] {
  const publish = jobsOf(parsed).find(([id]) => id === PUBLISH)?.[1];
  if (publish === undefined) return [`the workflow has no job ${PUBLISH}`];
  const problems: string[] = [];

  // 1. The environment, given as a name or as a mapping with one
  const environment = isRecord(publish.environment)
    ? publish.environment.name
    : publish.environment;
  if (environment !== PUBLISH_ENVIRONMENT) {
    problems.push(`job ${PUBLISH} must run in the environment ${PUBLISH_ENVIRONMENT}`);
  }

  // 2. No reusable workflow in its place
  if (publish.uses !== undefined) {
    problems.push(`job ${PUBLISH} must hold its own steps and call no reusable workflow`);
  }

  // 3. Each step's action: the download of the artifact, and nothing else (no checkout, no setup)
  const steps = stepsOf(publish);
  for (const step of steps) {
    if (isString(step.uses) && !step.uses.startsWith(DOWNLOAD_ARTIFACT)) {
      problems.push(
        `job ${PUBLISH} uses ${step.uses}: its only action is ${DOWNLOAD_ARTIFACT.slice(0, -1)}`
      );
    }
  }
  if (!steps.some((step) => isString(step.uses) && step.uses.startsWith(DOWNLOAD_ARTIFACT))) {
    problems.push(`job ${PUBLISH} downloads no artifact with ${DOWNLOAD_ARTIFACT.slice(0, -1)}`);
  }
  return problems;
}

// No cache anywhere: no `actions/cache`, and no `cache` input of any action. A cache restored in
// one run could hand the next run something that is not what the source builds
function cacheProblems(parsed: unknown): string[] {
  const problems: string[] = [];
  for (const [id, job] of jobsOf(parsed)) {
    for (const step of stepsOf(job)) {
      if (isString(step.uses) && step.uses.startsWith('actions/cache')) {
        problems.push(`job ${id} uses ${step.uses}: the release uses no cache`);
      }
      if ('cache' in recordOf(step.with)) {
        problems.push(`job ${id} gives an action a \`cache\` input: the release uses no cache`);
      }
      // setup-bun restores the Bun it installs from a cache unless it is told not to
      if (
        isString(step.uses) &&
        step.uses.startsWith('oven-sh/setup-bun@') &&
        recordOf(step.with)['no-cache'] !== true
      ) {
        problems.push(`job ${id} has a setup-bun without \`no-cache: true\``);
      }
    }
  }
  return problems;
}

// The triggers: a push of tags and nothing else, so no pull request or hand-started run releases
function triggerProblems(parsed: unknown): string[] {
  const on = recordOf(parsed).on;
  const triggers = isRecord(on) ? Object.keys(on) : [];
  const push = isRecord(on) ? recordOf(on.push) : {};
  const pushKeys = Object.keys(push);
  const tags = listOf(push.tags);
  if (
    triggers.length === 1 &&
    triggers[0] === 'push' &&
    pushKeys.length === 1 &&
    pushKeys[0] === 'tags' &&
    tags.length > 0
  ) {
    return [];
  }
  return ['the workflow must be triggered by `push` of `tags` and by nothing else'];
}

// Publish waits for the plan, the build and every verify job, so nothing is published that was not
// run; each verify job waits for the plan and the build whose files it checks
function needsProblems(parsed: unknown): string[] {
  const problems: string[] = [];
  const jobs = jobsOf(parsed);

  // 1. Publish's needs: plan, build and every verify job
  const publish = jobs.find(([id]) => id === PUBLISH)?.[1];
  if (publish !== undefined) {
    const needs = needsOf(publish);
    for (const id of [PLAN, BUILD, ...verifyJobIds(parsed)]) {
      if (!needs.includes(id)) problems.push(`job ${PUBLISH} must need the job ${id}`);
    }
  }

  // 2. Each verify job's needs: the build, whose files it checks
  for (const id of verifyJobIds(parsed)) {
    const job = jobs.find(([jobId]) => jobId === id)?.[1];
    if (job !== undefined && !needsOf(job).includes(BUILD)) {
      problems.push(`job ${id} must need the job ${BUILD}`);
    }
  }
  return problems;
}

// Nothing lets publish run after a failure or a skipped platform, nor a job after it run after a
// failure: no job but those after publish has an `if`, and theirs is only `PUBLIC_ONLY`, no step
// of publish has one, nothing continues on error, and no matrix leaves a
// platform out
function gateProblems(parsed: unknown): string[] {
  const problems: string[] = [];
  for (const [id, job] of jobsOf(parsed)) {
    // 1. A condition on the job, which `always()` or `!cancelled()` would turn into a run after a
    // failure; only a job that waits for publish has one, and only the one that waits for a public
    // repository, and publish can't wait for it in turn
    if (!needsOf(job).includes(PUBLISH) && 'if' in job) {
      problems.push(`job ${id} has an \`if\`: only a job after ${PUBLISH} may have one`);
    } else if ('if' in job && job.if !== PUBLIC_ONLY) {
      problems.push(`job ${id} has another \`if\` than ${PUBLIC_ONLY}`);
    }

    // 2. A failure that does not fail: on the job or on any step
    if ('continue-on-error' in job || stepsOf(job).some((step) => 'continue-on-error' in step)) {
      problems.push(`job ${id} has \`continue-on-error\`: a failure must stop the release`);
    }

    // 3. A platform left out of the matrix by `exclude`
    if ('exclude' in recordOf(recordOf(job.strategy).matrix)) {
      problems.push(`job ${id} has a matrix \`exclude\`: every platform must run`);
    }

    // 4. A step of publish skipped by a condition, which could skip the digest check
    if (id === PUBLISH && stepsOf(job).some((step) => 'if' in step)) {
      problems.push(`job ${PUBLISH} has a step with an \`if\`: every step must run`);
    }
  }
  return problems;
}

// The digest of SHA256SUMS: the build job outputs it, and each verify job and the publish job
// compares the digest of the files it downloaded with it, in a step's `env`
function digestProblems(parsed: unknown): string[] {
  const problems: string[] = [];
  const jobs = jobsOf(parsed);

  // 1. The build job's output
  const build = jobs.find(([id]) => id === BUILD)?.[1];
  if (build === undefined) problems.push(`the workflow has no job ${BUILD}`);
  else if (!(SUMS_DIGEST_OUTPUT in recordOf(build.outputs))) {
    problems.push(`job ${BUILD} must output ${SUMS_DIGEST_OUTPUT}`);
  }

  // 2. The comparison in each job that holds the files: a step whose `env` takes the digest into
  // a variable that the step's script then reads
  for (const id of [...verifyJobIds(parsed), PUBLISH]) {
    const job = jobs.find(([jobId]) => jobId === id)?.[1];
    if (job === undefined) continue;
    const compared = stepsOf(job).some((step) => {
      const script = isString(step.run) ? step.run : '';
      return Object.entries(recordOf(step.env)).some(
        ([name, value]) =>
          isString(value) &&
          value.includes(SUMS_DIGEST) &&
          (script.includes(`$${name}`) || script.includes(`\${${name}}`))
      );
    });
    if (!compared) problems.push(`job ${id} must compare SHA256SUMS with ${SUMS_DIGEST}`);
  }
  return problems;
}

// A time limit on every job, so a run that hangs ends. A job that calls a workflow can't carry one
// (GitHub refuses it there), and the called workflow's jobs carry their own (tap-workflow.ts)
function timeoutProblems(parsed: unknown): string[] {
  return jobsOf(parsed)
    .filter(([, job]) => !isString(job.uses))
    .filter(([, job]) => typeof job['timeout-minutes'] !== 'number' || job['timeout-minutes'] <= 0)
    .map(([id]) => `job ${id} has no timeout-minutes`);
}

// A job that calls a workflow calls the tap's alone, whose rules are held elsewhere, only after
// publish, and passes it the App's key and no other secret: a workflow held to no rule could
// otherwise run in the release, or before it, and an unpassed key reaches the tap's push job empty
function calledWorkflowProblems(parsed: unknown): string[] {
  const problems: string[] = [];
  for (const [id, job] of jobsOf(parsed).filter(([, job]) => 'uses' in job)) {
    if (job.uses !== CALLED_WORKFLOW) {
      problems.push(`job ${id} calls ${String(job.uses)}: only ${CALLED_WORKFLOW} may be called`);
    }
    if (!needsOf(job).includes(PUBLISH)) {
      problems.push(`job ${id} calls a workflow and must need the job ${PUBLISH}`);
    }
    if (!passesCalledSecrets(job.secrets)) {
      problems.push(`job ${id} must pass the secret ${TAP_KEY_SECRET} by its name, and no other`);
    }
  }
  return problems;
}

// Whether a calling job's `secrets` are exactly what the call passes: the App's key by its name
function passesCalledSecrets(secrets: unknown): boolean {
  return (
    isRecord(secrets) &&
    Object.keys(secrets).length === Object.keys(CALLED_SECRETS).length &&
    Object.entries(CALLED_SECRETS).every(([name, value]) => secrets[name] === value)
  );
}

// A checkout leaves no credentials in the folder: the token is not kept for later steps to read
function checkoutProblems(parsed: unknown): string[] {
  const problems: string[] = [];
  for (const [id, job] of jobsOf(parsed)) {
    for (const step of stepsOf(job)) {
      if (!isString(step.uses) || !step.uses.startsWith('actions/checkout@')) continue;
      const kept = recordOf(step.with)['persist-credentials'];
      if (kept !== false && kept !== 'false') {
        problems.push(`job ${id} has a checkout without \`persist-credentials: false\``);
      }
    }
  }
  return problems;
}

// The runners: the verify job's matrix holds the table's platforms with the table's runners and
// runs on the matrix's runner; no runner of the workflow is a larger or a retired one
function runnerProblems(parsed: unknown, targets: readonly WorkflowTarget[]): string[] {
  const problems: string[] = [];
  const jobs = jobsOf(parsed);

  // 1. The matrix of the verify job, platform by platform, held to the table
  const verify = jobs.find(([id]) => id === VERIFY)?.[1];
  if (verify === undefined) problems.push(`the workflow has no job ${VERIFY}`);
  else {
    const include = listOf(recordOf(recordOf(verify.strategy).matrix).include).filter(isRecord);
    for (const target of targets) {
      const row = include.find((entry) => entry.platform === target.platform);
      if (row === undefined) {
        problems.push(
          `the ${VERIFY} matrix has no ${target.platform}, which the release table has`
        );
      } else if (row.runner !== target.runner) {
        problems.push(
          `the ${VERIFY} matrix runs ${target.platform} on ${String(row.runner)}, ` +
            `and the release table says ${target.runner}`
        );
      }
    }
    for (const row of include) {
      if (!targets.some((target) => target.platform === row.platform)) {
        problems.push(`the ${VERIFY} matrix has ${String(row.platform)}, which the table lacks`);
      }
    }
    if (verify['runs-on'] !== '${{ matrix.runner }}') {
      problems.push(`job ${VERIFY} must run on \${{ matrix.runner }}, the table's runner`);
    }
  }

  // 2. No larger or retired runner anywhere: in `runs-on` or in a matrix
  for (const [id, job] of jobs) {
    const labels = [...stringsIn(job['runs-on']), ...stringsIn(recordOf(job.strategy).matrix)];
    for (const label of labels.filter((text) => FORBIDDEN_RUNNER.test(text))) {
      problems.push(`job ${id} uses the runner ${label}, which is larger or retired`);
    }
  }
  return problems;
}

// No expression inside a script: the tag, the version and every other value reach it through `env`
// and are read as variables, so no text from outside is ever shell
function scriptProblems(parsed: unknown): string[] {
  const problems: string[] = [];
  for (const [id, job] of jobsOf(parsed)) {
    for (const step of stepsOf(job)) {
      if (isString(step.run) && EXPRESSION.test(step.run)) {
        const start = step.run.trim().split('\n')[0] ?? '';
        problems.push(
          `job ${id}: the script starting "${start}" has an expression written into it; use env`
        );
      }
    }
  }
  return problems;
}

// The token: the publish job's steps hold it (`GH_TOKEN`), and nothing else does: not another job,
// not the workflow's or the publish job's own `env`. The one secret a call passes is held exactly
// by calledWorkflowProblems, so a calling job's `secrets` is left to it
function tokenProblems(parsed: unknown): string[] {
  const problems: string[] = [];
  const top = recordOf(parsed);

  // 1. The workflow's own keys, but for its jobs
  if (givesToken({ ...top, jobs: undefined })) {
    problems.push('the workflow gives a token outside a step of the publish job');
  }

  // 2. Each job; the publish job's steps are left out, as they are where the token belongs, and a
  // calling job's secrets, which calledWorkflowProblems holds
  for (const [id, job] of jobsOf(parsed)) {
    const held =
      id === PUBLISH
        ? { ...job, steps: undefined }
        : 'uses' in job && passesCalledSecrets(job.secrets)
          ? { ...job, secrets: undefined }
          : job;
    if (givesToken(held)) {
      problems.push(`job ${id} gives a token outside a step of the publish job`);
    }
  }
  return problems;
}

/**
 * Checks the release workflow against its safety rules.
 *
 * @param parsed - The workflow parsed as YAML.
 * @param targets - The platforms of the release table (`RELEASE_TARGETS`), which the verify
 * job's matrix must hold with the same runners.
 * @returns Each problem, in a sentence naming the job or the key; none when the workflow is sound.
 * The order is the rules': permissions, writes, publish, cache, triggers, needs, gates, digest,
 * timeouts, called workflows, checkouts, runners, scripts, token.
 */
export function releaseWorkflowProblems(
  parsed: unknown,
  targets: readonly WorkflowTarget[]
): string[] {
  return [
    ...topPermissionProblems(parsed),
    ...writePermissionProblems(parsed),
    ...publishProblems(parsed),
    ...cacheProblems(parsed),
    ...triggerProblems(parsed),
    ...needsProblems(parsed),
    ...gateProblems(parsed),
    ...digestProblems(parsed),
    ...timeoutProblems(parsed),
    ...calledWorkflowProblems(parsed),
    ...checkoutProblems(parsed),
    ...runnerProblems(parsed, targets),
    ...scriptProblems(parsed),
    ...tokenProblems(parsed)
  ];
}
