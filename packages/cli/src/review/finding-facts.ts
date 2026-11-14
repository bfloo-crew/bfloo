// A finding's facts as text, for the files that tell findings in words

import type { FindingFacts } from '../findings/types.ts';
import { inlineCode } from './inline-code.ts';

/**
 * A fact of a finding as text.
 *
 * @param finding - The finding, or anything with its facts.
 * @param key - The fact's key.
 * @returns The fact as text; empty text for a fact the finding lacks (a record from elsewhere).
 */
export function fact(finding: { facts: FindingFacts }, key: string): string {
  const value = finding.facts[key];
  return value === undefined || value === null ? '' : String(value);
}

/**
 * A fact of a finding in a code span.
 *
 * @param finding - The finding, or anything with its facts.
 * @param key - The fact's key.
 * @returns The span; `""` in a span for a fact the finding lacks.
 */
export function factCode(finding: { facts: FindingFacts }, key: string): string {
  return inlineCode(fact(finding, key));
}
