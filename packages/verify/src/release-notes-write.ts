// Writes a release's page: the notes of the tag the release workflow was pushed. It runs as `bun
// packages/verify/src/release-notes-write.ts <tag> <changelog file> <out file>`: it reads the tag
// (release-tag.ts), finds the changelog's section of the tag's base version and writes the page
// (release-notes.ts) to the out file. Exit code: 0 with one line on standard error saying what it
// was written to, and on standard output only the `version=` and `prerelease=` lines, for a
// workflow to append to `$GITHUB_OUTPUT` as they are; 1 with the problem on standard error, and no
// file written, when the tag is no release tag or the changelog can't be read or has no usable
// section; 2 for a wrong call

import { readFileSync, writeFileSync } from 'node:fs';

import { changelogSection, releaseNotes } from './release-notes.ts';
import { parseReleaseTag } from './release-tag.ts';

// The three arguments, as the call gives them
const [tagText, changelogFile, outFile] = process.argv.slice(2);

// Says why nothing was written, on standard error, and ends with exit code 1
function fail(message: string): never {
  console.error(`x ${message}`);
  process.exit(1);
}

// 1. A call with exactly the three
if (tagText === undefined || !changelogFile || !outFile || process.argv.length !== 5) {
  console.error(
    'x Usage: bun packages/verify/src/release-notes-write.ts <tag> <changelog file> <out file>'
  );
  process.exit(2);
}

// 2. The tag, read
const parsed = parseReleaseTag(tagText);
if ('problem' in parsed) fail(parsed.problem);

// The tag's parts
const { tag } = parsed;

// 3. The changelog's text; a file that is not there or not readable is the world's state
let changelog: string;
try {
  changelog = readFileSync(changelogFile, 'utf8');
} catch (error) {
  fail(
    `the changelog ${changelogFile} could not be read: ${error instanceof Error ? error.message : error}`
  );
}

// 4. The section of the tag's base version: a candidate has its final version's section
const found = changelogSection(changelog, tag.base);
if ('problem' in found) fail(found.problem);

// The section's text
const { section } = found;

// 5. The page, written only now that every step before it has passed
try {
  writeFileSync(outFile, releaseNotes(tag, section));
} catch (error) {
  fail(`${outFile} could not be written: ${error instanceof Error ? error.message : error}`);
}

// 6. What was written, on standard error so that standard output holds only the two lines a
// workflow appends to its outputs
console.error(`✓ wrote the notes of ${tag.tag} to ${outFile}`);
console.log(`version=${tag.version}`);
console.log(`prerelease=${tag.candidate !== null}`);
