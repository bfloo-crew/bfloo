// Prints the release's platforms for the release workflow's build job, which reads them line by
// line and so never holds a copy of the table. It runs as `bun
// packages/verify/src/release-targets-list.ts` with no argument and prints one line per platform
// of release-targets.ts, the fields of each separated by a tab (`releaseTargetLines` says which).
// Exit code: 0 with the lines on standard output, 2 for a wrong call

import { RELEASE_TARGETS, releaseTargetLines } from './release-targets.ts';

// 1. A call with no argument
if (process.argv.length !== 2) {
  console.error('x Usage: bun packages/verify/src/release-targets-list.ts');
  process.exit(2);
}

// 2. The table, a line for each platform
for (const line of releaseTargetLines(RELEASE_TARGETS)) console.log(line);
