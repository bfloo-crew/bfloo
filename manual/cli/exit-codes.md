# Exit codes

Every `bfloo` command ends with a number, its exit code. A script reads it with `$?`, and a CI job
fails on any number but `0`. This page lists every number and which command ends with it. Each
command's page repeats its own part in its Exit codes section.

The codes tell four things apart, so a pipeline can react to each in its own way: a verdict of no
(`1`), a wrong call (`2`), a bug (`3`) and, for `review` and `gate`, a check that could not be
made (`4`).

| Code  | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`   | It did what was asked. [`init`](init.md) wrote the config, or showed it with `--dry-run`. [`env`](env.md) showed its report. [`ping`](ping.md) reached every database it checked. [`review`](review.md) found no danger that is not accepted. [`gate`](gate.md) let the deploy through. `--help` and `--version` end with `0`, and so does a bare `bfloo` in a sound project or outside any project.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `1`   | It fell short, or the answer is no. `init`: a project is here already, a folder or the config can't be read or written, you said no, or the input ended. `env`: `--env` names an environment with a variable not set, or no project is here. `ping`: a database can't be reached or is not PostgreSQL 15 to 18, or nothing could be checked. `env` and `ping`: no project. `env`, `ping` and a bare `bfloo`: the config can't be read or has problems. `review`: a finding is a danger that is not accepted. `gate`: the deploy is blocked (drift, or a danger not accepted). For `review` and `gate`, `1` is the verdict and nothing else.                                                                                                                                                                                                                                                                             |
| `2`   | The call was wrong: an unknown command or option, an option given twice, a value left out or bad. `--env` or `--db` names an environment or a database the config doesn't have. `review` and `gate`: `--migrate` left out, and `--base` for `review` or `--env` and `--deployed` for `gate` (a `gate` given `--base` is refused, and told to use `--deployed`), a `--time-limit` that is not a whole number of minutes from 1 to 35791, a `gate` `--pass-env` that holds an empty list, an empty name, a name that is no variable's, a libpq variable or a variable the target's connection reads, `--comment` and `--record` the same file; and for `review` a `--db` that is not a name by the config's rule. `init`: a database or environment name that breaks the rule, a `--dir` that is not a folder.                                                                                                            |
| `3`   | The Bfloo CLI crashed: a bug in it. It says so on stderr, with the stack, and asks you to report it with the command you ran.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `4`   | `review` or `gate` could not be made, so there is no verdict. Why is said on stderr as an error (what failed, where and why, one step to take), or with `--json` as a [problem](json.md#problems). Among the reasons: no git repository, a base (`review`), a deployed commit (`gate`) or a head that names no commit, Docker not running when it must start the database, a [`bfloo/accepted-dangers.yaml`](accepted-dangers.md#when-the-file-has-problems) with problems, a database that is not empty, a throwaway database that another run is using or that is not of the PostgreSQL major the replay is meant for, a migrate command that failed or ran out of time, a migrate command that made no tables, a file that could not be written (the report is printed first). For `gate` also: no project or a config with problems, and a target not set up here, unreachable, refused or not PostgreSQL 15 to 18. |
| `129` | The Bfloo CLI was stopped by `SIGHUP`, as when its terminal closes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `130` | It was stopped by `SIGINT`, as when you press Ctrl+C.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `143` | It was stopped by `SIGTERM`, as when a job is cancelled.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

The three signal codes are the number a shell gives a program ended by a signal: 128 plus the
signal's number. The Bfloo CLI stops what it was showing, gives the terminal back, and exits.

> **Note:** An unknown command or option, an option given twice and an option left without its
> value are told as text on stderr, even with `--json`: a script gets no JSON then. A value that
> breaks a rule, a missing required option, or an `--env` or `--db` the config lacks is an
> `invalid_option`, `unknown_environment` or `unknown_database` [problem](json.md#problems) in the
> document. It still ends with `2`.

## In a pipeline

A script that branches on what `bfloo review` found:

```bash
set +e
bfloo review --base origin/main --migrate "npm run migrate" --record bfloo-record.json
code=$?
set -e

case "$code" in
  0) echo "No danger fails this pull request." ;;
  1) echo "A danger nothing accepts: read the findings, then fix or discuss them."; exit 1 ;;
  4) echo "The review could not be made: the check itself needs attention."; exit 1 ;;
  *) echo "Wrong call or crash (exit $code)."; exit 1 ;;
esac
```

The `set +e` and `set -e` lines are for a script that stops on a failing command: without them,
`1` would end the script before the `case` could read it.

## See also

- [`review`](review.md#exit-codes) and [`gate`](gate.md#exit-codes), the two commands with a `4`.
- [JSON output](json.md), for the same outcomes as a document.
- [The GitHub Action](github-action.md#making-it-a-required-check), which maps these codes to its
  `outcome`.
