// Development only: reads PostgreSQL's two node headers, `primnodes.h` and `parsenodes.h`, of each
// major given, and prints `src/lib/node-tree/header-fields.fixtures.ts`: every node a stored
// expression can be made of, each with the fields its text form writes and their C types.
// `fields.unit.spec.ts` holds `fields.ts` to it. The parsing is `header-structs.ts`.
//
//   bun scripts/node-fields-from-headers.ts <folder>... > src/lib/node-tree/header-fields.fixtures.ts
//   bunx prettier --write src/lib/node-tree/header-fields.fixtures.ts
//
// A folder is named for its major (`headers/16`) and holds three files: `primnodes.h` and
// `parsenodes.h` (from `src/include/nodes/` of the PostgreSQL source) and `COMMIT`, one line with
// the branch and the commit the two were fetched at (`REL_16_STABLE c729…`, the full 40
// characters), which the fixtures file records.
//
// To add a major: fetch `REL_<N>_STABLE`'s two headers at one commit into a folder named `<N>`,
// write the commit in its `COMMIT` file, run the script on every major's folder, then write the
// major's table in `fields.ts` (it is held to the new fixtures by `fields.unit.spec.ts`, which
// names every node and field it lacks). A call that is wrong, or a folder that lacks a file, is
// answered with the reason and the usage on standard error and exit code 2.

import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { fixturesSource, type MajorHeaders, readNodes, readSource } from './header-structs.ts';

// The usage a refused call is answered with, after the problem
const USAGE =
  "usage: bun scripts/node-fields-from-headers.ts <folder of one major's headers>... > header-fields.fixtures.ts";

// The three files a major's folder holds
const FILES = ['primnodes.h', 'parsenodes.h', 'COMMIT'];

// What the script answers: the file's text, or why it could not make it
type Answer = { output: string } | { problem: string };

// One folder read: the major its name gives, and where its headers are from, and its nodes
function readMajor(folder: string): { headers: MajorHeaders } | { problem: string } {
  // 1. The folder is named for a major
  const major = Number(basename(resolve(folder)));
  if (!Number.isInteger(major)) {
    return { problem: `'${folder}' is not named for a major, such as 16` };
  }

  // 2. It holds the three files
  const missing = FILES.filter((file) => !existsSync(join(folder, file)));
  if (missing.length > 0) {
    return { problem: `'${folder}' lacks ${missing.join(' and ')}` };
  }
  const text = (file: string) => readFileSync(join(folder, file), 'utf8');

  // 3. Where the headers are from, and the nodes in them
  const source = readSource(text('COMMIT'), major);
  const nodes = readNodes(text('primnodes.h'), text('parsenodes.h'));
  if ('problem' in source) {
    return { problem: `${folder}/COMMIT: ${source.problem}` };
  }
  if ('problem' in nodes) {
    return { problem: `${folder}: ${nodes.problem}` };
  }
  return { headers: { major, source: source.source, nodes: nodes.nodes } };
}

// The script's work for a call: the fixtures file's text, or the first problem
function run(folders: readonly string[]): Answer {
  // 1. A call names at least one folder
  if (folders.length === 0) {
    return { problem: 'no folder is named' };
  }

  // 2. Each folder read, the first problem ending the call
  const majors: MajorHeaders[] = [];
  for (const folder of folders) {
    const read = readMajor(folder);
    if ('problem' in read) {
      return read;
    }
    majors.push(read.headers);
  }
  return { output: fixturesSource(majors) };
}

// The call: a wrong one says what is wrong, above the usage, on standard error, with exit code 2
// (as scripts/build.ts ends); anything else prints the file
const answer = run(process.argv.slice(2));
if ('problem' in answer) {
  console.error(`${answer.problem}\n${USAGE}`);
  process.exitCode = 2;
} else {
  console.log(answer.output);
}
