// The manual's quick-start pages (manual/cli/quick-start-<tool>.md) held to what is true: the
// headings every page has, a config the CLI accepts, commands its options accept, one migrate and
// install command in all three places a page writes it, the Action's inputs, the two example
// workflows as the reference pages write them, the names a person types (the tag, the secret and
// the variables of the address), and the tool's bookkeeping table. The pages, the reference pages
// and the CLI's own checks are read or built by the caller (this package does not depend on the
// CLI's), so a spec can hand these functions ones that are wrong

import { parse } from 'yaml';

/** What the rules know of one tool a quick-start page is written for. */
export interface QuickStartTool {
  /** The tool's name as the page's title writes it: `Quick start with <title>`. */
  title: string;
  /** The text of the tool's `### ` heading in migrate-command.md, where its command is shown. */
  heading: string;
  /** Whether the tool's command is run with `--install`: one that is not needs no install step. */
  hasInstall: boolean;
  /** The table the tool keeps its record of applied migrations in, which the CLI leaves out. */
  bookkeeping: string;
  /**
   * The names of the steps the page adds to both workflows beyond the reference examples, each from
   * its `- name:` line to the next step: once in each workflow, before the step that runs the tool
   * (the Action's, the gate's), the same lines in both.
   */
  steps: readonly string[];
}

/** The tools that have a quick-start page, by the part of the page's file name after `quick-start-`. */
export const QUICK_START_TOOLS: Readonly<Record<string, QuickStartTool>> = {
  drizzle: {
    title: 'Drizzle',
    heading: 'Drizzle',
    hasInstall: true,
    bookkeeping: '__drizzle_migrations',
    steps: []
  },
  prisma: {
    title: 'Prisma',
    heading: 'Prisma',
    hasInstall: true,
    bookkeeping: '_prisma_migrations',
    steps: []
  },
  dbmate: {
    title: 'dbmate',
    heading: 'dbmate and golang-migrate',
    hasInstall: false,
    bookkeeping: 'schema_migrations',
    steps: ['Install dbmate']
  }
};

/** The `## ` headings every quick-start page has, in order. */
export const QUICK_START_HEADINGS = [
  'Before you start',
  'The config',
  'Try it on your machine',
  'Review every pull request',
  'Gate the deploy',
  'What to watch for',
  'See also'
] as const;

/** The paths of the reference pages the examples are held to, from the repository's root. */
export const REFERENCE_PATHS = {
  githubAction: 'manual/cli/github-action.md',
  gate: 'manual/cli/gate.md',
  migrateCommand: 'manual/cli/migrate-command.md'
} as const;

/** The texts the page's examples are held to. */
export interface QuickStartReferences {
  /** The text of github-action.md, whose first workflow named `Bfloo` is the review example. */
  githubAction: string;
  /** The text of gate.md, whose first workflow named `Deploy` is the deploy example. */
  gate: string;
  /** The text of migrate-command.md, where each tool's command is shown under its heading. */
  migrateCommand: string;
  /** The names of the inputs of action.yml. */
  actionInputs: readonly string[];
}

/** What the rules need from the CLI, which the caller builds from its code. */
export interface QuickStartCollaborators {
  /**
   * Reads a config's text as the CLI does.
   *
   * @param text - The config block's text.
   * @returns One sentence for each problem the CLI finds; none when it accepts the config.
   */
  configProblems: (text: string) => string[];
  /**
   * Reads a call of `bfloo review` or `bfloo gate` as the CLI does.
   *
   * @param command - The command called.
   * @param args - The call's words after `bfloo <command>`.
   * @returns One sentence for each thing wrong: a refusal of the call and each required option
   *   left out; none when the call is right.
   */
  callProblems: (command: 'review' | 'gate', args: readonly string[]) => string[];
  /** The names of the tables the CLI leaves out of every comparison as a tool's own. */
  bookkeepingTables: readonly string[];
}

// One fenced code block of a page: its language, the number of its first line of code, its lines
// without the indentation of its fence (a block in a numbered list sits indented) and their text
interface Block {
  language: string;
  start: number;
  lines: string[];
  text: string;
}

// One heading of a page outside the code blocks: its level, its text and its line
interface Heading {
  level: number;
  text: string;
  line: number;
}

// A `bfloo review` or `bfloo gate` command of a page, with the words after its name, whether a
// quote in them is never closed, the place it is written, as `path:line`, and whether that is a
// bash block or a workflow
interface Call {
  command: 'review' | 'gate';
  args: string[];
  unclosed: boolean;
  where: string;
  source: 'bash' | 'workflow';
}

// A `yaml` block with what it parses to
interface YamlBlock {
  block: Block;
  value: Record<string, unknown>;
}

// One of a page's two example workflows, by the kind of workflow it is
interface Example {
  block: Block;
  kind: 'review' | 'deploy';
}

// A line of an example, with its number in its file
interface Numbered {
  number: number;
  text: string;
}

// One step of a workflow example: the lines it spans (the end is exclusive) and its name
interface StepSpan {
  start: number;
  end: number;
  name: string | undefined;
}

// The migrate or install value one place gives, and the place: a bash command, a workflow's
// command or the Action's step
interface Sighting {
  where: string;
  what: string;
  value: string | undefined;
  source: Call['source'] | 'action';
}

// The step of a workflow that uses the repository's Action: its `with:` and where its keys are
interface ActionStep {
  with: Record<string, unknown>;
  lineOf: (key: string) => string;
}

// A name a person types in a bash block of a page, and where
interface Typed {
  name: string;
  where: string;
}

// The Action's name in a step's `uses:`
const OWN_ACTION = 'bfloo-crew/bfloo@';

// A fence of a code block, with its indentation and its language
const FENCE = /^([ \t]*)```[ \t]*(\S*)/;

// A command of ours at the start of a line, after the variables set for it (`NAME=value `)
const OUR_COMMAND = /^\s*(?:\w+=\S*\s+)*bfloo\s+(review|gate)(?=\s|$)(.*)$/;

// A quoted text of a command line, closed
const CLOSED_QUOTE = /'[^']*'|"[^"]*"/g;

// A word of a command line: quoted texts and other characters, a quote never closed taking the
// rest of the line
const WORD = /(?:'[^']*'?|"[^"]*"?|[^\s'"])+/g;

// An install or migrate option in a line of the gate's command, with its value and what follows
const OWN_COMMAND_OPTIONS = /--(?:install|migrate)(?:=|\s+)(?:'[^']*'|"[^"]*"|\S+)\s*/g;

// The step that runs the tool in each example, by a line of it
const RUNS_THE_TOOL = { review: /\buses:\s*bfloo-crew\/bfloo@/, deploy: /\bbfloo gate\b/ };

// What each example is held to: the reference page it is in, and the name of its workflow there
const EXAMPLE_REFERENCES = {
  review: { key: 'githubAction', name: 'Bfloo' },
  deploy: { key: 'gate', name: 'Deploy' }
} as const;

// The commands that make the tag the gate reads as `--deployed`, and what to write for each
const TAG_COMMANDS = [
  {
    pattern: /^\s*git\s+tag\s+(?:--no-sign\s+)?(\S+)\s+\S+/,
    verb: 'makes',
    write: 'git tag --no-sign NAME <commit>'
  },
  { pattern: /^\s*git\s+push\s+origin\s+(\S+)\s*$/, verb: 'pushes', write: 'git push origin NAME' }
] as const;

// A tag made without `--no-sign` (as of 2026-12-23): where git is set to sign every tag
// (`tag.gpgSign`), it asks for a message and stops with `fatal: no tag message?`
const TAG_MAYBE_SIGNED = /^\s*git\s+tag\s+(?!--no-sign\s)(\S+)/;

// Whether a value is an object with keys, so its fields can be read
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A page's code blocks, its headings and its prose, which is every line outside the blocks. A block
// ends at a bare fence; one never closed runs to the end
function scan(text: string): { blocks: Block[]; headings: Heading[]; prose: string } {
  const blocks: Block[] = [];
  const headings: Heading[] = [];
  const prose: string[] = [];
  let open: Block | undefined;
  let indent = '';

  // Closes the open block
  const close = () => {
    if (open === undefined) return;
    blocks.push({ ...open, text: open.lines.join('\n') });
    open = undefined;
  };

  for (const [index, line] of text.split('\n').entries()) {
    const [, before = '', language] = FENCE.exec(line) ?? [];

    // 1. Inside a block: a bare fence ends it, any other line is its code, less its indentation
    if (open !== undefined) {
      if (language === '') close();
      else open.lines.push(line.startsWith(indent) ? line.slice(indent.length) : line);
      continue;
    }

    // 2. Outside: a fence opens a block, any other line is prose, and a `#` line is a heading
    if (language !== undefined) {
      open = { language, start: index + 2, lines: [], text: '' };
      indent = before;
      continue;
    }
    prose.push(line);
    const [, hashes, title] = /^(#{1,6})[ \t]+(.*?)[ \t]*$/.exec(line) ?? [];
    if (hashes !== undefined && title !== undefined) {
      headings.push({ level: hashes.length, text: title, line: index + 1 });
    }
  }
  close();
  return { blocks, headings, prose: prose.join('\n') };
}

// The `yaml` blocks of a page that parse to a mapping, and a sentence for each that is not YAML
function yamlBlocksOf(path: string, blocks: readonly Block[]) {
  const found: YamlBlock[] = [];
  const problems: string[] = [];
  for (const block of blocks.filter(({ language }) => language === 'yaml')) {
    try {
      const value: unknown = parse(block.text);
      if (isRecord(value)) found.push({ block, value });
    } catch {
      problems.push(`${path}:${block.start} is a yaml block that is not YAML: write it as YAML`);
    }
  }
  return { found, problems };
}

// A command line's words: a quoted text is one word with its quotes taken off, else whitespace
// splits. A quote never closed takes the rest of the line, and is said
function wordsOf(text: string): { args: string[]; unclosed: boolean } {
  const args = (text.match(WORD) ?? []).map((word) =>
    word.replace(
      /'([^']*)'?|"([^"]*)"?/g,
      (_, single?: string, double?: string) => single ?? double ?? ''
    )
  );
  return { args, unclosed: /['"]/.test(text.replace(CLOSED_QUOTE, '')) };
}

// The `bfloo review` and `bfloo gate` commands in a text, each with the index of its first line in
// the text (the lines of a command ending with a backslash are joined first). A command stands on a
// line of its own: what follows it to the line's end is its words
function commandsIn(text: string) {
  const found: { command: 'review' | 'gate'; args: string[]; unclosed: boolean; index: number }[] =
    [];
  const lines = text.split('\n');
  let joined = '';
  let first: number | undefined;
  for (const [index, line] of lines.entries()) {
    // 1. A line ending with a backslash goes on to the next
    first ??= index;
    if (line.trimEnd().endsWith('\\') && index < lines.length - 1) {
      joined += `${line.trimEnd().slice(0, -1)} `;
      continue;
    }

    // 2. The logical line: a command of ours, with its words
    const [, command, rest = ''] = OUR_COMMAND.exec(joined + line) ?? [];
    if (command === 'review' || command === 'gate') {
      found.push({ command, ...wordsOf(rest), index: first });
    }
    joined = '';
    first = undefined;
  }
  return found;
}

// The jobs of the workflow a parsed block holds
function jobsOf(workflow: Record<string, unknown>): Record<string, unknown>[] {
  return isRecord(workflow.jobs) ? Object.values(workflow.jobs).filter(isRecord) : [];
}

// The steps of a job
function stepsOfJob(job: Record<string, unknown>): Record<string, unknown>[] {
  return Array.isArray(job.steps) ? job.steps.filter(isRecord) : [];
}

// The steps of the workflow a parsed block holds, in order
function stepsOf(workflow: Record<string, unknown>) {
  return jobsOf(workflow).flatMap(stepsOfJob);
}

// The number of the first line of a block that holds a text, as a number in the page; the block's
// first line when none does
function lineWith(block: Block, text: string): number {
  const index = block.lines.findIndex((line) => line.includes(text));
  return block.start + Math.max(index, 0);
}

// The commands a page writes: those of its bash blocks, and those in the `run:` of its workflows
function callsOf(path: string, blocks: readonly Block[], workflows: readonly YamlBlock[]): Call[] {
  const calls: Call[] = [];

  // 1. The bash blocks' commands, each at its own line
  for (const block of blocks.filter(({ language }) => language === 'bash')) {
    for (const { index, ...call } of commandsIn(block.text)) {
      calls.push({ ...call, where: `${path}:${block.start + index}`, source: 'bash' });
    }
  }

  // 2. The workflows' commands, each at the first line of its block that names the command, as the
  // parsed `run:` has no line numbers
  for (const { block, value } of workflows) {
    for (const step of stepsOf(value)) {
      if (typeof step.run !== 'string') continue;
      for (const { command, args, unclosed } of commandsIn(step.run)) {
        const where = `${path}:${lineWith(block, `bfloo ${command}`)}`;
        calls.push({ command, args, unclosed, where, source: 'workflow' });
      }
    }
  }
  return calls;
}

// An option's value in a call's words: `--name value` or `--name=value`
function optionOf(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(`--${name}`);
  if (index !== -1) return args[index + 1];
  return args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
}

// The section of a page under a heading of level three: its blocks, up to the next heading of
// level three or less
function sectionBlocks(page: string, heading: string): Block[] {
  const { blocks, headings } = scan(page);
  const from = headings.find(({ level, text }) => level === 3 && text === heading);
  if (from === undefined) return [];
  const to = headings.find(({ level, line }) => level <= 3 && line > from.line)?.line ?? Infinity;
  return blocks.filter(({ start }) => start > from.line && start < to);
}

// The headings a page must have, said as sentences: the title and the second-level headings
function headingProblems(path: string, tool: QuickStartTool, headings: readonly Heading[]) {
  const problems: string[] = [];

  // 1. The title, which is the first: that a page has one only is a rule of every manual page
  const title = `Quick start with ${tool.title}`;
  const first = headings.find(({ level }) => level === 1);
  if (first === undefined) problems.push(`${path} has no title: write "# ${title}"`);
  else if (first.text !== title) {
    problems.push(`${path}:${first.line} is titled "${first.text}": write "# ${title}"`);
  }

  // 2. The second-level headings: each missing, surplus or repeated one is said
  const actual = headings.filter(({ level }) => level === 2);
  const names = actual.map(({ text }) => text);
  const expected: readonly string[] = QUICK_START_HEADINGS;
  for (const name of expected.filter((heading) => !names.includes(heading))) {
    problems.push(`${path} has no "## ${name}" heading: write it, as the other quick starts do`);
  }
  for (const [index, { text, line }] of actual.entries()) {
    if (!expected.includes(text)) {
      problems.push(
        `${path}:${line} has the heading "## ${text}", which is not one of the page's: remove it`
      );
    } else if (names.indexOf(text) !== index) {
      problems.push(`${path}:${line} has the heading "## ${text}" a second time: remove it`);
    }
  }

  // 3. The order, only when nothing above is wrong, so that one fault is not said twice
  const inOrder = expected.filter((name) => names.includes(name));
  if (problems.length === 0 && names.join('\n') !== inOrder.join('\n')) {
    problems.push(
      `${path} has its "## " headings in another order: write them as ${expected.join(', ')}`
    );
  }
  return problems;
}

// The config block of a page, and what is wrong with it and with the environments the gate names
function configProblems(
  path: string,
  configs: readonly YamlBlock[],
  gates: readonly Call[],
  collaborators: QuickStartCollaborators
) {
  // 1. One config block, read as the CLI reads a config
  const [config, ...more] = configs;
  if (config === undefined) {
    return [`${path} has no config: write a yaml block with the keys databases and environments`];
  }
  const problems = more.map(
    ({ block }) => `${path}:${block.start} is a second config, and the page holds one: remove it`
  );
  for (const problem of collaborators.configProblems(config.block.text)) {
    problems.push(
      `${path}:${config.block.start} holds a config the CLI refuses (${problem}): write one it accepts`
    );
  }

  // 2. Each environment a gate command names is one of the config's
  const environments = isRecord(config.value.environments)
    ? Object.keys(config.value.environments)
    : [];
  for (const { args, where } of gates) {
    const name = optionOf(args, 'env');
    if (name === undefined || environments.includes(name)) continue;
    problems.push(
      `${where} gates the environment "${name}", which the page's config does not have: write one of ${environments.join(', ')}`
    );
  }
  return problems;
}

// The commands of a page, each as the CLI reads it, and the ones a page must have
function callProblems(
  path: string,
  calls: readonly Call[],
  collaborators: QuickStartCollaborators
) {
  const problems: string[] = [];

  // 1. A quote never closed is said alone: its words are not the command's
  for (const { command, args, unclosed, where } of calls) {
    if (unclosed) {
      problems.push(`${where} has a bfloo ${command} command with a quote never closed: close it`);
      continue;
    }
    for (const problem of collaborators.callProblems(command, args)) {
      problems.push(
        `${where} has a bfloo ${command} command the CLI refuses (${problem}): write one it accepts`
      );
    }
  }

  // 2. A review command to try on a machine, a gate command in the deploy job
  if (!calls.some(({ command, source }) => command === 'review' && source === 'bash')) {
    problems.push(
      `${path} has no bfloo review command in a bash block: write the command to try on a machine`
    );
  }
  if (!calls.some(({ command, source }) => command === 'gate' && source === 'workflow')) {
    problems.push(
      `${path} has no bfloo gate command in a workflow: write the deploy job's gate step`
    );
  }
  return problems;
}

// The step of a workflow that uses the repository's Action, with its `with:`
function actionStepOf(path: string, workflow: YamlBlock): ActionStep | undefined {
  const step = stepsOf(workflow.value).find(
    ({ uses }) => typeof uses === 'string' && uses.startsWith(OWN_ACTION)
  );
  if (step === undefined) return undefined;
  return {
    with: isRecord(step.with) ? step.with : {},
    lineOf: (key) => `${path}:${lineWith(workflow.block, `${key}:`)}`
  };
}

// The values of one option in each place a page gives it: its commands and the Action's `with:`
function sightingsOf(
  option: 'migrate' | 'install',
  calls: readonly Call[],
  action: ActionStep | undefined
): Sighting[] {
  // 1. Each command's value
  const fromCalls = calls.map(({ command, args, where, source }) => ({
    where,
    what: `bfloo ${command}`,
    value: optionOf(args, option),
    source
  }));
  if (action === undefined) return fromCalls;

  // 2. The Action's input, when the page has the Action's step
  const given = action.with[option];
  const value = typeof given === 'string' ? given : undefined;
  return [
    ...fromCalls,
    { where: action.lineOf(option), what: "the Action's step", value, source: 'action' }
  ];
}

// The page's command among the places that give one: the bash command's, else the first
function commandOf(sightings: readonly Sighting[]): Sighting | undefined {
  const given = sightings.filter(({ value }) => value !== undefined);
  return given.find(({ source }) => source === 'bash') ?? given[0];
}

// What is wrong with the one migrate command, or install command, of a page: a place with another
// one, a place with none, and a command a tool has none of
function commandProblems(
  option: 'migrate' | 'install',
  sightings: readonly Sighting[],
  wanted: boolean,
  path: string
) {
  // 1. A tool with no such command has none anywhere
  if (!wanted) {
    return sightings
      .filter(({ value }) => value !== undefined)
      .map(
        ({ where, what }) =>
          `${where} gives ${what} an ${option} command, which this tool has none of: remove it`
      );
  }

  // 2. The page's command, which every place gives
  const reference = commandOf(sightings);
  if (reference?.value === undefined) {
    return [
      `${path} gives no ${option} command anywhere: write it in the review, the Action and the gate`
    ];
  }

  // 3. Every place gives it, the same; a call's missing migrate is the CLI's to say
  const problems: string[] = [];
  for (const { where, what, value, source } of sightings) {
    if (value === reference.value) continue;
    if (value === undefined) {
      if (option === 'migrate' && source !== 'action') continue;
      problems.push(
        `${where} gives ${what} no ${option} command: write '${reference.value}', as ${reference.where} does`
      );
    } else {
      problems.push(
        `${where} gives ${what} the ${option} command '${value}', which is '${reference.value}' in ${reference.where}: write one command in the review, the Action and the gate`
      );
    }
  }
  return problems;
}

// The page's migrate and install commands against the tool's section of migrate-command.md
function sectionProblems(
  path: string,
  tool: QuickStartTool,
  values: { migrate: string | undefined; install: string | undefined },
  references: QuickStartReferences
) {
  // 1. The section's commands
  const bash = sectionBlocks(references.migrateCommand, tool.heading).filter(
    ({ language }) => language === 'bash'
  );
  if (bash.length === 0) {
    return [
      `${REFERENCE_PATHS.migrateCommand} has no bash block under "### ${tool.heading}": write the tool's command there, as the page ${path} does`
    ];
  }
  const text = bash.map((block) => block.text).join('\n');

  // 2. Each of the page's two commands is written there, between single quotes
  const problems: string[] = [];
  const given = [
    { option: 'migrate', value: values.migrate },
    { option: 'install', value: tool.hasInstall ? values.install : undefined }
  ];
  for (const { option, value } of given) {
    if (value === undefined || text.includes(`--${option} '${value}'`)) continue;
    problems.push(
      `${path} writes --${option} '${value}', which no bash block under "### ${tool.heading}" of ${REFERENCE_PATHS.migrateCommand} has: write the command as that section does`
    );
  }

  // 3. No TLS mode in the migrate command
  if (values.migrate?.includes('sslmode') === true) {
    problems.push(
      `${path} writes sslmode in its migrate command: the CLI gives the command the address with its own TLS mode, so write the command without it`
    );
  }
  return problems;
}

// The Action step's keys, each held to action.yml's inputs
function inputProblems(action: ActionStep, inputs: readonly string[]) {
  return Object.keys(action.with)
    .filter((key) => !inputs.includes(key))
    .map(
      (key) =>
        `${action.lineOf(key)} gives the Action the input "${key}", which action.yml does not have: write one of ${inputs.join(', ')}`
    );
}

// The steps of an example's lines: where each starts and ends, and its name
function stepsIn(lines: readonly string[]): StepSpan[] {
  // 1. The steps' indentation is that of the first item after the first `steps:`
  const stepsLine = lines.findIndex((line) => /^\s*steps:\s*$/.test(line));
  const first = lines.findIndex((text, index) => index > stepsLine && text.trim() !== '');
  const indent = stepsLine === -1 ? undefined : /^(\s*)- /.exec(lines[first] ?? '')?.[1];
  if (indent === undefined) return [];

  // 2. The steps start at a `- ` of that indentation, and end at a line less indented
  const starts: number[] = [];
  let end = first;
  for (; end < lines.length; end += 1) {
    const text = lines[end] ?? '';
    if (text.trim() === '') continue;
    if (!text.startsWith(indent)) break;
    if (text.startsWith(`${indent}- `)) starts.push(end);
  }

  // 3. Each step runs to the next, with the name on its first line or at its keys' indentation
  return starts.map((start, position): StepSpan => {
    const to = starts[position + 1] ?? end;
    const name = lines
      .slice(start, to)
      .map((row) => new RegExp(`^${indent}(?:- |  )name:\\s*(.*?)\\s*$`).exec(row)?.[1])
      .find((found) => found !== undefined);
    return { start, end: to, name };
  });
}

// The lines of an example to compare, each with its number in the page: without the tool's own
// commands (the `install:` and `migrate:` lines of a review example; in a deploy example the
// `--install` and `--migrate` options of the gate step, and a line that held nothing else) and
// without the steps given
function comparable(block: Block, kind: Example['kind'], removable: readonly string[]) {
  const lines = [...block.lines];
  const dropped = new Set<number>();
  for (const { start, end, name } of stepsIn(block.lines)) {
    // 1. A step the tool adds: its lines, to the next step
    if (name !== undefined && removable.includes(name)) {
      for (let index = start; index < end; index += 1) dropped.add(index);
    }

    // 2. The gate step: its lines without the two options, and a line they leave empty
    const gates = lines.slice(start, end).some((line) => RUNS_THE_TOOL.deploy.test(line));
    if (kind !== 'deploy' || !gates) continue;
    for (let index = start; index < end; index += 1) {
      const line = lines[index] ?? '';
      const without = line.replace(OWN_COMMAND_OPTIONS, '').trimEnd();
      if (without.trim() === '' && line.trim() !== '') dropped.add(index);
      else lines[index] = without;
    }
  }

  // 3. The Action's two inputs
  if (kind === 'review') {
    for (const [index, line] of lines.entries()) {
      if (/^\s*(install|migrate):/.test(line)) dropped.add(index);
    }
  }

  // 4. What is left, numbered
  return lines.flatMap((text, index): Numbered[] =>
    dropped.has(index) ? [] : [{ number: block.start + index, text }]
  );
}

// The steps a tool adds, held in the page's two examples: each there once, before the step that
// runs the tool, and written with the same lines in both
function addedStepProblems(path: string, names: readonly string[], examples: readonly Example[]) {
  const problems: string[] = [];
  for (const name of names) {
    const written = new Set<string>();
    for (const { block, kind } of examples) {
      // 1. The step, once in the example
      const spans = stepsIn(block.lines);
      const [step, ...more] = spans.filter((span) => span.name === name);
      if (step === undefined) {
        problems.push(
          `${path}:${block.start} has no step "${name}" in its ${kind} workflow example: write it before the step that runs the tool`
        );
        continue;
      }
      for (const { start } of more) {
        problems.push(
          `${path}:${block.start + start} is a second step "${name}" in the ${kind} workflow example: remove it`
        );
      }

      // 2. Before the step that runs the tool
      const runs = spans.find(({ start, end }) =>
        block.lines.slice(start, end).some((line) => RUNS_THE_TOOL[kind].test(line))
      );
      if (runs !== undefined && runs.start < step.start) {
        problems.push(
          `${path}:${block.start + step.start} has the step "${name}" after the step that runs the tool in the ${kind} workflow example: write it before that step`
        );
      }
      written.add(block.lines.slice(step.start, step.end).join('\n').trimEnd());
    }

    // 3. The same lines wherever it is written
    if (written.size > 1) {
      problems.push(
        `${path} writes the step "${name}" with other lines in one example than in the other: write the same lines in both`
      );
    }
  }
  return problems;
}

// The lines two lists share in the longest common run, as the indexes of each list that are kept
function sharedLines(page: readonly Numbered[], reference: readonly Numbered[]) {
  // 1. The length of the longest common run of each pair of suffixes
  const table = Array.from({ length: page.length + 1 }, () =>
    new Array<number>(reference.length + 1).fill(0)
  );
  for (let row = page.length - 1; row >= 0; row -= 1) {
    for (let column = reference.length - 1; column >= 0; column -= 1) {
      const same = page[row]?.text === reference[column]?.text;
      const cells = table[row] ?? [];
      cells[column] = same
        ? (table[row + 1]?.[column + 1] ?? 0) + 1
        : Math.max(table[row + 1]?.[column] ?? 0, cells[column + 1] ?? 0);
    }
  }

  // 2. Walked from the start: the lines that stay
  const inPage = new Set<number>();
  const inReference = new Set<number>();
  let row = 0;
  let column = 0;
  while (row < page.length && column < reference.length) {
    if (page[row]?.text === reference[column]?.text) {
      inPage.add(row);
      inReference.add(column);
      row += 1;
      column += 1;
    } else if ((table[row + 1]?.[column] ?? 0) >= (table[row]?.[column + 1] ?? 0)) row += 1;
    else column += 1;
  }
  return { inPage, inReference };
}

// What is wrong with a page's example against the reference's: a line the reference has and the
// page lacks, a line the page has and the reference does not. The lines are compared one by one,
// comments and blank lines included
function exampleProblems(
  path: string,
  example: Example,
  reference: { path: string; block: Block | undefined },
  removable: readonly string[]
) {
  // 1. The lines of both that are compared, and those they share
  const what = `${example.kind} workflow`;
  if (reference.block === undefined) {
    return [`${reference.path} has no ${what} example to hold ${path} to: write it there`];
  }
  const page = comparable(example.block, example.kind, removable);
  const expected = comparable(reference.block, example.kind, []);
  const { inPage, inReference } = sharedLines(page, expected);

  // How a line is shown in a sentence
  const show = (text: string) => (text.trim() === '' ? 'a blank line' : `the line "${text}"`);

  // 2. A line of the reference that the page lacks
  const problems: string[] = [];
  for (const [index, { number, text }] of expected.entries()) {
    if (inReference.has(index)) continue;
    problems.push(
      `${path} lacks ${show(text)} of ${reference.path}:${number} in its ${what} example: write it where the reference has it`
    );
  }

  // 3. A line of the page that the reference does not have
  for (const [index, { number, text }] of page.entries()) {
    if (inPage.has(index)) continue;
    problems.push(
      `${path}:${number} has ${show(text)} in its ${what} example, which ${reference.path} does not have: remove it, or change the reference too`
    );
  }
  return problems;
}

// The first yaml block of a page that is a workflow with this name
function workflowNamed(page: string, name: string): YamlBlock | undefined {
  const { found } = yamlBlocksOf('', scan(page).blocks);
  return found.find(({ value }) => value.name === name && 'jobs' in value);
}

// The first word a pattern captures on each line of the page's bash blocks, and where it is
function typedIn(path: string, blocks: readonly Block[], pattern: RegExp): Typed[] {
  return blocks
    .filter(({ language }) => language === 'bash')
    .flatMap((block) =>
      block.lines.flatMap((line, index) => {
        const name = pattern.exec(line)?.[1];
        return name === undefined ? [] : [{ name, where: `${path}:${block.start + index}` }];
      })
    );
}

// The variables a value reads an address from, `{ env: NAME }`, wherever they are in it
function addressVariables(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(addressVariables);
  if (!isRecord(value)) return [];
  return typeof value.env === 'string'
    ? [value.env]
    : Object.values(value).flatMap(addressVariables);
}

// The names a person types, which the page's files must agree on: the tag the bash blocks make
// and push is the gate's `--deployed`, the secret they set is one the deploy workflow reads, and
// each variable the config reads an address from is one the deploy job sets in its `env:`
function nameProblems(
  path: string,
  blocks: readonly Block[],
  config: YamlBlock | undefined,
  deploy: YamlBlock | undefined,
  gates: readonly Call[]
) {
  const problems: string[] = [];

  // 1. The tag, against the gate's `--deployed`; a gate with none is the CLI's to say. A tag of
  // any name is made with `--no-sign`
  const gate = gates.find(({ source }) => source === 'workflow');
  const deployed = optionOf(gate?.args ?? [], 'deployed');
  if (gate !== undefined && deployed !== undefined) {
    for (const { pattern, verb, write } of TAG_COMMANDS) {
      const typed = typedIn(path, blocks, pattern);
      const command = write.replace('NAME', deployed);
      if (typed.length === 0) {
        problems.push(
          `${path} never ${verb} the tag "${deployed}" that the gate's --deployed reads at ${gate.where}: write ${command} in a bash block`
        );
      }
      for (const { name, where } of typed.filter((one) => one.name !== deployed)) {
        problems.push(
          `${where} ${verb} the tag "${name}", but the gate's --deployed reads "${deployed}" at ${gate.where}: write ${command}`
        );
      }
    }
  }
  for (const { name, where } of typedIn(path, blocks, TAG_MAYBE_SIGNED)) {
    problems.push(
      `${where} makes the tag "${name}" without --no-sign, which stops where git signs every tag: write git tag --no-sign ${name} <commit>`
    );
  }
  if (deploy === undefined) return problems;

  // 2. The secret, against those the deploy workflow reads as `secrets.NAME`
  const read = [...JSON.stringify(deploy.value).matchAll(/secrets\.(\w+)/g)].map(
    ([, name]) => name
  );
  const secrets = typedIn(path, blocks, /^\s*gh\s+secret\s+set\s+(\S+)/);
  if (secrets.length === 0) {
    problems.push(
      `${path} has no gh secret set command in a bash block: write gh secret set NAME, with the name of a secret the deploy workflow reads`
    );
  }
  for (const { name, where } of secrets.filter((one) => !read.includes(one.name))) {
    problems.push(
      `${where} sets the secret "${name}", which the deploy workflow does not read as secrets.${name}: write the name of one it reads, or read this one in its env:`
    );
  }

  // 3. The config's address variables, against the `env:` of the job that runs the gate
  const job = jobsOf(deploy.value).find((one) =>
    stepsOfJob(one).some(({ run }) => typeof run === 'string' && RUNS_THE_TOOL.deploy.test(run))
  );
  if (config === undefined || job === undefined) return problems;
  const set = isRecord(job.env) ? Object.keys(job.env) : [];
  const environments = isRecord(config.value.environments) ? config.value.environments : {};
  for (const [environment, settings] of Object.entries(environments)) {
    for (const name of addressVariables(settings).filter((one) => !set.includes(one))) {
      problems.push(
        `${path}:${lineWith(config.block, `env: ${name} `)} reads the address of the environment "${environment}" from ${name}, which no env: of the deploy job sets: write "${name}: \${{ secrets.NAME }}" under the job's env:`
      );
    }
  }
  return problems;
}

// Every rule on one page
function pageProblems(
  path: string,
  tool: QuickStartTool,
  text: string,
  references: QuickStartReferences,
  collaborators: QuickStartCollaborators
) {
  // 1. What the page holds
  const { blocks, headings, prose } = scan(text);
  const { found, problems } = yamlBlocksOf(path, blocks);
  const configs = found.filter(({ value }) => 'databases' in value && 'environments' in value);
  const workflows = found.filter(({ value }) => 'jobs' in value);
  const review = workflows.find(({ value }) => value.name === 'Bfloo');
  const deploy = workflows.find(({ value }) => value.name === 'Deploy');
  const calls = callsOf(path, blocks, workflows);
  const gates = calls.filter(({ command }) => command === 'gate');

  // 2. The headings, the config and the commands
  problems.push(...headingProblems(path, tool, headings));
  problems.push(...configProblems(path, configs, gates, collaborators));
  problems.push(...callProblems(path, calls, collaborators));

  // 3. The one pair of commands, in the review, the Action and the gate, and in migrate-command.md
  const action = review === undefined ? undefined : actionStepOf(path, review);
  const migrate = sightingsOf('migrate', calls, action);
  const install = sightingsOf('install', calls, action);
  problems.push(...commandProblems('migrate', migrate, true, path));
  problems.push(...commandProblems('install', install, tool.hasInstall, path));
  const values = { migrate: commandOf(migrate)?.value, install: commandOf(install)?.value };
  problems.push(...sectionProblems(path, tool, values, references));

  // 4. The Action's inputs
  if (review === undefined) {
    problems.push(
      `${path} has no workflow named "Bfloo": write the review workflow, as github-action.md does`
    );
  } else if (action === undefined) {
    problems.push(
      `${path}:${review.block.start} has no step that uses ${OWN_ACTION.slice(0, -1)}: write it, as github-action.md does`
    );
  } else {
    problems.push(...inputProblems(action, references.actionInputs));
  }

  // 5. The two examples against the reference pages', and the steps the tool adds to them
  const examples: Example[] = [];
  if (review !== undefined) examples.push({ block: review.block, kind: 'review' });
  if (deploy !== undefined) examples.push({ block: deploy.block, kind: 'deploy' });
  problems.push(...addedStepProblems(path, tool.steps, examples));
  for (const example of examples) {
    const { key, name } = EXAMPLE_REFERENCES[example.kind];
    const reference = {
      path: REFERENCE_PATHS[key],
      block: workflowNamed(references[key], name)?.block
    };
    problems.push(...exampleProblems(path, example, reference, tool.steps));
  }
  if (deploy === undefined) {
    problems.push(`${path} has no workflow named "Deploy": write the deploy job, as gate.md does`);
  }

  // 6. The names a person types
  problems.push(...nameProblems(path, blocks, configs[0], deploy, gates));

  // 7. The tool's table of applied migrations, named in the page's prose and left out by the CLI
  if (!prose.includes(`\`${tool.bookkeeping}\``)) {
    problems.push(
      `${path} never names the tool's own table, \`${tool.bookkeeping}\`, in a code span: write that the CLI leaves it out`
    );
  }
  if (!collaborators.bookkeepingTables.includes(tool.bookkeeping)) {
    problems.push(
      `${path} names the table \`${tool.bookkeeping}\`, which the CLI does not leave out: write the table it leaves out for this tool`
    );
  }
  return problems;
}

/**
 * Finds what is wrong with the quick-start pages of the manual. Each page has the title and the
 * headings of the shape, a config the CLI accepts, commands the CLI reads without a refusal, one
 * migrate command (and install command, when the tool has one) in its `bfloo review`, its Action
 * step and its `bfloo gate`, written in migrate-command.md under the tool's heading, only inputs
 * that action.yml has, a review workflow and a deploy workflow that are the reference examples'
 * lines (github-action.md's and gate.md's) but for the commands and the steps the tool adds, those
 * steps once in each and before the step that runs the tool, the names a person types that agree
 * (the tag of `git tag` and `git push origin` is the gate's `--deployed`, the name of `gh secret
 * set` is a secret the deploy workflow reads, and each variable the config reads an address from is
 * set in the deploy job's `env:`), and the tool's bookkeeping table named.
 *
 * **What the reading takes as it is:**
 *
 * - A command stands on a line of its own, lines ending with a backslash joined, after at most the
 *   variables set for it. What follows it to the line's end is its words, so a `#`, `|`, `;`, `&&`
 *   or `>` after it is read as words, which the CLI refuses.
 * - The tag and the secret are written as `git tag --no-sign NAME <commit>`, `git push origin NAME`
 *   and `gh secret set NAME`, with no other option before the name. A tag made without `--no-sign`
 *   is told (as of 2026-12-23).
 * - A code block opens and closes with three backticks, and a heading has no closing `#`.
 * - The two examples are compared with the reference examples line for line, comments and blank
 *   lines included, but for the commands and the steps the tool adds.
 *
 * @param pages - The quick-start pages' Markdown, by path (`manual/cli/quick-start-<tool>.md`).
 * @param references - The reference pages' texts and the Action's inputs.
 * @param collaborators - The CLI's own readers of a config and a call, and the tables it leaves out.
 * @returns One sentence for each fault, naming the file, the line where there is one, and what to
 *   write.
 */
export function quickStartProblems(
  pages: ReadonlyMap<string, string>,
  references: QuickStartReferences,
  collaborators: QuickStartCollaborators
): string[] {
  return [...pages].flatMap(([path, text]) => {
    // The tool the file's name says, which the table must have
    const key = /quick-start-([^/]+)\.md$/.exec(path)?.[1] ?? '';
    const tool = Object.hasOwn(QUICK_START_TOOLS, key) ? QUICK_START_TOOLS[key] : undefined;
    if (tool === undefined) {
      return [
        `${path} is a quick start for "${key}", which QUICK_START_TOOLS of quick-start.ts does not list: add it, with its title, its heading in migrate-command.md, whether it has an install command, its bookkeeping table and the steps it adds`
      ];
    }
    return pageProblems(path, tool, text, references, collaborators);
  });
}

// The path of a tool's quick-start page, from the repository's root
function quickStartPath(key: string): string {
  return `manual/cli/quick-start-${key}.md`;
}

/**
 * Lists the pages that {@link QUICK_START_TOOLS} has a tool for and the manual lacks.
 *
 * @param paths - The paths of the quick-start pages that exist.
 * @returns One sentence for each tool with no page, with the path to write it at.
 */
export function missingPageProblems(paths: readonly string[]): string[] {
  return Object.entries(QUICK_START_TOOLS)
    .filter(([key]) => !paths.includes(quickStartPath(key)))
    .map(
      ([key, { title }]) =>
        `${quickStartPath(key)} is missing: write the quick start for ${title}, in the shape of the other quick starts`
    );
}
