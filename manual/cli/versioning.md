# What 0.x keeps

The Bfloo CLI's version is three numbers, `0.2.0`. While the first number is `0`, the CLI is young:
this page says which of what you rely on stays the same from one release to the next, which may
change in any release, and how to pin the release you have tried. Each release's changes are in the
[changelog](https://github.com/bfloo-crew/bfloo/blob/main/CHANGELOG.md).

## What stays within 0.x

Within `0.x`, these keep working as they do now:

- **The exit codes** of [every command](exit-codes.md): `0`, `1`, `2`, `3` and `4`, and the codes
  of the three signals, `129`, `130` and `143`. A pipeline that branches on a code keeps working.
- **The GitHub Action's inputs and outputs** ([the lists](github-action.md#inputs)): a workflow
  that passes an input, or reads `outcome` or `record`, keeps working.
- **The fields of the JSON record** that `bfloo review --json` and `bfloo gate --json` print and
  `--record` writes ([the record](json.md#the-review-record)): their names, and where each sits.
  `format_version` is `1` today; [json.md](json.md#format-version) says when it changes. The
  two fields `checked` and `not_checked` are kept, and so is the meaning of each name inside
  them. The names inside them move: a name goes from `not_checked` to `checked` when the Bfloo
  CLI starts to read the whole kind, and a new name may be added to either list. A program that
  wants to know what a pass speaks for reads `checked`. A gate's `drift` entries that name a
  definition's difference keep `differences` and the fields of each item, `part`, `kind`,
  `before` and `after` ([what differs in a change](json.md#what-differs-in-a-change)); the parts
  and the kinds may grow, so a script ignores a part or a kind it does not know, and the words of
  `before` and `after` are not kept.

A field, an input, an output or an exit code may be added. None is removed or renamed without a
note in the release's changelog section, so a script that reads the fields it needs and ignores the
rest keeps working, and one that breaks says in the changelog why.

Not everything in the record is kept. The shape of each change beyond its `type` and the names of
its table and column, and the keys of a finding's `facts`, may change in any release
([what the page does not promise](json.md#what-is-not-promised-yet)). The documents of `init`,
`env` and `ping` are not kept either.

## What may change in any release

- **Every text the CLI prints:** messages, errors, the pull request comment's layout and the words
  of a finding's sentence. Read a code or a field, never a sentence.
- **The options of a command:** an option may be renamed or removed, or take another value. Run
  `bfloo <command> --help` after you update.
- **The words of the findings:** what a finding says, and how [the findings page](findings.md)
  explains it. A new finding code or problem kind may appear: a script should ignore a code it does
  not know.

## Pinning a version

Name the release you have tried, so that an update never reaches you by surprise.

- **The CLI.** Install a release with its tag, from the install script of that same release:

  ```bash
  curl -fsSL https://github.com/bfloo-crew/bfloo/releases/download/v0.2.0/install.sh | sh -s -- --version v0.2.0
  ```

  The plain install command takes the newest release, which is never a release candidate
  ([install a given version](install.md#install-a-given-version)).

- **The GitHub Action.** Name the release in `uses:`:

  ```yaml
  - uses: bfloo-crew/bfloo@v0.2.0
  ```

  A release's tag never moves once the release is published, so a pinned tag is as safe as a
  commit. The full hash of the release's commit works too, and gives the same build as its tag
  ([pinning the Action](github-action.md#pinning-the-action)).
  There is no `@v0` tag that follows the newest `0.x` release: a `0.x.0` release may change what
  `0.x` keeps, so you move to it by changing the tag yourself.

The Action and the CLI that your deploy job installs are pinned apart. To move to a new release,
change every `uses: bfloo-crew/bfloo@...` line and every `--version v...` in one pull request, with
the tag in the address of the install script, and read that release's section of the changelog
first.

## Which manual your CLI links to

A release of the CLI links the manual at its own tag, so the pages you open are the ones that match
the CLI that printed the link. This holds for every link the CLI gives: the help, the errors about
your config, the link of each finding in the terminal, in the pull request comment and in the
JSON record's `docs` field.

The config that `bfloo init` writes opens with a link to the config page. The CLI never rewrites
your file, so that link stays at the release that wrote the config, and the page it opens shows the
options that release knew. When a later release refuses a key, its own message links the page of
that later release.

A CLI built from source links the manual on the `main` branch, which holds the newest pages.

## Release candidates

Before a `0.x.0` release there may be release candidates, such as `v0.2.0-rc.1`. They are marked
pre-release on the releases page, and installed only by naming them (`--version v0.2.0-rc.1`),
never by the plain install command. A candidate is what the release will be, offered for trying: it
may change before the release it is a candidate for.

While a version is out only as a candidate, the commands on these pages name a tag that is not there
yet. Write the candidate's own tag in its place: in each `uses: bfloo-crew/bfloo@...` line, and in
the install command, both in the address of the script and after `--version`.

## 1.0.0

The `1.0.0` release will say what it keeps, on this page, and what `1.x` keeps from then on.
