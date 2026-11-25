// Development only: everything bfloo-dev says (src/dev-cli.ts), as lines of looked text in the
// CLI's look through `@bfloo/terminal`: `✓ ✗ • ⚠` and `–` in their colours, paths cyan, a name or
// a command bold and whole, secondary lines dim, the output of a failed program behind a dim
// edge, and plain text where the stream has no colour. Pure: the callers pass what the machine
// says, the home folder included, so a path is shown as `~/…`

import {
  type Colours,
  coloursOf,
  durationText,
  HANG,
  type LookLine,
  type LookSpan,
  MARKS,
  paintWrapped,
  VERBATIM,
  widthOf,
  withoutEscapes
} from '@bfloo/terminal';

import { NAME, OUTPUT_LINES, SHOWN_KEY_LENGTH, WORDS } from './constants.ts';
import type { Checked, Env, Problem, RefKind } from './types.ts';

// The dim edge in front of a program's output, as the CLI's error block draws it
const EDGE = '│ ';

// How many bytes a kilobyte is shown as
const KILOBYTE = 1000;

// How many bytes a megabyte is shown as
const MEGABYTE = 1_000_000;

// How many milliseconds make a second
const MILLISECONDS = 1000;

// The units of a time ago, the largest first, each with its length in seconds
const UNITS: readonly (readonly [string, number])[] = [
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
  ['second', 1]
];

// How each kind of ref is called
const REF_NAMES: Readonly<Record<RefKind, string>> = {
  branch: 'a branch',
  tag: 'a tag',
  commit: 'a commit',
  ref: 'a ref'
};

// A name or a command: bold, and moved to the next line whole
const bold = (text: string): LookSpan => ({ text, look: 'bold', whole: true });

// Secondary text: dim
const dim = (text: string): LookSpan => ({ text, look: 'dim' });

// A mark, in the colour the spinner and the CLI give it
const mark = (name: 'succeed' | 'warn' | 'fail' | 'skip'): LookSpan => ({
  text: MARKS[name].mark,
  look: MARKS[name].colour
});

// The note's bullet: grey, as the CLI's `•`
const NOTE_MARK: LookSpan = { text: '•', look: 'gray' };

// A line that starts with a mark, its continuation lines under its text
const headline = (first: LookSpan, ...spans: LookSpan[]): LookLine => [first, ' ', HANG, ...spans];

// A line under a headline, indented, its continuation lines under its own text
const aside = (...spans: LookSpan[]): LookLine => ['  ', ...spans];

// The sentence of an error, its plain words bold, its paths and names as they are
const sentence = (...spans: LookSpan[]): LookSpan[] =>
  spans.map((span): LookSpan => (typeof span === 'string' ? { text: span, look: 'bold' } : span));

/**
 * Shows a path with the home folder as `~`, as a person writes it.
 *
 * @param path - The path.
 * @param home - The home folder.
 * @returns The path, `~/…` when it is under the home folder.
 */
export function tilded(path: string, home: string): string {
  if (path === home) {
    return '~';
  }
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

// A path as a span: cyan
const pathOf = (path: string, home: string): LookSpan => ({
  text: tilded(path, home),
  look: 'cyan'
});

/**
 * Says how many bytes there are, short: whole megabytes, kilobytes or bytes.
 *
 * @param bytes - The size.
 * @returns Words such as `352 MB`, `12 kB` or `900 B`.
 */
export function sizeText(bytes: number): string {
  if (bytes >= MEGABYTE) {
    return `${Math.round(bytes / MEGABYTE)} MB`;
  }
  return bytes >= KILOBYTE ? `${Math.round(bytes / KILOBYTE)} kB` : `${bytes} B`;
}

/**
 * Says how long ago something was, in the largest whole unit.
 *
 * @param ms - The time since, in milliseconds; below 0 is taken as 0.
 * @returns Words such as `12 seconds ago`, `1 minute ago` or `3 days ago`.
 */
export function agoText(ms: number): string {
  // 1. Whole seconds, then the largest unit that has at least one whole
  const seconds = Math.floor(Math.max(ms, 0) / MILLISECONDS);
  const [name, size] =
    UNITS.find(([, length]) => seconds >= length) ?? UNITS[UNITS.length - 1] ?? [];

  // 2. Counted, and plural when it is not one
  const count = Math.floor(seconds / (size ?? 1));
  return `${count} ${name ?? 'second'}${count === 1 ? '' : 's'} ago`;
}

/**
 * Lays lines out for a stream: wrapped to its width, painted in its colours, each ended with a
 * line break.
 *
 * @param lines - The lines.
 * @param colours - How many colours the stream shows.
 * @param width - How wide a line may be; `Infinity` for none.
 * @returns The text to write.
 */
export function render(lines: readonly LookLine[], colours: Colours, width: number): string {
  return lines
    .flatMap((line) => paintWrapped(line, colours, width))
    .map((line) => `${line}\n`)
    .join('');
}

/**
 * Lays lines out for a real stream, as the CLI does: in colour where the stream is a terminal
 * that shows it, plain in a pipe or a file, wrapped to a terminal's width.
 *
 * @param lines - The lines.
 * @param stream - The stream's facts: whether it is a terminal and how wide.
 * @param env - The environment, for `NO_COLOR` and the others `coloursOf` reads.
 * @returns The text to write.
 */
export function renderOn(
  lines: readonly LookLine[],
  stream: { isTTY?: boolean | undefined; columns?: number | undefined },
  env: Env
): string {
  const isTTY = stream.isTTY === true;
  return render(lines, coloursOf({ isTTY, env }), widthOf({ isTTY, columns: stream.columns }));
}

/**
 * Says that bfloo-dev was installed, and what it runs.
 *
 * @param facts - The shell script's path, where its launcher came from, and the repository.
 * @param home - The home folder.
 * @returns The lines.
 */
export function installedLines(
  facts: { shim: string; origin: string; repository: string },
  home: string
): LookLine[] {
  return [
    headline(
      mark('succeed'),
      `${NAME} installed: `,
      pathOf(facts.shim, home),
      ' ',
      dim(`(its launcher from ${facts.origin})`)
    ),
    aside('It runs bfloo built from ', pathOf(facts.repository, home), ', as it is.'),
    aside('Point it elsewhere with ', bold(`${NAME} ${WORDS.use} <branch or folder>`), '.')
  ];
}

/**
 * Warns that the folder bfloo-dev is installed in is not on the `PATH`, and how to add it.
 *
 * @param folder - The folder.
 * @param home - The home folder.
 * @returns The lines.
 */
export function pathWarningLines(folder: string, home: string): LookLine[] {
  // The line to add, with the home folder as `$HOME` so it holds on any machine
  const shown = folder.startsWith(`${home}/`) ? `$HOME${folder.slice(home.length)}` : folder;
  return [
    headline(
      mark('warn'),
      pathOf(folder, home),
      ` is not on your PATH, so your shell does not find ${NAME} yet.`
    ),
    aside("Add this to your shell's startup file: ", bold(`export PATH="${shown}:$PATH"`))
  ];
}

/**
 * Says what `uninstall` removed and what it left.
 *
 * @param done - The files removed, and the files left because bfloo-dev did not write them.
 * @param folder - The folder the script was looked for in.
 * @param home - The home folder.
 * @returns The lines: a `✓` for what was removed, a `✗` for each file left, a `–` when nothing was
 * there.
 */
export function uninstalledLines(
  done: { removed: readonly string[]; refused: readonly string[] },
  folder: string,
  home: string
): LookLine[] {
  // 1. Nothing there at all
  if (done.removed.length === 0 && done.refused.length === 0) {
    return [headline(mark('skip'), `${NAME} is not installed in `, pathOf(folder, home))];
  }

  // 2. What was removed, a line for each, and each file left, with why
  const removed =
    done.removed.length === 0
      ? []
      : [
          headline(mark('succeed'), `${NAME} uninstalled`),
          ...done.removed.map((path) => aside(dim('removed '), pathOf(path, home)))
        ];
  const refused = done.refused.map((path) =>
    headline(
      mark('fail'),
      ...sentence(`${NAME} left `, pathOf(path, home), ': it did not write it')
    )
  );
  return [...removed, ...refused];
}

// What a ref is called in a message: its name when it is a ref, and the way it was found
function describedRef(checked: Extract<Checked, { kind: 'ref' }>, short: string): string {
  const name = REF_NAMES[checked.what];
  return checked.what === 'commit'
    ? name
    : `${name}, ${checked.what === 'tag' ? 'at' : 'now at'} ${short}`;
}

/**
 * Says what `use` now points bfloo-dev at.
 *
 * @param checked - The target, checked.
 * @param isDefault - Whether it is the default, the user's own checkout, chosen by `use` alone.
 * @param home - The home folder.
 * @param shortCommit - How many characters of a commit are shown.
 * @returns The lines.
 */
export function usedLines(
  checked: Checked,
  isDefault: boolean,
  home: string,
  shortCommit: number
): LookLine[] {
  // 1. A folder, as it is, its default said when that is why
  if (checked.kind === 'folder') {
    return [
      headline(
        mark('succeed'),
        `${NAME} runs `,
        pathOf(checked.folder, home),
        ` (a folder, as it is)${isDefault ? ', its default' : ''}`
      )
    ];
  }

  // 2. A ref, what kind it is, and the commit it names now
  const short = checked.commit.slice(0, shortCommit);
  return [
    headline(
      mark('succeed'),
      `${NAME} runs `,
      bold(checked.ref),
      ` (${describedRef(checked, short)})`
    )
  ];
}

/**
 * Says what bfloo-dev runs, and its build.
 *
 * @param checked - The target, checked.
 * @param build - The build of the target's content: its key, and where the binary is and when it
 * was built when it exists; left out for a build that does not exist yet.
 * @param facts - The home folder, now, and how many characters of a commit are shown.
 * @returns The lines.
 */
export function whichLines(
  checked: Checked,
  build: { key: string; binary?: string; built?: number },
  facts: { home: string; now: number; shortCommit: number }
): LookLine[] {
  // 1. What it runs: a folder, where it stands, or a ref, and the commit it names now
  const { home } = facts;
  const first: LookLine =
    checked.kind === 'folder'
      ? [
          `${NAME} runs `,
          pathOf(checked.folder, home),
          ` (a folder, ${checked.branch === undefined ? 'on a detached head' : `on ${checked.branch}`}` +
            `${checked.changed ? ', with uncommitted changes' : ''}), at ${checked.head}`
        ]
      : [
          `${NAME} runs `,
          bold(checked.ref),
          ` (${REF_NAMES[checked.what]}), at ${checked.commit.slice(0, facts.shortCommit)}`
        ];

  // 2. Its build: where the binary is and how old, or that there is none yet
  const id = build.key.slice(0, SHOWN_KEY_LENGTH);
  const second =
    build.binary === undefined || build.built === undefined
      ? aside(`build ${id}: not built yet`)
      : aside(
          `build ${id}: `,
          pathOf(build.binary, home),
          `, built ${agoText(facts.now - build.built)}`
        );
  return [first, second];
}

/**
 * Says what `clean` removed.
 *
 * @param removed - How many builds and how many bytes.
 * @param cache - The cache folder.
 * @param home - The home folder.
 * @returns The lines.
 */
export function cleanedLines(
  removed: { builds: number; bytes: number },
  cache: string,
  home: string
): LookLine[] {
  const builds = `${removed.builds} ${removed.builds === 1 ? 'build' : 'builds'}`;
  return [
    headline(
      mark('succeed'),
      `${NAME} removed ${builds} (${sizeText(removed.bytes)}) from `,
      pathOf(cache, home)
    )
  ];
}

/**
 * Says that a build has started, the line a person sees while it runs: it ends without a line
 * break, and {@link buildDoneLine} finishes it.
 *
 * @param checked - What is being built.
 * @param home - The home folder.
 * @param shortCommit - How many characters of a commit are shown.
 * @returns The line.
 */
export function buildingLine(checked: Checked, home: string, shortCommit: number): LookLine {
  // 1. A folder, its path, and that it has uncommitted changes when it has
  if (checked.kind === 'folder') {
    return [
      NOTE_MARK,
      ` ${NAME}: building `,
      pathOf(checked.folder, home),
      `${checked.changed ? ' (with uncommitted changes)' : ''}…`
    ];
  }

  // 2. A ref and its commit; a commit typed in full or in part is named once
  const short = checked.commit.slice(0, shortCommit);
  return [
    NOTE_MARK,
    ` ${NAME}: building `,
    ...(checked.what === 'commit' ? [bold(short)] : [bold(checked.ref), ' ', dim(short)]),
    '…'
  ];
}

/**
 * The end of the line {@link buildingLine} began: how long the build took.
 *
 * @param ms - The time, in milliseconds.
 * @returns The line.
 */
export function buildDoneLine(ms: number): LookLine {
  return ['  ', dim(durationText(ms))];
}

// The last lines a program printed, behind a dim edge and never wrapped, with how many were left
// out first
function outputLines(output: readonly string[]): LookLine[] {
  const lines = output.map((line) => withoutEscapes(line));
  const kept = lines.slice(-OUTPUT_LINES);
  const cut = lines.length - kept.length;
  return [
    ...(cut === 0
      ? []
      : [
          [
            '  ',
            dim(`${EDGE}… ${cut} earlier ${cut === 1 ? 'line' : 'lines'}`),
            VERBATIM
          ] satisfies LookLine
        ]),
    ...kept.map((line): LookLine => ['  ', dim(EDGE), line, VERBATIM])
  ];
}

/**
 * Says why a call could not be carried out: a `✗`, what happened in bold, what to do under it, and
 * the last lines of a program's output behind an edge.
 *
 * @param problem - Why.
 * @param home - The home folder.
 * @returns The lines.
 */
export function problemLines(problem: Problem, home: string): LookLine[] {
  switch (problem.kind) {
    case 'said':
      return [
        headline(mark('fail'), ...sentence(`${NAME}: ${problem.message}`)),
        ...(problem.note === undefined ? [] : [aside(dim(problem.note))])
      ];
    case 'unknown-ref':
      return [
        headline(
          mark('fail'),
          ...sentence(
            `${NAME}: '${problem.ref}' is neither a branch nor a commit of `,
            pathOf(problem.repository, home)
          )
        ),
        aside(
          dim(`${NAME} never fetches: a branch only on GitHub needs `),
          bold('git fetch'),
          dim(', then '),
          bold(`origin/${problem.ref}`),
          dim('.')
        )
      ];
    case 'not-a-checkout':
      return [
        headline(
          mark('fail'),
          ...sentence(
            `${NAME}: `,
            pathOf(problem.typed, home),
            ' is not a checkout of this repository'
          )
        ),
        aside(
          dim(
            'A folder target is the root of a checkout: the folder that holds package.json and packages/.'
          )
        )
      ];
    case 'gone':
      return [
        headline(
          mark('fail'),
          ...sentence(
            `${NAME}: `,
            pathOf(problem.folder, home),
            ', which it runs, no longer exists'
          )
        ),
        aside(
          dim(
            `Choose another with ${NAME} ${WORDS.use} <branch or folder>, or go back to its default with ${NAME} ${WORDS.use}.`
          )
        )
      ];
    case 'git':
      return [
        headline(mark('fail'), ...sentence(`${NAME}: git failed in `, pathOf(problem.where, home))),
        ...outputLines(problem.output)
      ];
    case 'install':
      return [
        headline(mark('fail'), ...sentence(`${NAME}: bun install failed for ${problem.label}`)),
        ...outputLines(problem.output)
      ];
    case 'lockfile':
      return [
        headline(
          mark('fail'),
          ...sentence(`${NAME}: bun.lock is out of date for ${problem.label}`)
        ),
        aside(dim(`${NAME} installs exactly what bun.lock says, never more.`)),
        ...outputLines(problem.output)
      ];
    case 'build':
      return [
        headline(mark('fail'), ...sentence(`${NAME}: the build of ${problem.label} failed`)),
        ...outputLines(problem.output)
      ];
  }
}

/**
 * Gives bfloo-dev's help: what each call does, and where its launcher came from.
 *
 * @param origin - Where the launcher came from, such as `chore/dev-cli b49dc18`.
 * @returns The lines.
 */
export function helpLines(origin: string): LookLine[] {
  // One row of the help: the call in bold, what it does under it
  const row = (call: string, says: string): LookLine[] => [
    ['  ', bold(`${NAME} ${call}`)],
    ['      ', says]
  ];
  return [
    [
      `${NAME} runs the Bfloo CLI of a branch or a folder of one repository, as `,
      bold('bfloo'),
      ' does.'
    ],
    [],
    ...row(
      '<bfloo arguments>',
      'Runs bfloo with them, built from what bfloo-dev runs; rebuilt only when that code changed.'
    ),
    ...row(
      '--at <target> <bfloo arguments>',
      'The same, once; what bfloo-dev runs stays as it was. Only as the first argument.'
    ),
    ...row(
      `${WORDS.use} [<branch or folder>]`,
      'Points bfloo-dev at a branch, a tag, a commit or a folder (a path); alone, back at its default: the repository it was installed from, as it is.'
    ),
    ...row(WORDS.which, 'Says what bfloo-dev runs, and its build. It builds nothing.'),
    ...row(WORDS.clean, 'Empties the cache of builds.'),
    ...row(WORDS.help, "This help. Every other argument, --help included, is bfloo's."),
    [],
    [dim(`Its launcher came from ${origin}.`)]
  ];
}
