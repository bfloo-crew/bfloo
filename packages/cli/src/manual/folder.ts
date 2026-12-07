// `MANUAL_FOLDER`: the manual's folder for this build's own version, for what the CLI says about
// itself. It is a file of its own, not part of `constants.ts`, because it depends on the build's
// `VERSION`: the area table lists it apart so that `report` and `review`, which draw a record and
// must link the manual of the record's version, cannot import it (as of 2026-12-07)

import { VERSION } from '../version/version.ts';
import { manualFolder } from './page.ts';

/**
 * The folder of the user manual on GitHub, with its closing slash, at the ref of this build's
 * `VERSION` (the release's tag, or `main` for a development build): every link the help gives to
 * a page is this and the page's name, the manual's opening page or a command's own. A record's
 * links are never made from it: they follow the record's own version.
 */
export const MANUAL_FOLDER = manualFolder(VERSION);
