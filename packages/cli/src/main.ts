// The entry point of `bfloo`: reads what the process was given, runs it, writes what came back to
// each stream and exits with its code. Everything else is a value, worked out in `run`; the only
// things shown while a command works are its progress and its questions on stderr, which this
// file gives it and stops when the run is cut short. A signal ends every run through
// `process.exit`, so the commands the run started are stopped too

import { errorCode } from '@bfloo/error-code';
import {
  coloursOf,
  type Progress,
  progressOn,
  type ProgressOptions,
  promptOn,
  type Question,
  wantsLinks,
  wantsQuestions,
  widthOf
} from '@bfloo/terminal';

import { COMMANDS } from './commands/registry.ts';
import { LICENCES_FILE } from './licences/constants.ts';
import { SIGNAL_EXIT_CODES } from './output/constants.ts';
import { render } from './output/terminal.ts';
import { crashed } from './program/crash.ts';
import { run } from './program/run.ts';

// 1. The shell's variables, kept for the config's `{ env: NAME }`; then libpq's `PG*` variables
// are taken out of bfloo's own environment, as `pg` reads PGOPTIONS, PGPASSWORD and the rest for
// any option it isn't given, and a connection must be only what the config says
const shell = { ...process.env };
for (const name of Object.keys(process.env).filter((key) => key.startsWith('PG'))) {
  delete process.env[name];
}

// 2. A reader that stops early, as `bfloo --help | head -1` does, closes the pipe, before the run
// or during it, as a progress writes while it works. What is left unwritten is unwanted, and the
// run still ends with its own code: unheard, the closed pipe would end it with a stack trace and
// exit code 1, which says a check failed
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (error) => {
    if (errorCode(error) !== 'EPIPE') throw error;
  });
}

// 3. Each progress a command starts on stderr, kept so that a signal, a crash, or the process
// ending any other way stops it and gives the terminal's cursor back
const shown = new Set<Progress>();

// Stops every progress started, a running task shown stopped and the cursor given back
const stopProgress = () => {
  for (const made of shown) made.stop();
};

// 4. The questions a command may ask, only where a person can answer them: stdin and stderr both
// terminals, outside CI. stdin is read only once a question is asked, and let go as the run ends
const prompter = wantsQuestions({
  inputIsTTY: process.stdin.isTTY === true,
  outputIsTTY: process.stderr.isTTY === true,
  env: process.env
})
  ? promptOn(process.stdin, process.stderr, process.env)
  : undefined;

// 5. Each signal, handled for every run: it stops every progress and ends a waiting question's
// line, then exits with its code, even when the terminal is gone and writing to it fails, as after
// SIGHUP. A run that shows and asks nothing (`--json`) needs it too: the commands `runCommand`
// started are stopped by an 'exit' handler, which a process that a signal ends never runs. A signal
// the caller had set to be ignored (SIGHUP under `nohup`) ends the run as well. Then the process's
// end, however it comes, which stops every progress
for (const [signal, code] of SIGNAL_EXIT_CODES) {
  process.on(signal, () => {
    try {
      stopProgress();
      prompter?.close();
    } finally {
      process.exit(code);
    }
  });
}

process.on('exit', stopProgress);

// 6. What a command shows and asks with. A progress starts on stderr, as stderr can show it, and is
// kept so the handlers above stop it
const progress = (options?: ProgressOptions) => {
  const made = progressOn(process.stderr, process.env, options);
  shown.add(made);

  return made;
};

// Asks a command's question on stderr; none where no one can answer. A question while a progress
// still runs is a bug in the command: the spinner would redraw over the question's line
const ask =
  prompter === undefined
    ? undefined
    : <Value>(question: Question<Value>) => {
        if ([...shown].some((made) => made.running())) {
          throw new Error('A command asks only once its progress has finished or stopped.');
        }

        return prompter.ask(question);
      };

// The licence texts a build put into the program, as the one file of them (`scripts/build.ts`);
// none in a run from source, which has no files of its own inside
const licences = async () =>
  Bun.embeddedFiles.find((file) => 'name' in file && file.name === LICENCES_FILE)?.text();

// 7. The run, given only what it needs of the process. What it throws is a bug, which ends the
// run with exit code 3 and says so plainly, instead of Bun's own report and exit code 1. Then
// stdin let go, which a question read, so the process can end
const outcome = await run(process.argv.slice(2), COMMANDS, {
  cwd: process.cwd(),
  shell,
  progress,
  licences,
  ...(ask === undefined ? {} : { ask })
}).catch((error: unknown) => {
  stopProgress();
  return crashed(error);
});
prompter?.close();

// 8. What came back, written to each stream, in as many colours as that stream shows (none where
// it wants none), each line wrapped to its width (none for a pipe or a file), and in GitHub Actions
// with no line a workflow command (`render`)
for (const [stream, text] of [
  [process.stdout, outcome.stdout],
  [process.stderr, outcome.stderr]
] as const) {
  const isTTY = stream.isTTY === true;
  const width = widthOf({ isTTY, columns: stream.columns });
  const facts = { isTTY, env: process.env };
  const inActions = process.env.GITHUB_ACTIONS === 'true';
  stream.write(render(text, coloursOf(facts), width, wantsLinks(facts), inActions));
}

// 9. The exit code, set, never passed to process.exit: in Bun, an exit right after a large write
// to a pipe cuts the output short (seen at 64 KB and at 128 KB, Bun 1.4.3, 2026-10-18), while
// setting the code lets the process end once every write is out
process.exitCode = outcome.exitCode;
