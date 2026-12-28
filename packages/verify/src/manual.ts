// The manual's checks `verify` runs over its Markdown pages: every relative link leads to a file,
// every `#anchor` to a heading of that file, no web address of the manual is on `main` and each one
// at a release's tag leads to a page and heading that exist, no link's text is its file's bare
// name, and every page has one H1, no dated note, no code block without a language and no `<` or
// `{` outside code; a command page also has its H1 and its sections in the manual's order. The
// pages are read by the caller, so a spec can hand these functions a page that is wrong

// The sections of a command page, in their order: the manual's rule for init, env, ping, review,
// gate and licenses
const COMMAND_SECTIONS = [
  'Usage',
  'Options',
  'What it reads and writes',
  'Environment variables',
  'Exit codes',
  'JSON output',
  'Examples',
  'See also'
];

// The manual's command pages, by path from the repository's root, each with its command's name
const COMMAND_PAGES = new Map(
  ['init', 'env', 'ping', 'review', 'gate', 'licenses'].map((name) => [
    `manual/cli/${name}.md`,
    name
  ])
);

// An address of the manual's folder or a page of it on the `main` branch, in any of GitHub's forms
// (`blob/main/`, `tree/main/`, `raw/main/`, and `raw.githubusercontent.com`'s `main/` or
// `refs/heads/main/`), which no page may hold
const MANUAL_ON_MAIN =
  /bfloo-crew\/bfloo\/(?:(?:blob|tree|raw)\/)?(?:refs\/heads\/)?main\/manual\/cli(?![\w-])/;

// An address of a page of the manual at a release's tag (`v0.1.0`, or a candidate's `v0.1.0-rc.1`),
// with its page's file name and, when it has one, its anchor, letters of any script included
const MANUAL_AT_TAG =
  /https:\/\/github\.com\/bfloo-crew\/bfloo\/blob\/v\d+\.\d+\.\d+(?:-rc\.\d+)?\/manual\/cli\/([\w-]+\.md)(?:#([\p{L}\p{N}_-]+))?/gu;

/**
 * The text of the lines outside fenced code blocks, each with its line number, so a `#` in a
 * `bash` block is not a heading and a link in a sample is not a link.
 *
 * @param page - A page's Markdown.
 * @returns The lines that are prose, numbered from 1.
 */
function proseLines(page: string): { number: number; text: string }[] {
  // 1. Each line, dropped while a fence is open; the fence lines themselves go with it
  const lines: { number: number; text: string }[] = [];
  let fence: string | undefined;
  for (const [index, text] of page.split('\n').entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(text)?.[1];
    if (fence !== undefined) {
      // A fence closes with the same character, at least as long
      if (marker?.startsWith(fence.charAt(0)) && marker.length >= fence.length) fence = undefined;
      continue;
    }
    if (marker !== undefined) {
      fence = marker;
      continue;
    }
    lines.push({ number: index + 1, text });
  }
  return lines;
}

/**
 * The line numbers of the code blocks that open with no language after the fence, so a reader and
 * a website know what the block holds.
 *
 * @param page - A page's Markdown.
 * @returns The line of each such opening fence, numbered from 1.
 */
function bareFences(page: string): number[] {
  const bare: number[] = [];
  let fence: string | undefined;
  for (const [index, text] of page.split('\n').entries()) {
    const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text);
    const marker = match?.[1];
    if (fence !== undefined) {
      if (marker?.startsWith(fence.charAt(0)) && marker.length >= fence.length) fence = undefined;
      continue;
    }
    if (marker === undefined) continue;
    fence = marker;
    if ((match?.[2] ?? '').trim() === '') bare.push(index + 1);
  }
  return bare;
}

/**
 * What is wrong with a page's prose and code fences by the manual's rules: a dated note (the
 * words "as of"), a code block with no language, and a `<` or `{` outside code.
 *
 * @param path - The page's path, for the sentences.
 * @param page - The page's Markdown.
 * @returns One sentence for each fault, naming the page and the line.
 */
function proseProblems(path: string, page: string): string[] {
  const problems: string[] = [];
  for (const { number, text } of proseLines(page)) {
    // 1. The line without its code spans, which may hold anything
    const bare = text.replace(/`[^`]*`/g, '');
    if (/\bas of\b/i.test(bare)) {
      problems.push(`${path}:${number} holds a dated note, "as of": the manual has none`);
    }
    if (/[<{]/.test(bare)) {
      problems.push(`${path}:${number} holds a "<" or "{" outside code: put it in a code span`);
    }
  }
  for (const number of bareFences(page)) {
    problems.push(`${path}:${number} opens a code block with no language`);
  }
  return problems;
}

/**
 * What is wrong with a command page's H1 and sections: the H1 must be the command in a code span,
 * and the H2 headings the manual's sections, in order.
 *
 * @param path - The page's path, for the sentences.
 * @param name - The command's name.
 * @param page - The page's Markdown.
 * @returns One sentence for each fault, naming the page.
 */
function commandPageProblems(path: string, name: string, page: string): string[] {
  const problems: string[] = [];
  const headings = proseLines(page).flatMap(({ text }) => {
    const match = /^ {0,3}(#{1,2})[ \t]+(.*?)[ \t]*$/.exec(text);
    return match === null ? [] : [{ level: match[1]?.length ?? 0, text: match[2] ?? '' }];
  });
  const h1 = headings.find(({ level }) => level === 1)?.text;
  if (h1 !== `\`bfloo ${name}\``) {
    problems.push(`${path} has the H1 "${h1 ?? ''}", and must have "\`bfloo ${name}\`"`);
  }
  const sections = headings.filter(({ level }) => level === 2).map(({ text }) => text);
  if (sections.join('|') !== COMMAND_SECTIONS.join('|')) {
    problems.push(
      `${path} has the sections "${sections.join(', ')}", and must have "${COMMAND_SECTIONS.join(', ')}", in that order`
    );
  }
  return problems;
}

/**
 * The anchors a page's headings have on GitHub: the heading's text lowercased, with the backticks
 * of a code span, emphasis marks and the target of a link taken out, every character that is not a
 * letter, a digit, a space, a hyphen or an underscore removed, and spaces made hyphens; a heading
 * whose anchor an earlier one has gets `-1`, `-2` and so on.
 *
 * @param page - A page's Markdown.
 * @returns The anchors, in the order of the headings.
 */
export function anchorsOf(page: string): string[] {
  const seen = new Map<string, number>();
  const anchors: string[] = [];
  for (const { text } of proseLines(page)) {
    // 1. The heading's text, as it reads once rendered
    const heading = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(text)?.[1];
    if (heading === undefined) continue;
    const words = heading
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replaceAll('`', '')
      .replace(/[*~]/g, '')
      .toLowerCase();

    // 2. The anchor, and its number among the headings that have the same one
    const base = words.replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-');
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.push(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
}

/**
 * The relative links of a page: the ones that are not a web address, a mail address or an anchor
 * alone's, with the line each is on. Links in code blocks and code spans are not links.
 *
 * @param page - A page's Markdown.
 * @returns Each link's text, its target (the path, and the anchor if it has one) and its line.
 */
function linksOf(page: string): { text: string; target: string; line: number }[] {
  const links: { text: string; target: string; line: number }[] = [];
  for (const { number, text } of proseLines(page)) {
    // 1. The line without its code spans, which may hold brackets and parentheses
    const bare = text.replace(/`[^`]*`/g, '');

    // 2. Each `[text](target)`, a title after the target dropped
    for (const match of bare.matchAll(/\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
      const target = match[2] ?? '';
      if (!/^[a-z][a-z0-9+.-]*:/i.test(target)) {
        links.push({ text: match[1] ?? '', target, line: number });
      }
    }
  }
  return links;
}

/**
 * The path a link from one page leads to, from the repository's root.
 *
 * @param from - The page's path, from the root, with `/`.
 * @param path - The link's path, relative to the page; empty for an anchor on the page itself.
 * @returns The path, without `.` and `..` parts; `undefined` when the link climbs out of the
 * repository.
 */
function resolve(from: string, path: string): string | undefined {
  const parts =
    path === '' ? from.split('/') : [...from.split('/').slice(0, -1), ...path.split('/')];
  const out: string[] = [];
  for (const part of parts) {
    if (part === '..') {
      if (out.pop() === undefined) return undefined;
    } else if (part !== '.' && part !== '') out.push(part);
  }
  return out.join('/');
}

/**
 * What is wrong with the web addresses of the manual's own pages that a page's text holds, code
 * blocks included, since an example's output shows them: none is on the `main` branch (an example
 * shows a release's link, and pages link each other by relative links), and each at a release's tag
 * names a page of the manual and, when it has one, a heading of that page.
 *
 * @param path - The page's path, for the sentences.
 * @param page - The page's Markdown.
 * @param pages - Every page being checked, by path from the repository's root, with its text.
 * @param read - Reads any file of the repository, by path from the root: its text, or `undefined`
 * when there is none.
 * @returns One sentence for each fault, naming the page and the line.
 */
function manualAddressProblems(
  path: string,
  page: string,
  pages: ReadonlyMap<string, string>,
  read: (path: string) => string | undefined
): string[] {
  const problems: string[] = [];
  for (const [index, text] of page.split('\n').entries()) {
    // 1. The address of a page of the manual on `main`
    if (MANUAL_ON_MAIN.test(text)) {
      problems.push(
        `${path}:${index + 1} links the manual on main: the manual's examples show a release's link ` +
          '(blob/v0.1.0/), and its pages link each other by relative links'
      );
    }

    // 2. Each address at a release's tag: its page, then its anchor in that page's headings
    for (const match of text.matchAll(MANUAL_AT_TAG)) {
      const [address = '', file = '', anchor] = match;
      const target = `manual/cli/${file}`;
      const targetText = pages.get(target) ?? read(target);
      if (targetText === undefined) {
        problems.push(`${path}:${index + 1} links to ${address}, and there is no such page`);
      } else if (anchor !== undefined && !anchorsOf(targetText).includes(anchor)) {
        problems.push(
          `${path}:${index + 1} links to ${address}, and ${target} has no heading with the anchor #${anchor}`
        );
      }
    }
  }
  return problems;
}

/**
 * Holds a set of manual pages to the manual's rules: each relative link leads to a file that
 * exists, each `#anchor` to a heading of the page it names (by GitHub's rule, {@link anchorsOf}),
 * and no link's text is its file's bare name (`[json](json.md)`), since a reader and an agent
 * must learn from the text where the link leads; and, for the pages that are the manual's own, the
 * prose rules ({@link proseProblems}), one H1, and, for a command page, its H1 and sections; and,
 * for every page, the manual's web addresses ({@link manualAddressProblems}).
 *
 * @param pages - The pages to check, by path from the repository's root, with their text.
 * @param manualPages - The paths among `pages` that are the manual's own, held to the page rules.
 * The rest (the root README) are held to the link rules only.
 * @param read - Reads any file of the repository, which a link may lead to, by path from the
 * root: its text, or `undefined` when there is none.
 * @returns What is wrong, one sentence for each, naming the page and the line: empty when
 * nothing is.
 */
export function manualProblems(
  pages: ReadonlyMap<string, string>,
  manualPages: ReadonlySet<string>,
  read: (path: string) => string | undefined
): string[] {
  const problems: string[] = [];
  for (const [path, page] of pages) {
    // 1. The page's own rules
    if (manualPages.has(path)) {
      const h1s = proseLines(page).filter(({ text }) => /^ {0,3}#[ \t]/.test(text));
      if (h1s.length !== 1) {
        problems.push(`${path} has ${h1s.length} H1 headings, and must have exactly one`);
      }
      problems.push(...proseProblems(path, page));
      const command = COMMAND_PAGES.get(path);
      if (command !== undefined) problems.push(...commandPageProblems(path, command, page));
    }

    // 2. The addresses of the manual on the web, code blocks included
    problems.push(...manualAddressProblems(path, page, pages, read));

    // 3. Each link: its text, then its file, then its anchor in that file's headings
    for (const { text: linkText, target, line } of linksOf(page)) {
      const [file = '', anchor] = target.split('#', 2);

      // A text that is the file's name without `.md` says nothing of where the link leads
      const fileName = file.split('/').pop() ?? '';
      if (fileName.endsWith('.md') && linkText.trim() === fileName.slice(0, -'.md'.length)) {
        problems.push(
          `${path}:${line} has a link whose text "${linkText}" is the bare file name of ${target}: ` +
            'write the title of the page it leads to, or the command in a code span'
        );
      }
      const leads = resolve(path, file);
      const text = leads === undefined ? undefined : (pages.get(leads) ?? read(leads));
      if (leads === undefined || text === undefined) {
        problems.push(`${path}:${line} links to ${target}, and there is no such file`);
      } else if (anchor !== undefined && anchor !== '' && !anchorsOf(text).includes(anchor)) {
        problems.push(
          `${path}:${line} links to ${target}, and ${leads} has no heading with the anchor #${anchor}`
        );
      }
    }
  }
  return problems;
}
