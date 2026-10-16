# Contributing

Thanks for helping with Bfloo. This page covers what you need, the checks a change passes, and the
sign-off every commit carries.

## What you need

- **Bun**, at exactly the version `packageManager` names in `package.json` (1.4.3 as of
  2026-10-16): [installation](https://bun.com/docs/installation). Bun installs the dependencies,
  runs the scripts and the tests, and compiles the CLI.
- **Node**, at the version in `.nvmrc`, for ESLint, Prettier and the type checker, which run on
  Node.
- **Git.** `bun install` sets up the repository's git hooks.

## Making a change

1. Branch from `main`, named `<type>/<topic>` after the commit type of the change:
   `fix/hook-paths`, `docs/contributing`.
2. `bun install`, then make the change.
3. Before you open a pull request, run `bun run check`, `bun run lint`, `bun run format:check`
   and `bun run test`. The tests build the CLI and run the binary, so they cover the build too.
4. Open the pull request against `main`. It is squash-merged, so its title becomes the commit on
   `main`: write it as a commit subject.

## What the git hooks do

- **Before each commit**, a check refuses anything shaped like a credential: an env file, a
  private key, a token, a database URL with a password. Then Prettier and ESLint fix the staged
  files and stage them again.
- **On each commit message**, a check holds the format and the sign-off below.
- **After a checkout or a pull**, you are told when the dependencies changed, so you know to run
  `bun install`.

`git commit --no-verify` skips the hooks. Use it for a false alarm only.

## Commit messages

A conventional commit of at most 75 characters, `type(scope): subject`:
`fix(hooks): find Bun on Windows`. The types are listed in `.husky/commit-msg`. A breaking change
adds `!`: `feat(cli)!: drop the old flag`.

## Sign-off

Every commit you make with `git commit` is signed off under the
[Developer Certificate of Origin](https://developercertificate.org/) (DCO): by adding a
`Signed-off-by` line, you certify that you wrote the change, or otherwise have the right to submit
it under this project's licence. There is no separate agreement to sign.

```bash
git commit -s
```

`-s` adds the line from your git name and email: `Signed-off-by: Ada Lovelace <ada@example.com>`.
Use a name and email you can be reached at. The commit hook refuses a commit without the line;
`git commit --amend -s` adds it to the last one. A message whose subject starts with `Merge`,
`Revert` or `Initial commit`, as Git writes them itself, is let through without one.

## Licence

Bfloo is licensed under the Apache License 2.0 (`LICENSE`). A contribution you submit is licensed
under the same terms, as section 5 of the licence says.
