# Working in this repository

A Bun workspace for the `bfloo` CLI. As of 2026-10-16 it holds only the shared tooling,
`packages/eslint-config` and `packages/typescript-config`; the CLI arrives next. `CONTRIBUTING.md`
covers setup, the checks and the sign-off.

## Commands

- `bun install` — installs the dependencies under `bunfig.toml`'s rules. `bun ci` installs exactly
  what `bun.lock` says, and fails when a `package.json` disagrees with it.
- `bun run check` — types, in each package with a `check` script. `bun run lint` — ESLint over
  every JS and TS file in the repository.
- `bun run format` writes Prettier's formatting; `bun run format:check` only checks it.
- One package: `bun run --filter <name> <script>`.

## Conventions

- Comments explain why, not what, at the density of the surrounding code. A comment that will go
  stale describes today and carries its date: "(as of 2026-10-16)". A comment a change makes false
  is fixed in the same change.
- Doc comments: how they are written here is in `docs/doc-comments.md`. Lint refuses an exported
  declaration without one (configs and specs aside), a parameter left out where others are
  documented, a tag other than `@typeParam`, `@param`, `@returns`, `@throws` and `@see` or one out
  of that order, and a doc on an enum member. Review checks that a doc is true, that its tables list
  every field and option, and what lint can't see, such as an object constant's keys and a
  factory's members.
- Deferred work is `TODO(scope): …` with a scope.
- No type assertions, no non-null `!` and no `any`: narrow `unknown` at runtime instead. Lint
  refuses `as` and `<T>` casts (`as const` and `satisfies` stay), `!`, `any` and
  `@ts-expect-error`.
- Imports are grouped under `// Packages` (from npm), `// Project packages` (the workspace's
  `@bfloo/*`) and `// Project` (relative paths), in that order.
- Test-only code lives in `src/test/` or a `*.fixtures.ts` file and opens with a `// Test only:`
  line saying what uses it. No other code under `src/` imports test-only files or `bun:test`,
  statically or with `import()`; specs and other test-only files may. `@bfloo/eslint-config`
  enforces it.
- A dependency is added only once its version is seven days old: `bunfig.toml` holds the wait, and
  `trustedDependencies` stays empty, so no dependency runs an install script.
- TypeScript stays on 6: typescript-eslint doesn't support 7 yet (as of 2026-10-16).
- Commits and PR titles are conventional commits of at most 75 characters, `type(scope): subject`,
  using the types in `.husky/commit-msg`. A breaking change adds `!`: `feat(cli)!: …`. Every commit
  made with `git commit` carries a `Signed-off-by` line (`git commit -s`, `CONTRIBUTING.md`).

## Branches

A branch is named `<type>/<topic>`, lowercase, after the commit type its PR title will have
(`chore/foundations`, `fix/hook-paths`). It branches from `main` and comes back through a
squash-merged PR, whose title becomes the commit on `main`.
