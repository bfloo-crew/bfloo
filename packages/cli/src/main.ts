// The entry point of `bfloo`: reads what the process was given, runs it, writes what came back to
// each stream and exits with its code. Everything else is a value, worked out in `run`; the one
// thing written while a command works is its progress on stderr, which this file starts for it
// and stops when the run is cut short

import { type Progress, progressOn, type ProgressOptions, wantsColour } from '@bfloo/terminal';

import { COMMANDS } from './commands/registry.ts';
import { errorCode } from './lib/utils/error-code.ts';
import { render } from './output/terminal.ts';
import { crashed } from './program/crash.ts';
import { run } from './program/run.ts';

// The signals that cut a run short, each with the exit code a shell gives it, 128 and its number
const SIGNALS = [
  ['SIGINT', 130],
  ['SIGTERM', 143],
  ['SIGHUP', 129]
] as const;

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
    if (errorCode(error) !== 'EPIPE') {
      throw error;
    }
  });
}

// 3. Each progress a command starts on stderr, kept so that a signal, a crash, or the process
// ending any other way stops it and gives the terminal's cursor back
const shown = new Set<Progress>();

// Stops every progress started, a running task shown stopped and the cursor given back
const stopProgress = () => {
  for (const made of shown) {
    made.stop();
  }
};

// Starts a progress on stderr for a command, as stderr can show it. The first one starts the
// watch: a signal stops every progress, then ends the run with its code, an exit safe after the
// few bytes `stop` writes; and the process's end stops them too, whatever ended it. A run that
// shows no progress is left to the runtime's own handling, as before
const progress = (options?: ProgressOptions) => {
  // The watch, set once: a signal's exit kept even when the terminal is gone and writing the
  // stopped lines fails, as after SIGHUP
  if (shown.size === 0) {
    for (const [signal, code] of SIGNALS) {
      process.on(signal, () => {
        try {
          stopProgress();
        } finally {
          process.exit(code);
        }
      });
    }
    process.on('exit', stopProgress);
  }

  // The progress, kept for the watch
  const made = progressOn(process.stderr, process.env, options);
  shown.add(made);
  return made;
};

// 4. The run, given only what it needs of the process. What it throws is a bug, which ends the
// run with exit code 3 and says so plainly, instead of Bun's own report and exit code 1
const outcome = await run(process.argv.slice(2), COMMANDS, {
  cwd: process.cwd(),
  shell,
  progress
}).catch((error: unknown) => {
  stopProgress();
  return crashed(error);
});

// 5. What came back, written to each stream, in colour only where that stream wants it
for (const [stream, text] of [
  [process.stdout, outcome.stdout],
  [process.stderr, outcome.stderr]
] as const) {
  stream.write(render(text, wantsColour({ isTTY: stream.isTTY === true, env: process.env })));
}

// 6. The exit code, set, never passed to process.exit: in Bun, an exit right after a large write
// to a pipe cuts the output short (seen at 64 KB and at 128 KB, Bun 1.4.3, 2026-10-18), while
// setting the code lets the process end once every write is out
process.exitCode = outcome.exitCode;
