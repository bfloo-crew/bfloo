// The safety rules of the tap workflow (.github/workflows/tap.yml), on top of the rules every
// GitHub Actions file passes (workflow-safety.ts). The workflow writes the Homebrew formula users
// install, with a credential that can write the tap, so what keeps it safe is held here: only the
// release workflow calls it, passing the App's key and no other secret, the credential and the
// environment it lives in reach one job, that
// job runs no code of this repository and checks the formula before its token exists, the token
// can write the tap's contents alone, a release candidate never writes the branch users
// install from, and two runs of that job never overlap. The rules are pure, judging a parsed file;
// its unit and integration specs hold them to examples and to the real file

import {
  isRecord,
  isString,
  jobsOf,
  needsOf,
  readsContext,
  recordOf,
  stepsOf
} from './workflow-parts.ts';

// The job that writes the formula and audits it, which holds no credential
const FORMULA = 'formula';

// The job that installs the formula from a local tap on each system it can, the gate before a push
const GATE = 'gate';

// The job that holds the tap's credential and writes the tap
const PUSH = 'push';

// The environment the push job runs in, where the App's key and the tag policy sit
const PUSH_ENVIRONMENT = 'tap';

// The id of the push job's step that checks the formula against its template
const TEMPLATE_STEP = 'template';

// The first of the two actions the push job may use: the formula's download
const DOWNLOAD_ARTIFACT = 'actions/download-artifact@';

// The second: the action that mints the App's token
const APP_TOKEN = 'actions/create-github-app-token@';

/**
 * The name of the secret that holds the App's key: a secret of the environment `tap`, which the
 * workflow declares and its caller, the release workflow's job `tap`, passes by this name. GitHub
 * gives a called workflow an environment's secret only when its caller passes it, and an empty
 * string otherwise, with no error (as of 2026-12-08).
 */
export const TAP_KEY_SECRET = 'TAP_APP_PRIVATE_KEY';

// The token step's inputs, exactly: the App, its key, and a token for the tap's contents alone
const TOKEN_INPUTS: Record<string, string> = {
  'client-id': '${{ vars.TAP_APP_CLIENT_ID }}',
  'private-key': `\${{ secrets.${TAP_KEY_SECRET} }}`,
  owner: 'bfloo-crew',
  repositories: 'homebrew-tap',
  'permission-contents': 'write'
};

// The conditions of the push job's two writing steps: a final release writes the tap's main, a
// candidate its rehearsal branch, each named by the branch its script writes
const WRITES = [
  { condition: "${{ inputs.prerelease == 'false' }}", branch: 'main' },
  { condition: "${{ inputs.prerelease == 'true' }}", branch: 'rehearsal' }
] as const;

// What only the push job may name: a secret, a variable (the App's id) or the App's token action
const CREDENTIAL = /secrets\.|vars\.|create-github-app-token/;

// Whether a value names a credential: the pattern above anywhere, or an expression that reads the
// secrets or the variables in any form (`secrets['X']`, `toJSON(secrets)`). The caller passes the
// App's key, so it is in the secrets of every job of this workflow, not only push's
function namesCredential(value: unknown): boolean {
  return (
    CREDENTIAL.test(JSON.stringify(value)) ||
    readsContext(value, 'secrets') ||
    readsContext(value, 'vars')
  );
}

// The run's own token, which only the step that verifies the release may hold
const RUN_TOKEN = /github\.token|GITHUB_TOKEN/;

// The one script the run's token may reach
const VERIFY_RELEASE = /^gh release verify /;

// An expression of any kind, which no script of this workflow may hold
const EXPRESSION = /\$\{\{/;

// The trigger: a call from another workflow and nothing else, so no push, pull request or
// hand-started run writes the tap; and the one secret the call takes, the App's key, required, so
// a caller that does not pass it fails at once instead of reaching the push job with an empty key
function triggerProblems(parsed: unknown): string[] {
  // 1. A call alone
  const on = recordOf(recordOf(parsed).on);
  const triggers = Object.keys(on);
  if (triggers.length !== 1 || triggers[0] !== 'workflow_call') {
    return ['the workflow must be triggered by `workflow_call` and by nothing else'];
  }

  // 2. The App's key as its only secret, required
  const secrets = recordOf(recordOf(on.workflow_call).secrets);
  const names = Object.keys(secrets);
  if (
    names.length !== 1 ||
    names[0] !== TAP_KEY_SECRET ||
    recordOf(secrets[TAP_KEY_SECRET]).required !== true
  ) {
    return [`the call must take one secret, ${TAP_KEY_SECRET}, required`];
  }
  return [];
}

// Permissions and time: `permissions: {}` at the top, and each job states its own, writes nothing
// with the run's token and has a time limit
function jobLimitProblems(parsed: unknown): string[] {
  const problems: string[] = [];

  // 1. The top
  const top = recordOf(parsed).permissions;
  if (!isRecord(top) || Object.keys(top).length > 0) {
    problems.push('the workflow must set `permissions: {}` at its top');
  }

  // 2. Each job
  for (const [id, job] of jobsOf(parsed)) {
    if (!('permissions' in job)) problems.push(`job ${id} must state its permissions`);
    const permissions = job.permissions;
    const writes =
      permissions === 'write-all' ||
      Object.values(recordOf(permissions)).some((level) => level === 'write');
    if (writes)
      problems.push(
        `job ${id} has write permission: the tap is written with the App's token alone`
      );
    if (typeof job['timeout-minutes'] !== 'number' || job['timeout-minutes'] <= 0) {
      problems.push(`job ${id} has no timeout-minutes`);
    }
  }
  return problems;
}

// The credential: a secret, a variable, the App's token action and an environment appear in the
// push job alone, which runs in the `tap` environment; the run's own token reaches only the step
// that verifies the release
function credentialProblems(parsed: unknown): string[] {
  const problems: string[] = [];

  // 1. The workflow's own keys, but for its jobs
  if (namesCredential({ ...recordOf(parsed), jobs: undefined })) {
    problems.push(`the workflow names a credential outside the job ${PUSH}`);
  }

  // 2. Each job but push: no credential, no environment, and the run's token in the verify step
  // alone
  for (const [id, job] of jobsOf(parsed).filter(([id]) => id !== PUSH)) {
    if (namesCredential(job)) {
      problems.push(`job ${id} names a credential: only ${PUSH} may`);
    }
    if ('environment' in job) problems.push(`job ${id} has an environment: only ${PUSH} may`);
    const outside = {
      ...job,
      steps: stepsOf(job).filter((step) => !(isString(step.run) && VERIFY_RELEASE.test(step.run)))
    };
    if (RUN_TOKEN.test(JSON.stringify(outside))) {
      problems.push(`job ${id} gives the run's token outside the step that verifies the release`);
    }
  }

  // 3. The push job's environment
  const push = jobsOf(parsed).find(([id]) => id === PUSH)?.[1];
  if (push === undefined) problems.push(`the workflow has no job ${PUSH}`);
  else if (push.environment !== PUSH_ENVIRONMENT) {
    problems.push(`job ${PUSH} must run in the environment ${PUSH_ENVIRONMENT}`);
  }
  return problems;
}

// The push job: no checkout and no action but the download and the App's token, so no code of
// this repository runs beside the key; the template check before the token; the token's inputs
// exactly; each step that writes is a final release's (main) or a candidate's (rehearsal); and
// no two runs of the job overlap, none cancelled once it has started
function pushProblems(parsed: unknown): string[] {
  const push = jobsOf(parsed).find(([id]) => id === PUSH)?.[1];
  if (push === undefined) return [];
  const problems: string[] = [];
  const steps = stepsOf(push);

  // 1. The actions it uses
  for (const step of steps) {
    if (!isString(step.uses)) continue;
    if (!step.uses.startsWith(DOWNLOAD_ARTIFACT) && !step.uses.startsWith(APP_TOKEN)) {
      problems.push(
        `job ${PUSH} uses ${step.uses}: only the artifact download and the App's token`
      );
    }
  }

  // 2. One token step, after the template check, with exactly its inputs
  const tokenSteps = steps.filter((step) => isString(step.uses) && step.uses.startsWith(APP_TOKEN));
  const tokenAt = steps.findIndex((step) => isString(step.uses) && step.uses.startsWith(APP_TOKEN));
  const templateAt = steps.findIndex((step) => step.id === TEMPLATE_STEP && isString(step.run));
  if (tokenSteps.length !== 1) problems.push(`job ${PUSH} must have one step that gets the token`);
  if (templateAt === -1 || templateAt > tokenAt) {
    problems.push(`job ${PUSH} must check the formula against its template before the token`);
  }
  const inputs = recordOf(tokenSteps[0]?.with);
  const sameInputs =
    Object.keys(inputs).length === Object.keys(TOKEN_INPUTS).length &&
    Object.entries(TOKEN_INPUTS).every(([name, value]) => inputs[name] === value);
  if (tokenSteps.length === 1 && !sameInputs) {
    problems.push(
      `job ${PUSH}'s token must be for the tap's contents alone, with the App's id and key`
    );
  }

  // 3. The steps after the token, when there is one: each writes one branch, under its condition
  for (const step of tokenAt === -1 ? [] : steps.slice(tokenAt + 1)) {
    const write = WRITES.find((candidate) => candidate.condition === step.if);
    const script = isString(step.run) ? step.run : '';
    if (write === undefined) {
      problems.push(
        `job ${PUSH} has a step after the token that is no final release's or candidate's write`
      );
    } else if (
      !script.includes(`branch=${write.branch}`) ||
      WRITES.some(({ branch }) => branch !== write.branch && script.includes(`branch=${branch}`))
    ) {
      problems.push(
        `job ${PUSH}: the step under ${write.condition} must write ${write.branch} alone`
      );
    } else if (write.branch === 'rehearsal' && candidateWritesMain(script)) {
      // A candidate's step reads the tap's main, to start its branch from it, and never writes it
      problems.push(`job ${PUSH}: the step under ${write.condition} must not change main`);
    }
  }

  // 4. The run's own token, which this job has no use for: it writes with the App's alone
  if (RUN_TOKEN.test(JSON.stringify(push))) problems.push(`job ${PUSH} gives the run's token`);

  // 5. One run of the job at a time, none cancelled once it has started: a write of a final release
  // reads the tap's formula before it writes its own, and a run cut there would leave it half done
  const concurrency = recordOf(push.concurrency);
  if (
    !isString(concurrency.group) ||
    concurrency.group === '' ||
    concurrency['cancel-in-progress'] !== false
  ) {
    problems.push(
      `job ${PUSH} must run one at a time and never cancel a run: \`concurrency\` with a \`group\` and \`cancel-in-progress: false\``
    );
  }
  return problems;
}

// Whether a candidate's script changes the tap's main: a call with a method (`-X`, `--method`) on
// a line that names main. It catches a slip, not a design: a branch held in a variable or a call
// split over lines passes it, and the token can write main, so review holds the rest
function candidateWritesMain(script: string): boolean {
  return script
    .split('\n')
    .some((line) => /\s(?:-X\s*|--method[\s=]+)[A-Z]+\s/.test(line) && /\bmain\b/.test(line));
}

// What runs before the push: the formula job and the gate, which installs what the formula job
// wrote, both exist and the push waits for both; every other job comes after the push and waits
// for it, so nothing is pushed that was not installed first
function needsProblems(parsed: unknown): string[] {
  const problems: string[] = [];
  const jobs = jobsOf(parsed);

  // 1. The two jobs before the push
  for (const id of [FORMULA, GATE]) {
    if (!jobs.some(([jobId]) => jobId === id)) problems.push(`the workflow has no job ${id}`);
  }
  const gate = jobs.find(([id]) => id === GATE)?.[1];
  if (gate !== undefined && !needsOf(gate).includes(FORMULA)) {
    problems.push(`job ${GATE} must need the job ${FORMULA}`);
  }
  const push = jobs.find(([id]) => id === PUSH)?.[1];
  for (const id of [FORMULA, GATE]) {
    if (push !== undefined && !needsOf(push).includes(id)) {
      problems.push(`job ${PUSH} must need the job ${id}`);
    }
  }

  // 2. Every other job, after the push
  for (const [id, job] of jobs.filter(([id]) => ![FORMULA, GATE, PUSH].includes(id))) {
    if (!needsOf(job).includes(PUSH)) problems.push(`job ${id} must need the job ${PUSH}`);
  }
  return problems;
}

// What a run could be tricked into trusting: a checkout that keeps its credentials, a cache, an
// expression written into a script
function trustProblems(parsed: unknown): string[] {
  const problems: string[] = [];
  for (const [id, job] of jobsOf(parsed)) {
    for (const step of stepsOf(job)) {
      const uses = isString(step.uses) ? step.uses : '';
      const inputs = recordOf(step.with);
      if (uses.startsWith('actions/checkout@') && inputs['persist-credentials'] !== false) {
        problems.push(`job ${id} has a checkout without \`persist-credentials: false\``);
      }
      if (uses.startsWith('actions/cache') || ('cache' in inputs && inputs.cache !== false)) {
        problems.push(`job ${id} uses a cache`);
      }
      if (uses.startsWith('oven-sh/setup-bun@') && inputs['no-cache'] !== true) {
        problems.push(`job ${id} sets up Bun without \`no-cache: true\``);
      }
      if (isString(step.run) && EXPRESSION.test(step.run)) {
        problems.push(`job ${id} has an expression written into a script; use env`);
      }
    }
  }
  return problems;
}

/**
 * Checks the tap workflow against its safety rules.
 *
 * @param parsed - The workflow parsed as YAML.
 * @returns Each problem, in a sentence naming the job or the key; none when the workflow is sound.
 * The order is the rules': trigger, permissions and time limits, credential, the push job, needs,
 * what a run could be tricked into trusting.
 */
export function tapWorkflowProblems(parsed: unknown): string[] {
  return [
    ...triggerProblems(parsed),
    ...jobLimitProblems(parsed),
    ...credentialProblems(parsed),
    ...pushProblems(parsed),
    ...needsProblems(parsed),
    ...trustProblems(parsed)
  ];
}
