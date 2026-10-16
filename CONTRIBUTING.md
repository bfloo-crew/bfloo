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
2. `bun install`, then make the change. Scripts run as `bun run <name>`: a bare `bun build` or
   `bun test` starts Bun's own bundler or test runner instead of the script.
3. `bun run verify` runs the checks of the code and the lockfile: your Bun version, the lockfile,
   formatting, types, lint and the tests, which build the CLI and run the binary. It prints a line
   per check and the output of any that failed; `bun run verify -v` shows everything. The pre-push
   hook runs it too.
4. Open the pull request against `main`. It is squash-merged, so its title becomes the commit on
   `main`: write it as a commit subject.

## What CI checks

As of 2026-10-16, while the repository is private and CI minutes are billed, CI runs once: when a
pull request opens, reopens or leaves draft. A later push is checked by the pre-push hook, and a
maintainer can run CI again from the Actions tab. Dependabot's pull requests are the exception:
CI runs on each of its pushes too, since no hook runs on GitHub's side.

It installs exactly what `bun.lock` says, fails on a known high or critical vulnerability in a
dependency or on a package version the pull request adds that is younger than seven days, checks
every line the pull request adds for credentials and every commit for a sign-off, and runs
`bun run verify`. It doesn't check commit message formats or the pull request's title.

GitHub runs no workflow for a pull request with a merge conflict. Once the conflict is resolved,
close and reopen the pull request to have it checked.

## What the git hooks do

- **Before each commit**, a check refuses anything shaped like a credential: an env file, a
  private key, a token, a database URL with a password. Then Prettier and ESLint fix the staged
  files and stage them again.
- **On each commit message**, a check holds the format and the sign-off below.
- **Before each push**, `bun run verify` runs, and the push waits for it to pass. A push that only
  deletes branches skips it.
- **After a checkout or a pull**, you are told when the dependencies changed, so you know to run
  `bun install`.

`git commit --no-verify` and `git push --no-verify` skip the hooks. Use them for a false alarm
only: a commit made that way after CI's one run reaches `main` with no credential or sign-off check
at all.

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
`git commit --amend -s` adds it to the last one, and `git rebase --signoff main` to every commit
of a branch. The commit hook lets a message whose subject starts with `Merge`, `Revert` or
`Initial commit` through without one, as Git writes those itself. CI looks closer: a `Merge`
subject passes only on a real merge, and a `Revert` one only with the `This reverts commit` line
`git revert` writes. A pull request Dependabot opens needs no sign-off.

## Licence

Bfloo is licensed under the Apache License 2.0 (`LICENSE`). A contribution you submit is licensed
under the same terms, as section 5 of the licence says.
