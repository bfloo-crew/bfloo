// Test only: every finding code as a list at run time, for every spec that runs a case per finding
// code

import { FINDINGS } from './registry.ts';
import { isFindingCode } from './severity.ts';
import type { FindingCode } from './types.ts';

/** Every finding code, once, in the order of the table of `registry.ts`. */
export const FINDING_CODES: readonly FindingCode[] = Object.keys(FINDINGS).filter(isFindingCode);
