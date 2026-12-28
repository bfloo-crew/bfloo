// The settings of where the user manual is: what every link to a page of it is made from, which
// does not depend on the build (as of 2026-12-07)

/**
 * The address of the repository's files on GitHub, without a ref: a link to a file is this, the
 * ref (`releaseRef`), and the file's path, until the manual has a site (as of 2026-12-07).
 */
export const BLOB_ADDRESS = 'https://github.com/bfloo-crew/bfloo/blob';

/** The folder of the user manual in the repository, from its root, without a closing slash. */
export const MANUAL_PATH = 'manual/cli';

/**
 * Every page of the manual the CLI links to, by what it is, with its file name (as of 2026-12-07):
 * `index` the page that opens the manual, `config` every config option, `findings` what each
 * finding means, `acceptedDangers` how to accept a danger, `migrateCommand` the migrate command
 * a run needs, `howItWorks` what a run reads and what it does not (as of 2026-12-23) and
 * `licenses` the licences of what is inside the program (as of 2026-12-28), the one page of a
 * command that is linked at a section of it. Each command's own page is its name and `.md`
 * (`review.md`), made by the help.
 */
export const MANUAL_PAGES = {
  index: 'README.md',
  config: 'config.md',
  howItWorks: 'how-it-works.md',
  findings: 'findings.md',
  acceptedDangers: 'accepted-dangers.md',
  migrateCommand: 'migrate-command.md',
  licenses: 'licenses.md'
} as const;
