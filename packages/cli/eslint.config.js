// The CLI's lint: the shared config, its one entry point, what each area of src/ may import and
// which modules, and the process and Bun kept to main.ts (docs/architecture.md)

import { join } from 'node:path';

import { areas } from '@bfloo/eslint-config/areas';
import { baseConfig } from '@bfloo/eslint-config/base';
import { entryPoints } from '@bfloo/eslint-config/entry-points';
import { TEST_FILES } from '@bfloo/eslint-config/test-only';

// What a file outside main.ts is told when it reaches for the process or for Bun's own APIs
const PROCESS =
  'Only main.ts reads the process and Bun: an area is given what it needs (docs/architecture.md).';

export default [
  ...baseConfig,
  entryPoints('src/main.ts'),
  areas({
    root: join(import.meta.dirname, 'src'),
    // Each area and the areas it may import: bfloo's first, then lib/'s, which import only lib/
    areas: {
      // `licences` for the name of the file it finds in the program (as of 2026-12-28)
      'main.ts': ['program', 'commands', 'licences', 'output'],
      // `version/version.ts` for the build's version, which a command stamps into the record it
      // makes (as of 2026-12-07); never `manual/folder.ts`, as a command's links to the manual
      // are made by the areas it calls
      commands: [
        'program',
        'version/version.ts',
        'project',
        'variables',
        'config',
        'snapshot',
        'replay',
        'diff',
        'findings',
        'acceptance',
        'review',
        'rows',
        'licences',
        'report',
        'pipeline',
        'output',
        'lib/git.ts',
        'lib/utils'
      ],
      // What the texts of `bfloo review` and `bfloo gate` share, as commands never import each
      // other, and how a record's findings, changes and drift are shown: the words, the tree's
      // parts, the marks and the comment's limits (as of 2026-11-23); `lib/git.ts` for a commit's
      // short form, which the pull request comment (as of 2026-11-22) shows beside each side's
      // name; `acceptance` for the file's path and the near misses a danger's row tells (as of
      // 2026-11-23); `manual` for each link to the manual, `manualPage` at the record's own
      // version, and `version` for the ref the comment's images are read at (as of 2026-12-07);
      // `project` for the config's file name (its constants.ts), which a gate's note of a key it
      // did not follow names (as of 2026-11-27); `lib/sql-on-one-line.ts` for a printed definition
      // shown on one line in the tree's rows. It leaves out `version/version.ts` and
      // `manual/folder.ts`, so it cannot read the build's version itself; a constant another area
      // builds from that version (`ACCEPTED_DANGERS_DOCS` of `acceptance`) it could still import,
      // and the follows-the-record specs of the comment and the two commands' reports catch that
      // (as of 2026-12-07)
      report: [
        'output',
        'review',
        'findings',
        'diff',
        'snapshot',
        'acceptance',
        'manual',
        'version',
        'project',
        'lib/git.ts',
        'lib/sql-on-one-line.ts'
      ],
      // What `bfloo review` and `bfloo gate` share, as commands never import each other
      // `project` and `acceptance` for the accepted dangers a run reads before it replays: the
      // project's folder in the repository, and the file read and checked there (as of 2026-11-23);
      // `diff` and `findings` for the step both commands take after the replay, comparing the two
      // snapshots and judging the changes (`judge.ts`, as of 2026-11-23); `acceptance` also for
      // the entries it matches to those findings; `manual` for the link of the error a migrate
      // command that made no tables ends with (as of 2026-11-23), made by `manualPage` of the
      // build's version (`version/version.ts`, as of 2026-12-07); `config` for the link to every
      // config option (its constants.ts), which a refusal of a major the config chose ends with
      // (as of 2026-11-25); `review` for the record's types (`RecordRun`, `RecordImage`), which the
      // facts of how a run was made are given in (as of 2026-11-30)
      pipeline: [
        'program',
        'manual',
        'version/version.ts',
        'config',
        'variables',
        'replay',
        'diff',
        'findings',
        'review',
        'project',
        'acceptance',
        'output',
        'lib/docker.ts',
        'lib/git.ts',
        'lib/process.ts',
        'lib/utils'
      ],
      // `config` for `config/constants.ts`: the link to every option, which a config's problems
      // end with (as of 2026-11-21); `manual` and `manual/folder.ts` for the manual's folder at
      // this build's version, which the help's `Manual` line and each command's page link to (as
      // of 2026-12-07); `version/version.ts` for the build's version, which `--version` and the
      // crash report print
      program: [
        'project',
        'config',
        'manual',
        'manual/folder.ts',
        'version/version.ts',
        'output',
        'lib/utils'
      ],
      // `lib/node-tree` for the stored expressions it reads once, each kept as a parsed tree and as
      // the string `bfloo review` compares (as of 2026-12-10)
      snapshot: ['lib/node-tree'],
      replay: ['snapshot', 'lib/command.ts', 'lib/git.ts', 'lib/worktree.ts'],
      // `lib/node-tree` for the walk that tells two stored trees the same across two databases
      // (`same-across.ts`, as of 2026-12-10)
      // `lib/sql-names.ts` for the names and constants the differences are told in, written as
      // `quote_ident` writes them (as of 2026-12-11)
      diff: ['snapshot', 'lib/node-tree', 'lib/sql-names.ts'],
      findings: ['diff'],
      // What a review record and a gate record are built from and read as JSON, and the sentence
      // and link each finding carries in it (as of 2026-11-23): it imports nothing that draws
      // text, `output`, `report` and `@bfloo/terminal` among them, so a program that only builds
      // and reads records (the delivery worker, later) may take it whole; `report` imports it.
      // The version of bfloo is an input, never imported here (`version/version.ts` is not on its
      // row, nor `manual/folder.ts`): a record's links follow the record's own version (as of
      // 2026-12-07); `manual` for `manualPage`, which makes each of them
      // `lib/sql-names.ts` for the names the equivalent SQL writes (as of 2026-12-11)
      review: ['diff', 'findings', 'snapshot', 'manual', 'lib/sql-names.ts'],
      // The rows of the target that a finding names, counted (as of 2026-12-10): the questions the
      // findings and the diff's changes give, under the target's names, and the SQL that asks them;
      // `review` for the record's `rows`; `lib/sql-names.ts` for the writing of names (`quoteIdent`,
      // `qualified`, as of 2026-12-11); `snapshot` for the deployed commit's tables, which the walk
      // back to the target's names is checked against; `lib/node-tree` for the columns a stored
      // expression or condition reads (`columns-read.ts`, as of 2026-12-11)
      rows: ['findings', 'diff', 'snapshot', 'review', 'lib/node-tree', 'lib/sql-names.ts'],
      // The licence texts of what is inside the program (as of 2026-12-28): the file a build puts
      // into it, which the build's scripts write and `bfloo licenses` reads; `manual` and
      // `version/version.ts` for the link to the manual at this build's version (`manualPage`)
      licences: ['manual', 'version/version.ts'],
      // Where the manual's pages are and the address of each at a version (`manualPage`), imported
      // by the areas that name a page; `version` for the ref a version reads at (as of 2026-12-07)
      manual: ['version'],
      // The one file of `manual/` that reads the build's version: `MANUAL_FOLDER`, the folder at
      // this build's own release, for what the CLI says about itself. Apart from `manual`, so
      // that the areas that draw a record (`report`, `review`) cannot import it (as of 2026-12-07)
      'manual/folder.ts': ['manual', 'version/version.ts'],
      // The rule that tells a release from a development build and the ref each reads at
      // (`releaseRef`, as of 2026-12-07): it imports nothing, and the areas that make a link to
      // a version of the repository's files import it
      version: [],
      // The build's own version, `VERSION`: apart from `version`, so that only the areas that say
      // what the CLI is of itself may read it, and what draws a record never does (as of
      // 2026-12-07)
      'version/version.ts': [],
      variables: ['config', 'project'],
      // `lib/process.ts` for the user running bfloo, whose configs above a folder are the only ones
      // it uses (as of 2026-12-24)
      project: ['config', 'lib/problems.ts', 'lib/git.ts', 'lib/process.ts', 'lib/utils'],
      // `manual` and `version/version.ts` for the link to the manual at this build's version
      // (`manualPage`, as of 2026-12-07), and `output` for the problem list's shape; `snapshot` for
      // the schemas no one lists (`OWN_SCHEMAS`, in its `constants.ts`), which the config refuses
      // to name too (as of 2026-11-28)
      config: [
        'manual',
        'version/version.ts',
        'output',
        'lib/yaml',
        'lib/problems.ts',
        'lib/utils',
        'snapshot'
      ],
      // The file of dangers a project accepts (as of 2026-11-23), read and checked as the config
      // is: `config` for the schema's helpers both files share (`strict`, `said`, the naming rule,
      // the schema's issues as problems) and for the name of the config's file in a message, which
      // `project` keeps; `findings` for the severity of a code that is no danger and for
      // `DangerCode`, the dangers of the findings' table (as of 2026-11-23); `manual` and
      // `version/version.ts` for the link to the manual at this build's version (`manualPage`, as
      // of 2026-12-07) and `output` for the problem list's shape; `lib/git.ts` for the file at a
      // commit; `review` for the types of an accepted danger in a record (`FileAcceptance`,
      // `MatchKind`: types only, the record's shape lives in `review`), which `accepting.ts` and
      // `match.ts` read (as of 2026-11-23)
      acceptance: [
        'config',
        'findings',
        'review',
        'project',
        'manual',
        'version/version.ts',
        'output',
        'lib/git.ts',
        'lib/yaml',
        'lib/problems.ts',
        'lib/utils'
      ],
      output: ['lib/problems.ts'],
      'lib/yaml': ['lib/problems.ts', 'lib/utils'],
      // A stored expression's text form (`pg_node_tree`) read, each node's fields per PostgreSQL
      // major, and the walk that normalizes a tree with the keys its caller gives: it knows
      // nothing of bfloo and imports nothing (as of 2026-12-10)
      'lib/node-tree': [],
      // A name as PostgreSQL's `quote_ident` writes it, a qualified name and a string literal; it
      // knows nothing of bfloo (as of 2026-12-11)
      'lib/sql-names.ts': ['lib/sql-keywords.ts'],
      // The keywords `quote_ident` quotes, held against the server's own list (as of 2026-12-11)
      'lib/sql-keywords.ts': [],
      // A definition PostgreSQL printed on several lines, put on one; it knows nothing of bfloo
      'lib/sql-on-one-line.ts': [],
      // `lib/programs.ts` for where the program is, found once and kept (as of 2026-12-24)
      'lib/git.ts': ['lib/programs.ts'],
      'lib/command.ts': [],
      'lib/docker.ts': ['lib/programs.ts'],
      'lib/programs.ts': [],
      // `lib/process.ts` for whether the run that made a worktree is still there (as of 2026-11-23)
      'lib/worktree.ts': ['lib/git.ts', 'lib/process.ts'],
      'lib/process.ts': [],
      'lib/problems.ts': [],
      'lib/utils': []
    },
    // Each command's folder is its own: commands share code through an area, never each other
    separate: ['commands'],
    // Every module a runtime import may name, with the areas that may; one not listed is refused
    modules: {
      // The workspace's own: what a stream shows, its looks, safe text, the spinner and questions;
      // `report` for `displayWidth`, which sizes the rule above and below the entries to paste in
      // the terminal to the widest entry as it is drawn (as of 2026-11-30)
      // `pipeline` and `replay` for `withoutEscapes`, which takes a tool's colour codes out of
      // the output they keep and say, so a secret is blanked whole and a line of codes alone is no
      // output (as of 2026-11-22)
      '@bfloo/terminal': ['main.ts', 'output', 'commands', 'report', 'pipeline', 'replay'],
      // The workspace's own: connecting to a database, the settings of one, and what PostgreSQL
      // defines (TLS modes, schemes, the default port)
      '@bfloo/database': [
        'commands',
        'config',
        'pipeline',
        'replay',
        'rows',
        'snapshot',
        'variables'
      ],
      // The workspace's own: an error's code, and the system's codes for a file in words; `rows`
      // for the words of a SQLSTATE (`conditionOf`), which a count that failed on a row says in
      // place of the server's message (as of 2026-12-11)
      '@bfloo/error-code': [
        'lib/git.ts',
        'lib/programs.ts',
        'main.ts',
        'pipeline',
        'program',
        'project',
        'rows',
        'variables'
      ],
      // The workspace's own: a sentence whose paths, variables, commands and keys are marked;
      // `rows` for the words of a count that could not be made, which the text shows beside the
      // finding (as of 2026-12-10)
      '@bfloo/words': [
        'acceptance',
        'commands',
        'config',
        'lib/yaml',
        'output',
        'pipeline',
        'program',
        'project',
        'replay',
        'report',
        'rows',
        'snapshot',
        'variables'
      ],
      // Programs started: git, as the person has it installed (lib/git.ts), docker for the
      // throwaway database (lib/docker.ts), the team's own commands (lib/command.ts), and macOS's
      // `sysctl`, which says the place a process's id belongs to (lib/process.ts, as of
      // 2026-12-23); nothing else starts one
      'node:child_process': ['lib/git.ts', 'lib/docker.ts', 'lib/command.ts', 'lib/process.ts'],
      // The password of the throwaway database bfloo starts, made at random, and the place of a
      // process, hashed (lib/process.ts, as of 2026-12-23)
      'node:crypto': ['pipeline', 'lib/process.ts'],
      // The files `bfloo review` and `bfloo gate` write (--comment, --summary, --record) are the commands' own,
      // written through `pipeline`, which also reads a `.git` file that may point nowhere
      // (`pipeline/repository.ts`, as of 2026-11-22). `lib/process.ts` reads the two files of
      // Linux that say the place a process's id belongs to (as of 2026-12-23),
      // `lib/programs.ts` looks for a program on the PATH, and `lib/git.ts` for the `.git` of the
      // repository git found (both as of 2026-12-24)
      'node:fs': [
        'project',
        'variables',
        'lib/git.ts',
        'lib/process.ts',
        'lib/programs.ts',
        'lib/worktree.ts',
        'commands',
        'pipeline'
      ],
      // The temporary folder checkouts are made in
      'node:os': ['lib/worktree.ts'],
      'node:path': [
        'program',
        'project',
        'lib/git.ts',
        'lib/programs.ts',
        'lib/worktree.ts',
        'commands',
        'pipeline'
      ],
      // Stopping a command's process group (lib/command.ts), and whether another bfloo process
      // runs and this process's own id and place, which mark the throwaway containers and the
      // worktrees' folders (lib/process.ts alone, as of 2026-12-23); the `process` global stays
      // main.ts's
      'node:process': ['lib/command.ts', 'lib/process.ts'],
      'node:util': ['program', 'variables'],
      yaml: ['lib/yaml'],
      zod: ['config', 'acceptance', 'licences']
    }
  }),
  // Only main.ts reads the process; `no-restricted-globals` is set nowhere else (as of 2026-10-19)
  {
    files: ['src/**'],
    ignores: [...TEST_FILES, 'src/main.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'process', message: PROCESS },
        { name: 'Bun', message: PROCESS }
      ]
    }
  }
];
