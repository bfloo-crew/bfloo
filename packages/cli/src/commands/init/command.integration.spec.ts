// `bfloo init` in folders on disk and real git repositories: the config written and read back,
// the .gitignore given its lines, every refusal leaving the folder as it was and said in the form
// asked for, a race lost to another init, the questions answered by a scripted `ask`, the guess's
// hard cases, and no value in any output

import { describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';

import { createRepo, git, gitEnvironment, tempFolder } from '@bfloo/test-harness';

import { CONFIG_DOCS } from '../../config/constants.ts';
import { render } from '../../output/terminal.ts';
import type { ExitCode } from '../../output/types.ts';
import { run } from '../../program/run.ts';
import type { Context } from '../../program/types.ts';
import { loadConfig } from '../../project/load.ts';
import { scriptedAsk } from '../../test/ask.fixtures.ts';
import { COMMANDS } from '../registry.ts';

// The question that asks which schemas to compare
const SCHEMAS_QUESTION = 'Which schemas should bfloo compare? (separate several with commas)';

// What the report says when the schemas were not asked: a starting point to check, as init never
// connects
const STARTING_POINT =
  'The schemas to compare, public, are a starting point, not read from your database (bfloo init never connects): check them in bfloo/config.yaml, and list every schema your migrations make';

// A password in a `.env`, which no output or file may ever hold
const SECRET = 'hunter2-secret';

// A PostgreSQL address with that password
const ADDRESS = `postgres://app:${SECRET}@localhost:5432/shop`;

// `bfloo init` with its arguments in a folder, as a person reads its outcome (no colour: the marks
// of paths, variables, commands and keys are the unit specs' to check); git runs with none
// of the developer's settings, the variables given beside them
async function init(
  args: readonly string[],
  cwd: string,
  context: { shell?: Record<string, string>; ask?: NonNullable<Context['ask']> } = {}
) {
  const outcome = await run(['init', ...args], COMMANDS, {
    cwd,
    shell: { ...gitEnvironment(), ...context.shell },
    ...(context.ask === undefined ? {} : { ask: context.ask })
  });
  return {
    exitCode: outcome.exitCode,
    stdout: render(outcome.stdout, 0),
    stderr: render(outcome.stderr, 0)
  };
}

// A repository in a folder of this name, whose files hold these texts, by their paths from its
// root (the folder's name gives the database's, so a name is given where it matters)
function repoNamed(name: string, files: Readonly<Record<string, string>>): string {
  // 1. An empty repository in a folder of this name
  const repo = createRepo(name);

  // 2. Its files
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(repo, path, '..'), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  return repo;
}

// A repository in a folder named `shop`, whose files hold these texts
function repoWith(files: Readonly<Record<string, string>>): string {
  return repoNamed('shop', files);
}

// Every file under a folder and its text, `.git` aside, to show a refusal changed nothing
function tree(folder: string, under = ''): Record<string, string> {
  return Object.fromEntries(
    readdirSync(join(folder, under))
      .filter((name) => name !== '.git')
      .flatMap((name) => {
        const path = join(under, name);
        return statSync(join(folder, path)).isDirectory()
          ? Object.entries(tree(folder, path))
          : [[path, readFileSync(join(folder, path), 'utf8')]];
      })
  );
}

// The config a project's folder holds, as `loadConfig` reads it back
function configIn(folder: string): unknown {
  const loaded = loadConfig(folder);
  return loaded.found === 'config' ? loaded.config : loaded;
}

// The config init writes for one connection, read from the files given, its one database named
// `shop` unless another name is given
function configReading(connection: object, files: string[], database = 'shop') {
  return {
    databases: { [database]: { schemas: ['public'] } },
    environments: {
      local: {
        connections: { [database]: connection },
        ...(files.length === 0 ? {} : { env_files: files })
      }
    }
  };
}

// A scripted `ask` that lets another init win the race: its config appears as "Write it?" is
// asked, after the schemas were answered
function askLosingTheRace(
  repo: string,
  scripted: ReturnType<typeof scriptedAsk>
): NonNullable<Context['ask']> {
  return (question) => {
    if (question.text === 'Write it?') {
      mkdirSync(join(repo, 'bfloo'));
      writeFileSync(join(repo, 'bfloo', 'config.yaml'), 'the other init\n');
    }
    return scripted.ask(question);
  };
}

// Each refusal as `--json` says it: the folder it starts from, the arguments, the exit code and
// the problem
const JSON_REFUSALS: {
  case: string;
  files: Record<string, string>;
  args: string[];
  exitCode: ExitCode;
  problem: object;
}[] = [
  {
    case: 'a project here',
    files: { 'bfloo/config.yaml': 'databases: {}\n' },
    args: [],
    exitCode: 1,
    problem: {
      kind: 'project_exists',
      message: `bfloo/config.yaml is here already. bfloo env shows what it reads, bfloo ping tests it; to add a database or an environment, edit it. ${CONFIG_DOCS}`,
      file: 'bfloo/config.yaml'
    }
  },
  {
    case: 'a --dir inside .git',
    files: {},
    args: ['--dir', '.git/hooks'],
    exitCode: 2,
    problem: {
      kind: 'invalid_option',
      message:
        "That folder is inside .git, git's own. Start the project in the repository's folder."
    }
  },
  {
    case: 'a project above',
    files: { 'bfloo/config.yaml': 'databases: {}\n', 'apps/api/package.json': '{}\n' },
    args: ['--dir', 'apps/api'],
    exitCode: 1,
    problem: {
      kind: 'inside_project',
      message:
        'This folder belongs to the Bfloo project here already (bfloo/config.yaml). bfloo ping works from here. A second project here would hide that one.',
      file: 'bfloo/config.yaml'
    }
  },
  {
    case: 'a bfloo that is a file',
    files: { bfloo: 'a file\n' },
    args: [],
    exitCode: 1,
    problem: {
      kind: 'write_failed',
      message: "Couldn't write bfloo/config.yaml: bfloo here isn't a folder."
    }
  },
  {
    case: 'a name that breaks the rule',
    files: {},
    args: ['--env', 'Prod'],
    exitCode: 2,
    problem: {
      kind: 'invalid_option',
      message:
        "--env 'Prod' isn't a name bfloo takes. A name is lowercase letters, digits, '-' and '_', starting with a letter."
    }
  }
];

describe('bfloo init', () => {
  test('writes the config from the address it finds, keeps the file out of git, and says so', async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });

    const ran = await init([], repo);

    expect(ran).toEqual({
      exitCode: 0,
      stdout: [
        'bfloo init · done, with a warning · wrote bfloo/config.yaml',
        '',
        `  ⚠ ${STARTING_POINT}`,
        '',
        '  database      shop',
        '  schemas       public',
        '  environment   local, reads DATABASE_URL from .env.local',
        '  ✓ .gitignore made, with .env.local',
        '',
        '  Next',
        '  1. bfloo env    where each variable comes from',
        '  2. bfloo ping   connect, read-only, and check it',
        ''
      ].join('\n'),
      stderr: ''
    });
    expect(configIn(repo)).toEqual(configReading({ url: { env: 'DATABASE_URL' } }, ['.env.local']));
    expect(readFileSync(join(repo, '.gitignore'), 'utf8')).toBe('.env.local\n');
  });

  test('writes the databases comment, and no schema file beside the config', async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });

    await init([], repo);

    const text = readFileSync(join(repo, 'bfloo', 'config.yaml'), 'utf8');

    expect(text).toContain(
      '# Each database, by a name you choose: each environment below says how to reach it.\ndatabases:\n  shop:\n    # The schemas bfloo review and bfloo gate compare: list every schema your migrations make.\n    schemas:\n      - public\n'
    );
    expect(readdirSync(join(repo, 'bfloo'))).toEqual(['config.yaml']);
  });

  test.each([
    { case: 'a folder named for a person', folder: 'My Shop', database: 'my-shop' },
    { case: 'a folder starting with digits', folder: '2024-api', database: 'api' },
    { case: 'a folder with nothing a name takes', folder: '123', database: 'app' }
  ])('names the database from $case', async ({ folder, database }) => {
    const repo = repoNamed(folder, { '.env.local': `DATABASE_URL=${ADDRESS}\n` });

    const ran = await init([], repo);

    expect(ran.exitCode).toBe(0);
    expect(ran.stdout).toContain(`  database      ${database}\n`);
    expect(configIn(repo)).toEqual(
      configReading({ url: { env: 'DATABASE_URL' } }, ['.env.local'], database)
    );
    expect(readFileSync(join(repo, 'bfloo', 'config.yaml'), 'utf8')).toContain(
      `databases:\n  ${database}:\n    # The schemas bfloo review and bfloo gate compare: list every schema your migrations make.\n    schemas:\n      - public\n`
    );
  });

  test("names the database from the project's folder, not the folder bfloo runs in", async () => {
    const repo = repoWith({ 'apps/web.client/.env': `DATABASE_URL=${ADDRESS}\n` });

    const ran = await init(['--dir', 'apps/web.client'], repo);

    expect(ran.exitCode).toBe(0);
    expect(ran.stdout).toContain('  database      web-client\n');
    expect(configIn(join(repo, 'apps', 'web.client'))).toEqual(
      configReading({ url: { env: 'DATABASE_URL' } }, ['.env'], 'web-client')
    );
  });

  test('names the database after the folder in a dry run and in its text too', async () => {
    const repo = repoNamed('My Shop', { '.env.local': `DATABASE_URL=${ADDRESS}\n` });

    const ran = await init(['--dry-run'], repo);

    expect(ran.stdout).toContain('  database      my-shop\n');
    expect(ran.stdout).toContain(
      '  │ databases:\n  │   my-shop:\n  │     # The schemas bfloo review and bfloo gate compare: list every schema your migrations make.\n  │     schemas:\n  │       - public\n'
    );
    expect(ran.stdout).toContain('  │       my-shop:\n  │         url: { env: DATABASE_URL }\n');
  });

  test("takes --db's name over the folder's", async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });

    const ran = await init(['--db', 'orders'], repo);

    expect(ran.stdout).toContain('  database      orders\n');
    expect(configIn(repo)).toEqual(
      configReading({ url: { env: 'DATABASE_URL' } }, ['.env.local'], 'orders')
    );
  });

  test('never holds a value in its output, its JSON or the config', async () => {
    const repo = repoWith({
      '.env.local': `DATABASE_URL=${ADDRESS}\nPOSTGRES_URL=mysql://a:${SECRET}@b/c\n`
    });

    const runs = [
      await init(['--dry-run'], repo),
      await init(['--json', '--dry-run'], repo),
      await init([], repo)
    ];

    expect(JSON.stringify(runs).includes(SECRET)).toBe(false);
    expect(readFileSync(join(repo, 'bfloo', 'config.yaml'), 'utf8').includes(SECRET)).toBe(false);
  });

  test('refuses a second run, leaving the folder as it was', async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });
    await init([], repo);
    const before = tree(repo);

    const ran = await init([], repo);

    expect(ran).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: [
        '✗ bfloo/config.yaml is here already',
        '',
        '  Next: bfloo env shows what it reads, bfloo ping tests it; to add a database or an environment, edit it.',
        `  ${CONFIG_DOCS}`,
        ''
      ].join('\n')
    });
    expect(tree(repo)).toEqual(before);
  });

  test('refuses a folder inside a project, naming it, writing nothing', async () => {
    const repo = repoWith({
      'bfloo/config.yaml': 'databases: {}\n',
      'apps/api/.env': `DATABASE_URL=${ADDRESS}\n`
    });
    const before = tree(repo);

    const ran = await init(['--dir', 'apps/api'], repo);

    expect(ran).toEqual({
      exitCode: 1,
      stdout: '',
      stderr: [
        '✗ This folder belongs to the Bfloo project here already',
        '',
        '  config   bfloo/config.yaml',
        '',
        '  Next: bfloo ping works from here. A second project here would hide that one.',
        ''
      ].join('\n')
    });
    expect(tree(repo)).toEqual(before);
  });

  test.each(JSON_REFUSALS)(
    'says $case as a --json problem, writing nothing',
    async ({ files, args, exitCode, problem }) => {
      const repo = repoWith(files);
      const before = tree(repo);

      const ran = await init(['--json', ...args], repo);

      expect({ ...ran, stdout: JSON.parse(ran.stdout) }).toEqual({
        exitCode,
        stdout: { problems: [problem] },
        stderr: ''
      });
      expect(tree(repo)).toEqual(before);
    }
  );

  test.each([
    {
      case: 'a name that breaks the rule',
      args: ['--db', 'My Shop'],
      said: [
        "✗ --db 'My Shop' isn't a name bfloo takes",
        '',
        "  rule   A name is lowercase letters, digits, '-' and '_', starting with a letter.",
        '',
        '  Next: bfloo init --help lists every option.',
        ''
      ].join('\n')
    },
    {
      case: 'a --dir with nothing there',
      args: ['--dir', '~/shop'],
      said: [
        "✗ --dir '~/shop' names no folder",
        '',
        "  hint   The shell didn't expand '~' here: write the folder's path in full.",
        '',
        '  Next: bfloo init --help lists every option.',
        ''
      ].join('\n')
    },
    {
      case: 'an empty --dir',
      args: ['--dir', ''],
      said: "✗ --dir needs a folder's path\n\n  Next: bfloo init --help lists every option.\n"
    },
    {
      case: 'an empty --env',
      args: ['--env', ''],
      said: [
        '✗ --env needs a name',
        '',
        "  rule   A name is lowercase letters, digits, '-' and '_', starting with a letter.",
        '',
        '  Next: bfloo init --help lists every option.',
        ''
      ].join('\n')
    },
    {
      case: 'a --dir inside .git',
      args: ['--dir', '.git/hooks'],
      said: [
        "✗ That folder is inside .git, git's own",
        '',
        "  Next: Start the project in the repository's folder.",
        ''
      ].join('\n')
    }
  ])('refuses $case as a wrong call on stderr, writing nothing', async ({ args, said }) => {
    const repo = repoWith({ '.env': `DATABASE_URL=${ADDRESS}\n` });
    const before = tree(repo);

    const ran = await init(args, repo);

    expect(ran).toEqual({ exitCode: 2, stdout: '', stderr: said });
    expect(tree(repo)).toEqual(before);
  });

  test('keeps the path mark of a --dir inside the quotes', async () => {
    const repo = repoWith({});

    const outcome = await run(['init', '--dir', '~/shop'], COMMANDS, {
      cwd: repo,
      shell: gitEnvironment()
    });

    // The folder is a path between plain quotes, so a terminal paints it and the text reads whole
    const spans = JSON.stringify(outcome.stderr);

    expect(spans).toContain(
      `{"text":" '","style":"heading"},{"text":"~/shop","style":"path"},{"text":"' names no folder"`
    );
  });

  test('writes nothing with --dry-run, git asked but nothing changed', async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });
    const before = tree(repo);

    const ran = await init(['--dry-run'], repo);

    expect(ran.exitCode).toBe(0);
    expect(ran.stdout).toStartWith('bfloo init · dry run · would write bfloo/config.yaml\n');
    expect(ran.stdout).toContain('  – Would add .env.local to .gitignore\n');
    expect(ran.stdout).toEndWith('\n  Nothing written (--dry-run).\n');
    expect(tree(repo)).toEqual(before);
  });

  test('gives the facts as JSON with --json', async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });

    const ran = await init(['--json'], repo);

    expect({ exitCode: ran.exitCode, json: JSON.parse(ran.stdout) }).toEqual({
      exitCode: 0,
      json: {
        project: repo,
        config: 'bfloo/config.yaml',
        written: true,
        engine: { name: 'postgresql' },
        database: 'shop',
        schemas: { names: ['public'], source: 'starting_point' },
        environment: 'local',
        connection: {
          found: 'files',
          variables: ['DATABASE_URL'],
          files: ['.env.local'],
          also_set: [],
          alternatives: [],
          passed_over: [],
          unreadable: [],
          elsewhere: []
        },
        git: {
          status: 'repository',
          files: [{ file: '.env.local', status: 'added' }],
          config_ignored_by: null
        },
        next: ['bfloo env', 'bfloo ping']
      }
    });
  });

  test('takes the likeliest of several addresses without asking, and names the others', async () => {
    const repo = repoWith({
      '.env.local': 'DATABASE_URL=postgres://app@localhost/shop\n',
      '.env': 'POSTGRES_URL=postgres://app@db.example.com/shop\n'
    });

    const ran = await init([], repo);

    expect(ran.stdout).toContain(
      '  environment   local, reads DATABASE_URL from .env.local\n  • Also found POSTGRES_URL in .env, not used: edit the connection in bfloo/config.yaml to use it\n'
    );
  });

  test('asks which address, then writes the one chosen once confirmed', async () => {
    const repo = repoWith({
      '.env.local': 'DATABASE_URL=postgres://app@localhost/shop\n',
      '.env': 'POSTGRES_URL=postgres://app@db.example.com/shop\n'
    });
    const scripted = scriptedAsk('2', '', 'y');

    const ran = await init([], repo, { ask: scripted.ask });

    expect(ran).toEqual({
      exitCode: 0,
      stdout: [
        'bfloo init · done · wrote bfloo/config.yaml',
        '',
        '  ✓ .gitignore made, with .env',
        '',
        '  Next',
        '  1. bfloo env    where each variable comes from',
        '  2. bfloo ping   connect, read-only, and check it',
        ''
      ].join('\n'),
      stderr: ''
    });
    expect(configIn(repo)).toEqual(configReading({ url: { env: 'POSTGRES_URL' } }, ['.env']));
  });

  test('asks the variable when none is found, and writes the one given', async () => {
    const repo = repoWith({ '.env': 'NODE_ENV=development\n' });

    const ran = await init([], repo, { ask: scriptedAsk('SHOP_DATABASE_URL', '', 'y').ask });

    expect(ran.exitCode).toBe(0);
    expect(configIn(repo)).toEqual(configReading({ url: { env: 'SHOP_DATABASE_URL' } }, ['.env']));
  });

  test.each([
    { case: '--yes', args: ['--yes'] },
    { case: '--json', args: ['--json'] }
  ])('asks nothing with $case, though a person could answer', async ({ args }) => {
    const repo = repoWith({
      '.env.local': 'DATABASE_URL=postgres://app@localhost/shop\n',
      '.env': 'POSTGRES_URL=postgres://app@db.example.com/shop\n'
    });
    const scripted = scriptedAsk();

    const ran = await init(args, repo, { ask: scripted.ask });

    expect({ exitCode: ran.exitCode, asked: scripted.questions() }).toEqual({
      exitCode: 0,
      asked: []
    });
  });

  test('asks no "Write it?" in a dry run, only which address and which schemas', async () => {
    const repo = repoWith({
      '.env.local': 'DATABASE_URL=postgres://app@localhost/shop\n',
      '.env': 'POSTGRES_URL=postgres://app@db.example.com/shop\n'
    });
    const scripted = scriptedAsk('1', '');

    await init(['--dry-run'], repo, { ask: scripted.ask });

    expect(scripted.questions().map(({ text }) => text)).toEqual([
      'Several addresses found: which should bfloo read?',
      SCHEMAS_QUESTION
    ]);
  });

  test('asks which schemas to compare, offering public, and writes the list typed exactly', async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });
    const scripted = scriptedAsk('public, App, a"b, my.schema x', 'y');

    const ran = await init([], repo, { ask: scripted.ask });

    expect(ran.exitCode).toBe(0);
    expect(scripted.questions().map(({ text }) => text)).toEqual([SCHEMAS_QUESTION, 'Write it?']);
    expect(ran.stdout).not.toContain('starting point');
    expect(configIn(repo)).toEqual({
      ...configReading({ url: { env: 'DATABASE_URL' } }, ['.env.local']),
      databases: { shop: { schemas: ['public', 'App', 'a"b', 'my.schema x'] } }
    });
  });

  test('asks the schemas again for a name the config refuses, an empty one or a repeat', async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });
    const scripted = scriptedAsk('public, pg_catalog', 'public,, app', 'app, app', 'app', 'y');

    const ran = await init([], repo, { ask: scripted.ask });

    expect(ran.exitCode).toBe(0);
    expect(scripted.shown()).toContain("✗ 'pg_catalog' can't be listed:");
    expect(scripted.shown()).toContain("✗ A schema's name can't be empty");
    expect(scripted.shown()).toContain("✗ 'app' is listed twice: list each schema once.");
    expect(configIn(repo)).toMatchObject({ databases: { shop: { schemas: ['app'] } } });
  });

  test('asks nothing about the schemas with --yes, and says the list is a starting point', async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });

    const ran = await init(['--yes'], repo);

    expect(ran.exitCode).toBe(0);
    expect(ran.stdout).toContain('bfloo init · done, with a warning · wrote bfloo/config.yaml');
    expect(ran.stdout).toContain(STARTING_POINT);
    expect(configIn(repo)).toMatchObject({ databases: { shop: { schemas: ['public'] } } });
  });

  test.each([
    { case: '--yes', args: ['--yes'] },
    { case: '--json', args: ['--json'] },
    { case: 'no terminal', args: [] }
  ])('writes schemas: [public] for $case, never asking', async ({ args }) => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });

    const ran = await init(args, repo);

    expect(ran.exitCode).toBe(0);
    expect(readFileSync(join(repo, 'bfloo', 'config.yaml'), 'utf8')).toContain(
      '    schemas:\n      - public\n'
    );
  });

  test('says in its JSON that the schemas were asked, or are a starting point', async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });

    const dry = JSON.parse((await init(['--json', '--dry-run'], repo)).stdout);

    expect(dry.schemas).toEqual({ names: ['public'], source: 'starting_point' });
  });

  test.each([
    { case: 'the person says no', lines: ['', 'n'], said: '– Nothing written: you answered no\n' },
    { case: 'the input ends', lines: [], said: '– Nothing written: no answer came\n' }
  ])('writes nothing when $case', async ({ lines, said }) => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });
    const before = tree(repo);

    const ran = await init([], repo, { ask: scriptedAsk(...lines).ask });

    expect(ran).toEqual({ exitCode: 1, stdout: '', stderr: said });
    expect(tree(repo)).toEqual(before);
  });

  test('loses a race to another init with exit code 1, the other config whole', async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });
    const ask = askLosingTheRace(repo, scriptedAsk('', 'y'));

    const ran = await init([], repo, { ask });

    expect(ran.exitCode).toBe(1);
    expect(ran.stderr).toStartWith('✗ bfloo/config.yaml is here already\n');
    expect(readFileSync(join(repo, 'bfloo', 'config.yaml'), 'utf8')).toBe('the other init\n');
    expect(existsSync(join(repo, '.gitignore'))).toBe(false);
  });

  test('leaves the .gitignore alone for a committed .env, saying what to do', async () => {
    const repo = repoWith({ '.env': `DATABASE_URL=${ADDRESS}\n` });
    git(repo, 'add', '.env');

    const ran = await init([], repo);

    expect(ran.stdout).toContain(
      "  ⚠ .env is committed to git: if it holds a password, move DATABASE_URL to .env.local, list .env.local in env_files, keep it out of git, and rotate the password, as git's history keeps it\n"
    );
    expect(existsSync(join(repo, '.gitignore'))).toBe(false);
  });

  test('lists .env.local, kept out of git, when nothing is found and .env is committed', async () => {
    const repo = repoWith({ '.env': 'NEXT_PUBLIC_API=https://api.example.com\n' });
    git(repo, 'add', '.env');

    const ran = await init([], repo);

    expect(ran.stdout).toContain(
      '  • .env is committed to git, so the address goes in .env.local\n'
    );
    expect(configIn(repo)).toEqual(configReading({ url: { env: 'DATABASE_URL' } }, ['.env.local']));
    expect(readFileSync(join(repo, '.gitignore'), 'utf8')).toBe('.env.local\n');
  });

  test('leaves the .gitignore alone with --no-gitignore, saying what to add', async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n` });

    const ran = await init(['--no-gitignore'], repo);

    expect(ran.stdout).toContain(
      '  ⚠ Left .gitignore alone (--no-gitignore): add .env.local to it\n'
    );
    expect(existsSync(join(repo, '.gitignore'))).toBe(false);
  });

  test('ends with exit code 1 when the .gitignore can take no line, the config kept', async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n`, 'mine.txt': 'dist\n' });
    symlinkSync(join(repo, 'mine.txt'), join(repo, '.gitignore'));

    const ran = await init([], repo);

    expect(ran.exitCode).toBe(1);
    expect(ran.stdout).toContain(
      "  ✗ Couldn't keep .env.local out of git: .gitignore is a symbolic link, which git doesn't read. Add it to .gitignore yourself before you commit.\n"
    );
    expect(existsSync(join(repo, 'bfloo', 'config.yaml'))).toBe(true);
  });

  test.each([
    { case: 'ends with exit code 1', args: [], exitCode: 1 },
    { case: 'ends with exit code 0 with --no-gitignore', args: ['--no-gitignore'], exitCode: 0 }
  ])("$case when git can't answer, the config kept", async ({ args, exitCode }) => {
    const folder = tempFolder();
    writeFileSync(join(folder, '.git'), 'gitdir: /nowhere/at/all\n');
    writeFileSync(join(folder, '.env.local'), `DATABASE_URL=${ADDRESS}\n`);

    const ran = await init(args, folder);

    expect(ran.exitCode).toBe(exitCode);
    expect(existsSync(join(folder, 'bfloo', 'config.yaml'))).toBe(true);
  });

  test('says where to set the address when none is found, and lists that file', async () => {
    const repo = repoWith({ '.env': 'NODE_ENV=development\n' });

    const ran = await init([], repo);

    expect(ran.stdout).toContain(
      '  Next\n  1. Add DATABASE_URL to .env:\n     DATABASE_URL=postgres://user:password@localhost:5432/database\n'
    );
    expect(configIn(repo)).toEqual(configReading({ url: { env: 'DATABASE_URL' } }, ['.env']));
  });

  test.each([
    { case: 'an unquoted # cut its password', value: 'postgres://app:pa#ss@localhost/shop' },
    { case: 'a % that is no escape is in its role', value: 'postgres://us%er:pw@localhost/shop' }
  ])("guesses a PostgreSQL address bfloo can't read whole, as $case", async ({ value }) => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${value}\n` });

    const ran = await init([], repo);

    expect(ran.exitCode).toBe(0);
    expect(configIn(repo)).toEqual(configReading({ url: { env: 'DATABASE_URL' } }, ['.env.local']));
  });

  test("points at a monorepo's root .env when the project's folder sets no address", async () => {
    const repo = repoWith({ '.env': `DATABASE_URL=${ADDRESS}\n`, 'apps/api/package.json': '{}\n' });

    const ran = await init(['--dir', 'apps/api'], repo);

    expect(ran.stdout).toContain(
      '  • ../../.env sets DATABASE_URL: list it in env_files if bfloo should read it\n'
    );
  });

  test('warns when git keeps the config itself out, as a rule matching it does', async () => {
    const repo = repoWith({ '.env.local': `DATABASE_URL=${ADDRESS}\n`, '.gitignore': '*.yaml\n' });

    const ran = await init([], repo);

    expect(ran.stdout).toContain(
      "  ⚠ git keeps bfloo/config.yaml out, by *.yaml (.gitignore): it won't be committed\n"
    );
  });
});
