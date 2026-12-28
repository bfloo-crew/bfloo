// The settings of the licence texts: the file a build puts into the program, and where the manual
// says how to run bfloo with a changed Bun

import { MANUAL_PAGES } from '../manual/constants.ts';
import { manualPage } from '../manual/page.ts';
import { VERSION } from '../version/version.ts';

/**
 * The name of the file with the licence texts of everything inside the program: `scripts/build.ts`
 * puts it in, and `main.ts` finds it by this name among the program's own files.
 */
export const LICENCES_FILE = 'licences.json';

/**
 * Where the manual tells how to run bfloo with a changed Bun, as the LGPL, the licence of the
 * JavaScript engine inside, lets everybody do: its section of the page of `bfloo licenses`, at this
 * build's own version (`manualPage`).
 */
export const CHANGED_BUN_DOCS = manualPage(
  VERSION,
  MANUAL_PAGES.licenses,
  'run-bfloo-with-a-changed-bun'
);
