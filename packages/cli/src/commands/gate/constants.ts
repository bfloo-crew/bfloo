// The settings of `bfloo gate`: how many differences the text lists (the findings' cut is shared
// with `bfloo review`, in `report/constants.ts`), where a definition the gate cannot read is
// reported, and what its commands start from

/** The most drift changes the text lists; the rest are counted, and all are in the record. */
export const SHOWN_DRIFT = 20;

/**
 * Where a person reports a definition the gate cannot read (as of 2026-12-10): the repository's
 * issues, which the error's next step names.
 */
export const ISSUES_URL = 'https://github.com/bfloo-crew/bfloo/issues';

/** The entry of {@link GATE_ENVIRONMENT} that stands for every variable whose name starts `LC_`. */
export const LOCALE_ENTRY = 'LC_*';

/**
 * What the team's install and migrate commands start from at the gate (as of 2026-11-23), in the
 * order an error lists it, each only when the shell has it: the tools' own paths and settings
 * (`PATH`, `HOME`, `USER`, `SHELL`), the language and time (`LANG`, every `LC_*`, which `LC_*`
 * stands for, `TZ`), the temporary folder (`TMPDIR`), the terminal (`TERM`) and `CI`. Nothing else
 * of the deploy job's shell, which holds what deploys; `--pass-env` names more.
 */
export const GATE_ENVIRONMENT: readonly string[] = [
  'PATH',
  'HOME',
  'USER',
  'SHELL',
  'LANG',
  LOCALE_ENTRY,
  'TZ',
  'TMPDIR',
  'TERM',
  'CI'
];
