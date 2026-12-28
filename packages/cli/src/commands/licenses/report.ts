// What `bfloo licenses` shows, pure: the verdict, what is inside the program and under which licence,
// as a tree, and what to do next; or, with `--full`, the same list and then every part with its
// licence texts, to the letter. The unit specs check both whole

import type { z } from 'zod';

import { asCommand, asName, say } from '@bfloo/words';

import { CHANGED_BUN_DOCS } from '../../licences/constants.ts';
import type { Licences_PartSchema, Licences_Schema } from '../../licences/schema.ts';
import { verbatim } from '../../output/layout.ts';
import { urlLink } from '../../output/links.ts';
import { nextStep } from '../../output/next-step.ts';
import { asDim, asTogether } from '../../output/spans.ts';
import { tree, type TreeNode } from '../../output/tree.ts';
import type { Line, Text } from '../../output/types.ts';
import { verdictLine } from '../../output/verdict.ts';
import { assembled } from '../../report/assemble.ts';
import { RULE_CHARACTER } from '../../report/constants.ts';
import { howMany } from '../../report/plural.ts';

// How many licences the row of Bun's other parts names, the rest being "others"
const COMMON_LICENCES = 4;

// The rule above each part of the full output, as wide as most licence texts are
const RULE: Line = verbatim([asDim(RULE_CHARACTER.repeat(72))]);

// A part as a row of the list: its name, its version and its licence, whose words stay on one line
function partNode({ name, version, licence }: z.infer<typeof Licences_PartSchema>): TreeNode {
  return { name, ...(version === undefined ? {} : { version }), text: [asTogether(licence)] };
}

// The licences most of the parts are under, the most common first and the rest as "others": a
// choice or a list of several (`(Apache 2.0 or MIT) and BSD 3-Clause`) counts for each licence it
// names, and every BSD as one
function commonLicences(parts: readonly z.infer<typeof Licences_PartSchema>[]): Line {
  // 1. How many parts each licence stands for
  const counts = new Map<string, number>();
  for (const one of parts.flatMap(({ licence }) => licence.split(/ or | and | \/ |[()]/))) {
    const name = one.trim().replace(/ \d-Clause$/, '');
    if (name !== '') counts.set(name, (counts.get(name) ?? 0) + 1);
  }

  // 2. The most common of them, listed as a sentence does, the words of each name on one line
  const names = [...counts].toSorted(([, a], [, b]) => b - a).map(([name]) => name);
  const rest = names.length > COMMON_LICENCES ? ['others'] : [];
  const listed = [...names.slice(0, COMMON_LICENCES), ...rest];
  return listed.flatMap((name, index) => {
    if (index === 0) return [asTogether(name)];
    return [index === listed.length - 1 ? ' and ' : ', ', asTogether(name)];
  });
}

// Bun as a root of the list, with a row for each part whose licence asks for more than its text,
// and one for all the others
function bunNode({ itself, parts }: z.infer<typeof Licences_Schema>['bun']): TreeNode {
  const others = parts.filter(({ asks }) => asks === undefined);
  const name = howMany(others.length, 'other part');
  return {
    ...partNode(itself),
    children: [
      ...parts.filter(({ asks }) => asks !== undefined).map(partNode),
      { name, nameSpan: name, text: commonLicences(others) }
    ]
  };
}

// A part with its texts, at the margin: a rule, what it is and its licence, what its licence or its
// authors ask to say, then each of its texts as it was written
function partLines(
  part: z.infer<typeof Licences_PartSchema>,
  texts: z.infer<typeof Licences_Schema>['texts']
): Line[] {
  // 1. What it is, its licence, and where its source is, unless its licence asks for the words below
  const { name, version, licence, source, asks, note } = part;
  const heading: Line = [
    asName(name),
    ...(version === undefined ? [] : [asDim(` ${version}`)]),
    ' · ',
    asTogether(licence),
    ...(asks === undefined ? [' · ', urlLink(source)] : [])
  ];

  // 2. What there is to say of it
  const said: Line[] = [
    ...(note === undefined ? [] : [[note]]),
    ...(asks === undefined ? [] : [['The source of the version inside: ', urlLink(source)]]),
    ...(asks === 'change'
      ? [['How to run bfloo with a changed one: ', urlLink(CHANGED_BUN_DOCS)]]
      : [])
  ];

  // 3. Its texts, each line whole
  const written = part.texts.map((key) => {
    const lines = texts[key];
    if (lines === undefined) throw new Error(`The licence text ${key} of ${name} is not there.`);
    return lines.map((line) => verbatim([line]));
  });
  const blocks = [[RULE, heading], said, ...written].filter((block) => block.length > 0);
  return blocks.flatMap((block): Line[] => [[], ...block]);
}

/**
 * Renders the licences of everything inside the program, in the design every command shares
 * (`verdictLine`, `tree`, `nextStep`, `assembled`):
 *
 * - the verdict line: `bfloo licenses`, Bfloo's own licence as its label, and that Bun and how many
 *   npm packages are inside;
 * - one tree: Bun, with a row for each part of it whose licence asks for more than its text and one
 *   for all the others, which names the licences most of them are under; then the npm packages, each
 *   with its version and its licence;
 * - without `full`, that `--full` adds the texts; with it, every part one after another, Bfloo
 *   first, then Bun, its parts and the npm packages: under a rule its name, its version, its licence
 *   and where its source is, what else its licence or its authors ask to say, and each of its texts
 *   at the margin, never wrapped, so that it reads as its author wrote it. A text that several parts
 *   share is there with each of them.
 *
 * @param licences - What is inside, as the file a build put into the program holds it.
 * @param full - Whether to add the texts.
 * @returns The lines to print.
 */
export function renderLicences(licences: z.infer<typeof Licences_Schema>, full: boolean): Text {
  // 1. The verdict: Bfloo's own licence, and what is inside
  const { bfloo, bun, packages, texts } = licences;
  const verdict = verdictLine('licenses', { label: bfloo.licence, tone: 'green' }, [
    `Bun and ${howMany(packages.length, 'npm package')} are inside`
  ]);

  // 2. The list: alone, with how to see the texts, or with every part and its texts after it
  const npm: TreeNode = { name: 'npm packages', children: packages.map(partNode) };
  const list = tree([bunNode(bun), npm], 'tree');
  if (!full) {
    const next = say`${asCommand('bfloo licenses --full')} adds the text of every licence.`;
    return assembled(verdict, [list, [nextStep(next)]]);
  }
  const parts = [bfloo, bun.itself, ...bun.parts, ...packages];
  return [...assembled(verdict, [list]), ...parts.flatMap((part) => partLines(part, texts))];
}
