// The quick-start rules on made-up pages, reference texts and collaborators: a page that is right
// has no problem, and each rule broken is named with what to write, in a table for each rule. The
// reference texts are small examples of the real ones, and the collaborators answer for the CLI with
// a few words that stand for what it refuses

import { describe, expect, test } from 'bun:test';

import {
  missingPageProblems,
  QUICK_START_HEADINGS,
  type QuickStartCollaborators,
  quickStartProblems,
  type QuickStartReferences
} from './quick-start.ts';

// The path of the Prisma page
const PRISMA = 'manual/cli/quick-start-prisma.md';
// The path of the dbmate page, which adds a step and has no install
const DBMATE = 'manual/cli/quick-start-dbmate.md';

// A code fence, which a template literal cannot hold
const FENCE = '```';

// Puts lines in a code block, each line indented as the block is
function block(language: string, lines: string, indent = '') {
  const indented = lines.split('\n').map((line) => (line === '' ? '' : indent + line));
  return [`${indent}${FENCE}${language}`, ...indented, `${indent}${FENCE}`].join('\n');
}

// The review workflow of github-action.md, which a page's holds the lines of
const REVIEW_REFERENCE = `name: Bfloo

on: pull_request

jobs:
  review:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@abc # v1
        with:
          fetch-depth: 0

      - uses: bfloo-crew/bfloo@v0.1.0
        id: bfloo
        with:
          migrate: npx prisma migrate deploy
          install: npm ci`;

// The deploy workflow of gate.md: the job's `env:` and the step's own `env:` set an address
const DEPLOY_REFERENCE = `name: Deploy

on: push

jobs:
  deploy:
    runs-on: ubuntu-24.04
    env:
      PRODUCTION_DATABASE_URL: \${{ secrets.PRODUCTION_DATABASE_URL }}
    steps:
      - uses: actions/checkout@abc # v1

      - name: Gate
        run: >-
          bfloo gate --env production --deployed deployed-production
          --install 'npm ci' --migrate 'npx prisma migrate deploy'

      - name: Deploy
        run: ./deploy.sh
        env:
          DATABASE_URL: \${{ secrets.PRODUCTION_DATABASE_URL }}`;

// The reference pages: the examples, and the tool's command under its heading, with a block of
// another section that holds another command, and a workflow of another name that no page is held
// to
const REFERENCES: QuickStartReferences = {
  githubAction: `# The GitHub Action\n\n${block('yaml', REVIEW_REFERENCE)}\n`,
  gate: `# gate\n\n${block('yaml', 'name: Deploy accepting danger\njobs: {}')}\n\n${block('yaml', DEPLOY_REFERENCE)}\n`,
  migrateCommand: [
    '# Writing a migrate command',
    '### Prisma',
    block(
      'bash',
      "bfloo review --base main --install 'npm ci' --migrate 'npx prisma migrate deploy'"
    ),
    '### dbmate and golang-migrate',
    block('bash', "bfloo review --base main --migrate 'dbmate up'"),
    '### Rails',
    block('bash', "bfloo review --base main --migrate 'bin/rails db:migrate'")
  ].join('\n\n'),
  actionInputs: ['migrate', 'install', 'base']
};

// The CLI's answers, as words: an option no command has, and a migrate command a call left out
const COLLABORATORS: QuickStartCollaborators = {
  configProblems: (text) =>
    text.includes('unknown:') ? ['unknown is not a key of the config'] : [],
  callProblems: (command, args) => [
    ...(args.includes('--nope') ? [`bfloo ${command} has no option --nope`] : []),
    ...(args.some((arg) => arg === '--migrate' || arg.startsWith('--migrate='))
      ? []
      : ['--migrate is needed'])
  ],
  bookkeepingTables: ['_prisma_migrations', 'schema_migrations']
};

// The parts of a page, which a test replaces one of to break a rule
interface Parts {
  title: string;
  headings: readonly string[];
  config: string;
  bash: string;
  secret: string;
  tag: string;
  review: string;
  deploy: string;
  watch: string;
}

// The parts of a page that is right for Prisma. The line numbers in the sentences the tables expect
// are lines of the page these parts make, counted by hand: a line more here moves them
const PARTS: Parts = {
  title: 'Quick start with Prisma',
  headings: QUICK_START_HEADINGS,
  config: `databases:
  main:
    schemas: [public]

environments:
  production:
    connections:
      main:
        url: { env: PRODUCTION_DATABASE_URL }`,
  bash: `bfloo review --base main \\
  --install 'npm ci' --migrate 'npx prisma migrate deploy'`,
  secret: 'gh secret set PRODUCTION_DATABASE_URL',
  tag: `git fetch origin
git tag --no-sign deployed-production <commit>
git push origin deployed-production`,
  review: REVIEW_REFERENCE,
  deploy: DEPLOY_REFERENCE,
  watch: 'Prisma records what it applied in `_prisma_migrations`.'
};

// A page of those parts: each heading with its text, the workflows in a numbered list as the real
// ones are. Without a title, a page has none
function pageOf(parts: Parts) {
  const bodies: Record<string, string> = {
    'The config': block('yaml', parts.config),
    'Try it on your machine': block('bash', parts.bash),
    'Review every pull request': block('yaml', parts.review),
    'Gate the deploy': [
      `1. Create the secret:\n\n${block('bash', parts.secret, '   ')}`,
      `2. Make the tag:\n\n${block('bash', parts.tag, '   ')}`,
      `3. Add the job:\n\n${block('yaml', parts.deploy, '   ')}`
    ].join('\n\n'),
    'What to watch for': parts.watch
  };
  const sections = parts.headings.map(
    (heading) => `## ${heading}\n\n${bodies[heading] ?? 'Text.'}\n`
  );
  const title = parts.title === '' ? '' : `# ${parts.title}\n\n`;
  return `${title}Text.\n\n${sections.join('\n')}`;
}

// What the rules find on a page at a path, among the made-up references unless others are given
function problemsOf(
  page: string,
  path = PRISMA,
  references = REFERENCES,
  collaborators = COLLABORATORS
) {
  return quickStartProblems(new Map([[path, page]]), references, collaborators);
}

// The step the dbmate page adds to both workflows, with the blank line after it
const DBMATE_STEP = '      - name: Install dbmate\n        run: ./install-dbmate.sh\n\n';

// The first line of the step that runs the tool in the made-up review workflow
const ACTION_STEP = '      - uses: bfloo-crew/bfloo@v0.1.0';
// The first line of the step that runs the tool in the made-up deploy workflow
const GATE_STEP = '      - name: Gate';

// The parts of a page that is right for dbmate: no install, a step added to both workflows
const DBMATE_PARTS: Parts = {
  ...PARTS,
  title: 'Quick start with dbmate',
  bash: "bfloo review --base main --migrate 'dbmate up'",
  review: REVIEW_REFERENCE.replace(ACTION_STEP, DBMATE_STEP + ACTION_STEP)
    .replace('migrate: npx prisma migrate deploy', 'migrate: dbmate up')
    .replace('\n          install: npm ci', ''),
  deploy: DEPLOY_REFERENCE.replace(GATE_STEP, DBMATE_STEP + GATE_STEP).replace(
    "--install 'npm ci' --migrate 'npx prisma migrate deploy'",
    "--migrate 'dbmate up'"
  ),
  watch: 'dbmate records what it applied in `schema_migrations`.'
};

// The base page and the path of a row about the dbmate page
const ON_DBMATE = { base: DBMATE_PARTS, path: DBMATE };

// One page that is right in a way a table row writes, or that breaks one rule: the parts that
// differ from the base page's, where the page is, and the sentences the rules say of it
interface Row {
  name: string;
  parts: Partial<Parts>;
  problems: string[];
  path?: string;
  base?: Parts;
  references?: QuickStartReferences;
  collaborators?: QuickStartCollaborators;
}

// What the rules say of a row's page
function problemsOfRow({ parts, path, base = PARTS, references, collaborators }: Row) {
  return problemsOf(pageOf({ ...base, ...parts }), path, references, collaborators);
}

describe('quickStartProblems on a page that is right', () => {
  test.each<Row>([
    { name: 'a page for Prisma', parts: {}, problems: [] },
    {
      name: 'a page for dbmate, with its step and no install',
      parts: {},
      base: DBMATE_PARTS,
      path: DBMATE,
      problems: []
    },
    {
      name: 'a page whose commands write their options as --option=value, in double quotes',
      parts: {
        bash: 'bfloo review --base main --install="npm ci" --migrate=\'npx prisma migrate deploy\'',
        deploy: DEPLOY_REFERENCE.replace(
          "--install 'npm ci' --migrate 'npx prisma migrate deploy'",
          '--install="npm ci" --migrate=\'npx prisma migrate deploy\''
        )
      },
      problems: []
    },
    {
      name: 'a page with a yaml block that holds nothing',
      parts: { watch: `${PARTS.watch}\n\n${block('yaml', '# nothing yet')}` },
      problems: []
    }
  ])('accepts $name', (row) => {
    expect(problemsOfRow(row)).toEqual(row.problems);
  });
});

describe('quickStartProblems on a page for a tool the table lacks', () => {
  test('says to add the tool', () => {
    expect(problemsOf(pageOf(PARTS), 'manual/cli/quick-start-flyway.md')).toEqual([
      'manual/cli/quick-start-flyway.md is a quick start for "flyway", which QUICK_START_TOOLS of quick-start.ts does not list: add it, with its title, its heading in migrate-command.md, whether it has an install command, its bookkeeping table and the steps it adds'
    ]);
  });
});

describe('quickStartProblems on the headings of a page', () => {
  test.each<Row>([
    {
      name: 'a title of another tool',
      parts: { title: 'Quick start with Drizzle' },
      problems: [
        `${PRISMA}:1 is titled "Quick start with Drizzle": write "# Quick start with Prisma"`
      ]
    },
    {
      name: 'no title',
      parts: { title: '' },
      problems: [`${PRISMA} has no title: write "# Quick start with Prisma"`]
    },
    {
      name: 'a heading left out',
      parts: { headings: QUICK_START_HEADINGS.filter((heading) => heading !== 'See also') },
      problems: [`${PRISMA} has no "## See also" heading: write it, as the other quick starts do`]
    },
    {
      name: 'a heading nobody expects',
      parts: { headings: [...QUICK_START_HEADINGS, 'Extra'] },
      problems: [
        `${PRISMA}:102 has the heading "## Extra", which is not one of the page's: remove it`
      ]
    },
    {
      name: 'a heading written twice',
      parts: { headings: [...QUICK_START_HEADINGS, 'See also'] },
      problems: [`${PRISMA}:102 has the heading "## See also" a second time: remove it`]
    },
    {
      name: 'headings in another order',
      parts: { headings: [...QUICK_START_HEADINGS.slice(1), 'Before you start'] },
      problems: [
        `${PRISMA} has its "## " headings in another order: write them as Before you start, The config, Try it on your machine, Review every pull request, Gate the deploy, What to watch for, See also`
      ]
    }
  ])('says what to write for $name', (row) => {
    expect(problemsOfRow(row)).toEqual(row.problems);
  });
});

describe('quickStartProblems on the config of a page', () => {
  test.each<Row>([
    {
      name: 'a second config',
      parts: { watch: `${PARTS.watch}\n\n${block('yaml', PARTS.config)}` },
      problems: [`${PRISMA}:99 is a second config, and the page holds one: remove it`]
    },
    {
      name: 'a config with no environments',
      parts: { config: 'databases:\n  main:\n    schemas: [public]' },
      problems: [
        `${PRISMA} has no config: write a yaml block with the keys databases and environments`
      ]
    },
    {
      name: 'a yaml block that is not YAML',
      parts: { config: 'databases: [' },
      problems: [
        `${PRISMA}:12 is a yaml block that is not YAML: write it as YAML`,
        `${PRISMA} has no config: write a yaml block with the keys databases and environments`
      ]
    },
    {
      name: 'a config the CLI refuses',
      parts: { config: `${PARTS.config}\nunknown: 1` },
      problems: [
        `${PRISMA}:12 holds a config the CLI refuses (unknown is not a key of the config): write one it accepts`
      ]
    },
    {
      name: 'a gate on an environment the config lacks',
      parts: { config: PARTS.config.replace('production:', 'staging:') },
      problems: [
        `${PRISMA}:85 gates the environment "production", which the page's config does not have: write one of staging`
      ]
    }
  ])('says what to write for $name', (row) => {
    expect(problemsOfRow(row)).toEqual(row.problems);
  });
});

describe('quickStartProblems on the commands of a page', () => {
  test.each<Row>([
    {
      name: 'a quote never closed',
      parts: {
        bash: "bfloo review --base main --install 'npm ci' --migrate 'npx prisma migrate deploy"
      },
      problems: [`${PRISMA}:26 has a bfloo review command with a quote never closed: close it`]
    },
    {
      name: 'a call the CLI refuses',
      parts: { bash: `${PARTS.bash} --nope` },
      problems: [
        `${PRISMA}:26 has a bfloo review command the CLI refuses (bfloo review has no option --nope): write one it accepts`
      ]
    },
    {
      name: 'a call the CLI refuses, after a variable set for it',
      parts: { bash: `CI=1 ${PARTS.bash} --nope` },
      problems: [
        `${PRISMA}:26 has a bfloo review command the CLI refuses (bfloo review has no option --nope): write one it accepts`
      ]
    },
    {
      name: 'a call the CLI refuses, on the second line of its block',
      parts: { bash: `npm ci\n${PARTS.bash} --nope` },
      problems: [
        `${PRISMA}:27 has a bfloo review command the CLI refuses (bfloo review has no option --nope): write one it accepts`
      ]
    },
    {
      name: 'no review command in a bash block',
      parts: { bash: 'npm test' },
      problems: [
        `${PRISMA} has no bfloo review command in a bash block: write the command to try on a machine`
      ]
    },
    {
      name: 'no migrate command anywhere',
      parts: {
        bash: "bfloo review --base main --install 'npm ci'",
        review: REVIEW_REFERENCE.replace('          migrate: npx prisma migrate deploy\n', ''),
        deploy: DEPLOY_REFERENCE.replace(" --migrate 'npx prisma migrate deploy'", '')
      },
      problems: [
        `${PRISMA}:26 has a bfloo review command the CLI refuses (--migrate is needed): write one it accepts`,
        `${PRISMA}:83 has a bfloo gate command the CLI refuses (--migrate is needed): write one it accepts`,
        `${PRISMA} gives no migrate command anywhere: write it in the review, the Action and the gate`
      ]
    },
    {
      name: 'no install command anywhere',
      parts: {
        bash: "bfloo review --base main --migrate 'npx prisma migrate deploy'",
        review: REVIEW_REFERENCE.replace('\n          install: npm ci', ''),
        deploy: DEPLOY_REFERENCE.replace("--install 'npm ci' ", '')
      },
      problems: [
        `${PRISMA} gives no install command anywhere: write it in the review, the Action and the gate`
      ]
    },
    {
      name: 'an install command the Action is not given',
      parts: { review: REVIEW_REFERENCE.replace('\n          install: npm ci', '') },
      problems: [
        `${PRISMA}:33 gives the Action's step no install command: write 'npm ci', as ${PRISMA}:26 does`
      ]
    },
    {
      name: 'a migrate command the Action is not given',
      parts: {
        review: REVIEW_REFERENCE.replace('          migrate: npx prisma migrate deploy\n', '')
      },
      problems: [
        `${PRISMA}:33 gives the Action's step no migrate command: write 'npx prisma migrate deploy', as ${PRISMA}:26 does`
      ]
    },
    {
      name: 'a migrate command that is another in the Action',
      parts: {
        review: REVIEW_REFERENCE.replace(
          'migrate: npx prisma migrate deploy',
          'migrate: npx prisma migrate dev'
        )
      },
      problems: [
        `${PRISMA}:48 gives the Action's step the migrate command 'npx prisma migrate dev', which is 'npx prisma migrate deploy' in ${PRISMA}:26: write one command in the review, the Action and the gate`
      ]
    },
    {
      name: 'an install command that is another in the gate',
      parts: { deploy: DEPLOY_REFERENCE.replace("--install 'npm ci'", "--install 'yarn'") },
      problems: [
        `${PRISMA}:85 gives bfloo gate the install command 'yarn', which is 'npm ci' in ${PRISMA}:26: write one command in the review, the Action and the gate`
      ]
    },
    {
      name: 'an install command for a tool that has none, in the review',
      base: DBMATE_PARTS,
      path: DBMATE,
      parts: { bash: "bfloo review --base main --install 'npm ci' --migrate 'dbmate up'" },
      problems: [
        `${DBMATE}:26 gives bfloo review an install command, which this tool has none of: remove it`
      ]
    },
    {
      name: 'an install command for a tool that has none, in the Action',
      base: DBMATE_PARTS,
      path: DBMATE,
      parts: { review: `${DBMATE_PARTS.review}\n          install: npm ci` },
      problems: [
        `${DBMATE}:51 gives the Action's step an install command, which this tool has none of: remove it`
      ]
    },
    {
      name: 'a command that migrate-command.md does not show',
      parts: {
        bash: "bfloo review --base main --install 'npm ci' --migrate 'npx prisma migrate dev'",
        review: REVIEW_REFERENCE.replace('migrate deploy', 'migrate dev'),
        deploy: DEPLOY_REFERENCE.replace('migrate deploy', 'migrate dev')
      },
      problems: [
        `${PRISMA} writes --migrate 'npx prisma migrate dev', which no bash block under "### Prisma" of manual/cli/migrate-command.md has: write the command as that section does`
      ]
    },
    {
      name: 'a command that is only the start of the one migrate-command.md shows',
      parts: {
        bash: "bfloo review --base main --install 'npm ci' --migrate 'npx prisma migrate'",
        review: REVIEW_REFERENCE.replace('migrate deploy', 'migrate'),
        deploy: DEPLOY_REFERENCE.replace('migrate deploy', 'migrate')
      },
      problems: [
        `${PRISMA} writes --migrate 'npx prisma migrate', which no bash block under "### Prisma" of manual/cli/migrate-command.md has: write the command as that section does`
      ]
    },
    {
      name: 'a command that migrate-command.md shows only under the tools before and after',
      parts: {},
      references: {
        ...REFERENCES,
        migrateCommand: [
          '### Drizzle',
          block(
            'bash',
            "bfloo review --base main --install 'npm ci' --migrate 'npx prisma migrate deploy'"
          ),
          '### Prisma',
          block('bash', "bfloo review --base main --migrate 'npx prisma migrate dev'"),
          '### Rails',
          block(
            'bash',
            "bfloo review --base main --install 'npm ci' --migrate 'npx prisma migrate deploy'"
          )
        ].join('\n\n')
      },
      problems: [
        `${PRISMA} writes --migrate 'npx prisma migrate deploy', which no bash block under "### Prisma" of manual/cli/migrate-command.md has: write the command as that section does`,
        `${PRISMA} writes --install 'npm ci', which no bash block under "### Prisma" of manual/cli/migrate-command.md has: write the command as that section does`
      ]
    },
    {
      name: 'a tool that migrate-command.md has no section for',
      parts: {},
      references: { ...REFERENCES, migrateCommand: '# Writing a migrate command' },
      problems: [
        `manual/cli/migrate-command.md has no bash block under "### Prisma": write the tool's command there, as the page ${PRISMA} does`
      ]
    },
    {
      name: 'an address mode in the command',
      parts: {
        bash: "bfloo review --base main --install 'npm ci' --migrate 'sslmode=require npx prisma migrate deploy'",
        review: REVIEW_REFERENCE.replace('migrate: npx', 'migrate: sslmode=require npx'),
        deploy: DEPLOY_REFERENCE.replace("--migrate 'npx", "--migrate 'sslmode=require npx")
      },
      problems: [
        `${PRISMA} writes --migrate 'sslmode=require npx prisma migrate deploy', which no bash block under "### Prisma" of manual/cli/migrate-command.md has: write the command as that section does`,
        `${PRISMA} writes sslmode in its migrate command: the CLI gives the command the address with its own TLS mode, so write the command without it`
      ]
    }
  ])('says what to write for $name', (row) => {
    expect(problemsOfRow(row)).toEqual(row.problems);
  });
});

describe('quickStartProblems on the two examples of a page', () => {
  test.each<Row>([
    {
      name: 'no deploy workflow',
      parts: { deploy: 'name: Other\njobs: {}' },
      problems: [
        `${PRISMA} has no bfloo gate command in a workflow: write the deploy job's gate step`,
        `${PRISMA} has no workflow named "Deploy": write the deploy job, as gate.md does`
      ]
    },
    {
      name: 'a deploy workflow without the gate step',
      parts: {
        deploy: DEPLOY_REFERENCE.replace(/ {6}- name: Gate\n[^]*?\n\n/, '')
      },
      problems: [
        `${PRISMA} has no bfloo gate command in a workflow: write the deploy job's gate step`,
        `${PRISMA} lacks the line "      - name: Gate" of manual/cli/gate.md:21 in its deploy workflow example: write it where the reference has it`,
        `${PRISMA} lacks the line "        run: >-" of manual/cli/gate.md:22 in its deploy workflow example: write it where the reference has it`,
        `${PRISMA} lacks the line "          bfloo gate --env production --deployed deployed-production" of manual/cli/gate.md:23 in its deploy workflow example: write it where the reference has it`,
        `${PRISMA} lacks a blank line of manual/cli/gate.md:25 in its deploy workflow example: write it where the reference has it`
      ]
    },
    {
      name: 'no review workflow',
      parts: { review: 'name: Other\njobs: {}' },
      problems: [
        `${PRISMA} has no workflow named "Bfloo": write the review workflow, as github-action.md does`
      ]
    },
    {
      name: "a review workflow without the Action's step",
      parts: { review: REVIEW_REFERENCE.replace('bfloo-crew/bfloo@v0.1.0', 'other/action@v1') },
      problems: [
        `${PRISMA}:33 has no step that uses bfloo-crew/bfloo: write it, as github-action.md does`,
        `${PRISMA} lacks the line "      - uses: bfloo-crew/bfloo@v0.1.0" of manual/cli/github-action.md:16 in its review workflow example: write it where the reference has it`,
        `${PRISMA}:45 has the line "      - uses: other/action@v1" in its review workflow example, which manual/cli/github-action.md does not have: remove it, or change the reference too`
      ]
    },
    {
      name: 'a reference page that lost its example',
      parts: {},
      references: { ...REFERENCES, gate: '# gate' },
      problems: [
        `manual/cli/gate.md has no deploy workflow example to hold ${PRISMA} to: write it there`
      ]
    },
    {
      name: 'a line of the review example lost',
      parts: { review: REVIEW_REFERENCE.replace('          fetch-depth: 0\n', '') },
      problems: [
        `${PRISMA} lacks the line "          fetch-depth: 0" of manual/cli/github-action.md:14 in its review workflow example: write it where the reference has it`
      ]
    },
    {
      name: 'a comment of the deploy example changed',
      parts: { deploy: DEPLOY_REFERENCE.replace('abc # v1', 'abc # v2') },
      problems: [
        `${PRISMA} lacks the line "      - uses: actions/checkout@abc # v1" of manual/cli/gate.md:19 in its deploy workflow example: write it where the reference has it`,
        `${PRISMA}:81 has the line "      - uses: actions/checkout@abc # v2" in its deploy workflow example, which manual/cli/gate.md does not have: remove it, or change the reference too`
      ]
    },
    {
      name: "an option more on the gate's line of commands",
      parts: {
        deploy: DEPLOY_REFERENCE.replace(
          "--migrate 'npx prisma migrate deploy'",
          "--migrate 'npx prisma migrate deploy' --time-limit 1"
        )
      },
      problems: [
        `${PRISMA}:86 has the line "          --time-limit 1" in its deploy workflow example, which manual/cli/gate.md does not have: remove it, or change the reference too`
      ]
    },
    {
      name: 'an input action.yml lacks',
      parts: {
        review: REVIEW_REFERENCE.replace(
          'install: npm ci',
          'install: npm ci\n          cache: true'
        )
      },
      problems: [
        `${PRISMA}:50 gives the Action the input "cache", which action.yml does not have: write one of migrate, install, base`,
        `${PRISMA}:50 has the line "          cache: true" in its review workflow example, which manual/cli/github-action.md does not have: remove it, or change the reference too`
      ]
    },
    {
      name: 'a step added to the deploy job that the tool does not add',
      parts: {
        deploy: DEPLOY_REFERENCE.replace(
          '      - name: Deploy',
          '      - name: Sleep\n        run: sleep 1\n\n      - name: Deploy'
        )
      },
      problems: [
        `${PRISMA}:88 has the line "      - name: Sleep" in its deploy workflow example, which manual/cli/gate.md does not have: remove it, or change the reference too`,
        `${PRISMA}:89 has the line "        run: sleep 1" in its deploy workflow example, which manual/cli/gate.md does not have: remove it, or change the reference too`,
        `${PRISMA}:90 has a blank line in its deploy workflow example, which manual/cli/gate.md does not have: remove it, or change the reference too`
      ]
    },
    {
      name: 'an install option on a step that is not the gate',
      parts: { deploy: DEPLOY_REFERENCE.replace('./deploy.sh', "./deploy.sh --install 'npm ci'") },
      problems: [
        `${PRISMA} lacks the line "        run: ./deploy.sh" of manual/cli/gate.md:27 in its deploy workflow example: write it where the reference has it`,
        `${PRISMA}:89 has the line "        run: ./deploy.sh --install 'npm ci'" in its deploy workflow example, which manual/cli/gate.md does not have: remove it, or change the reference too`
      ]
    }
  ])('says what to write for $name', (row) => {
    expect(problemsOfRow(row)).toEqual(row.problems);
  });
});

describe('quickStartProblems on the steps a tool adds', () => {
  test.each<Row>([
    {
      ...ON_DBMATE,
      name: "the tool's step left out of the deploy job",
      parts: { deploy: DBMATE_PARTS.deploy.replace(DBMATE_STEP, '') },
      problems: [
        `${DBMATE}:72 has no step "Install dbmate" in its deploy workflow example: write it before the step that runs the tool`
      ]
    },
    {
      ...ON_DBMATE,
      name: "the tool's step left out of the review job",
      parts: { review: DBMATE_PARTS.review.replace(DBMATE_STEP, '') },
      problems: [
        `${DBMATE}:32 has no step "Install dbmate" in its review workflow example: write it before the step that runs the tool`
      ]
    },
    {
      ...ON_DBMATE,
      name: "the tool's step written twice",
      parts: { review: DBMATE_PARTS.review.replace(DBMATE_STEP, DBMATE_STEP + DBMATE_STEP) },
      problems: [
        `${DBMATE}:47 is a second step "Install dbmate" in the review workflow example: remove it`
      ]
    },
    {
      ...ON_DBMATE,
      name: "the tool's step after the step that runs the tool",
      parts: {
        deploy: DBMATE_PARTS.deploy
          .replace(DBMATE_STEP, '')
          .replace('      - name: Deploy', `${DBMATE_STEP}      - name: Deploy`)
      },
      problems: [
        `${DBMATE}:89 has the step "Install dbmate" after the step that runs the tool in the deploy workflow example: write it before that step`
      ]
    },
    {
      ...ON_DBMATE,
      name: "the tool's step with other lines in the deploy job",
      parts: { deploy: DBMATE_PARTS.deploy.replace('./install-dbmate.sh', './other.sh') },
      problems: [
        `${DBMATE} writes the step "Install dbmate" with other lines in one example than in the other: write the same lines in both`
      ]
    }
  ])('says what to write for $name', (row) => {
    expect(problemsOfRow(row)).toEqual(row.problems);
  });
});

describe('quickStartProblems on the names a person types', () => {
  test.each<Row>([
    {
      name: 'a tag made under another name than the gate reads',
      parts: {
        tag: PARTS.tag.replace(
          'git tag --no-sign deployed-production',
          'git tag --no-sign deployed-prod'
        )
      },
      problems: [
        `${PRISMA}:64 makes the tag "deployed-prod", but the gate's --deployed reads "deployed-production" at ${PRISMA}:85: write git tag --no-sign deployed-production <commit>`
      ]
    },
    {
      name: 'a second tag made, under another name than the gate reads',
      parts: { tag: `${PARTS.tag}\ngit tag --no-sign v2 <commit>` },
      problems: [
        `${PRISMA}:66 makes the tag "v2", but the gate's --deployed reads "deployed-production" at ${PRISMA}:86: write git tag --no-sign deployed-production <commit>`
      ]
    },
    {
      name: 'the tag made without --no-sign, which a git that signs every tag refuses',
      parts: { tag: PARTS.tag.replace('--no-sign ', '') },
      problems: [
        `${PRISMA}:64 makes the tag "deployed-production" without --no-sign, which stops where git signs every tag: write git tag --no-sign deployed-production <commit>`
      ]
    },
    {
      name: 'a gate with no --deployed, whose missing option is for the CLI to say',
      parts: { deploy: DEPLOY_REFERENCE.replace(' --deployed deployed-production', '') },
      problems: [
        `${PRISMA} lacks the line "          bfloo gate --env production --deployed deployed-production" of manual/cli/gate.md:23 in its deploy workflow example: write it where the reference has it`,
        `${PRISMA}:85 has the line "          bfloo gate --env production" in its deploy workflow example, which manual/cli/gate.md does not have: remove it, or change the reference too`
      ]
    },
    {
      name: 'a tag never made',
      parts: { tag: 'git push origin deployed-production' },
      problems: [
        `${PRISMA} never makes the tag "deployed-production" that the gate's --deployed reads at ${PRISMA}:83: write git tag --no-sign deployed-production <commit> in a bash block`
      ]
    },
    {
      name: 'a tag pushed under another name than the gate reads',
      parts: { tag: PARTS.tag.replace('push origin deployed-production', 'push origin v1') },
      problems: [
        `${PRISMA}:65 pushes the tag "v1", but the gate's --deployed reads "deployed-production" at ${PRISMA}:85: write git push origin deployed-production`
      ]
    },
    {
      name: 'a tag never pushed',
      parts: { tag: 'git tag --no-sign deployed-production <commit>' },
      problems: [
        `${PRISMA} never pushes the tag "deployed-production" that the gate's --deployed reads at ${PRISMA}:83: write git push origin deployed-production in a bash block`
      ]
    },
    {
      name: 'a secret the deploy workflow does not read',
      parts: { secret: 'gh secret set DATABASE_URL' },
      problems: [
        `${PRISMA}:57 sets the secret "DATABASE_URL", which the deploy workflow does not read as secrets.DATABASE_URL: write the name of one it reads, or read this one in its env:`
      ]
    },
    {
      name: 'a secret never set',
      parts: { secret: 'echo no secret' },
      problems: [
        `${PRISMA} has no gh secret set command in a bash block: write gh secret set NAME, with the name of a secret the deploy workflow reads`
      ]
    },
    {
      name: 'an address variable the deploy job does not set',
      parts: {
        config: PARTS.config.replace('{ env: PRODUCTION_DATABASE_URL }', '{ env: DB_URL }')
      },
      problems: [
        `${PRISMA}:20 reads the address of the environment "production" from DB_URL, which no env: of the deploy job sets: write "DB_URL: \${{ secrets.NAME }}" under the job's env:`
      ]
    },
    {
      name: 'an address variable whose name starts one of an earlier line',
      parts: {
        config: `${PARTS.config}
  staging:
    connections:
      main:
        url: { env: PRODUCTION }`
      },
      problems: [
        `${PRISMA}:24 reads the address of the environment "staging" from PRODUCTION, which no env: of the deploy job sets: write "PRODUCTION: \${{ secrets.NAME }}" under the job's env:`
      ]
    },
    {
      name: 'an address variable that only a step of the deploy job sets',
      parts: {
        config: PARTS.config.replace('{ env: PRODUCTION_DATABASE_URL }', '{ env: DATABASE_URL }')
      },
      problems: [
        `${PRISMA}:20 reads the address of the environment "production" from DATABASE_URL, which no env: of the deploy job sets: write "DATABASE_URL: \${{ secrets.NAME }}" under the job's env:`
      ]
    }
  ])('says what to write for $name', (row) => {
    expect(problemsOfRow(row)).toEqual(row.problems);
  });
});

describe("quickStartProblems on the tool's own table", () => {
  test.each<Row>([
    {
      name: 'a table the CLI does not leave out',
      parts: {},
      collaborators: { ...COLLABORATORS, bookkeepingTables: [] },
      problems: [
        `${PRISMA} names the table \`_prisma_migrations\`, which the CLI does not leave out: write the table it leaves out for this tool`
      ]
    },
    {
      name: 'a table named only in a code block',
      parts: { watch: block('text', '`_prisma_migrations`') },
      problems: [
        `${PRISMA} never names the tool's own table, \`_prisma_migrations\`, in a code span: write that the CLI leaves it out`
      ]
    },
    {
      name: 'a table the page does not name',
      parts: { watch: 'Prisma has a table.' },
      problems: [
        `${PRISMA} never names the tool's own table, \`_prisma_migrations\`, in a code span: write that the CLI leaves it out`
      ]
    }
  ])('says what to write for $name', (row) => {
    expect(problemsOfRow(row)).toEqual(row.problems);
  });
});

describe('missingPageProblems', () => {
  test('names the pages of the table that do not exist', () => {
    expect(missingPageProblems([PRISMA])).toEqual([
      'manual/cli/quick-start-drizzle.md is missing: write the quick start for Drizzle, in the shape of the other quick starts',
      'manual/cli/quick-start-dbmate.md is missing: write the quick start for dbmate, in the shape of the other quick starts'
    ]);
  });
});
