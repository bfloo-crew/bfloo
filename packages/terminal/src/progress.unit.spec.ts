// `createProgress` on a terminal and off one: a task's snake, each way it ends and the mark that
// takes its place, a progress finished or stopped, several tasks at once, a terminal too narrow or
// too short, and what a stream that can't show motion, or colour, gets instead

import { describe, expect, test } from 'bun:test';

import { createProgress, type ProgressOptions } from './progress.ts';
import { clock, screen } from './test/screen.ts';
import type { Colours } from './types.ts';

// A progress on a screen and a clock of the spec's own, the stream's facts as given: motion, and
// no colour, unless said otherwise
function onScreen(
  options: ProgressOptions = {},
  stream: { motion?: boolean; colours?: Colours; columns?: number; rows?: number } = {}
) {
  const shown = screen();
  const time = clock();
  let raw = '';
  const progress = createProgress(
    {
      write: (text) => {
        raw += text;
        shown.write(text);
      },
      motion: stream.motion ?? true,
      colours: stream.colours ?? 0,
      columns: () => stream.columns,
      rows: () => stream.rows
    },
    { ...options, schedule: time.schedule }
  );
  return { progress, shown, time, raw: () => raw };
}

// Everything written to a stream that can't show motion, as it is, in as many colours as given
function written(options: ProgressOptions = {}, colours: Colours = 0) {
  let text = '';
  const progress = createProgress(
    { write: (more) => (text += more), motion: false, colours, columns: () => 10 },
    options
  );
  return { progress, text: () => text };
}

// More frames than any snake takes to finish its pass and show its mark: a pass of twelve, and
// the frames tasks start apart
const SETTLED = 30;

describe('createProgress, on a terminal', () => {
  test('draws a task as its snake and its text, the cursor hidden, and moves the snake each frame', () => {
    const { progress, shown, time } = onScreen();

    progress.task('Pulling PostgreSQL 16…');
    const first = shown.lines();
    time.tick(2);

    expect({ first, later: shown.lines(), hidden: shown.cursorHidden() }).toEqual({
      first: ['⠁ Pulling PostgreSQL 16…'],
      later: ['⠙ Pulling PostgreSQL 16…'],
      hidden: true
    });
  });

  test("redraws a task's text when it changes", () => {
    const { progress, shown, time } = onScreen();
    const task = progress.task('Connecting…');

    task.update('Reading the server…');
    time.tick();

    expect(shown.lines()).toEqual(['⠉ Reading the server…']);
  });

  test("keeps an ended task's words when it is updated after", () => {
    const { progress, shown, time } = onScreen();
    const task = progress.task('Pulling…');
    task.succeed('Pulled.');

    task.update('Something else…');
    time.tick(SETTLED);

    expect(shown.lines()).toEqual(['✓ Pulled.']);
  });

  test.each([
    { ending: 'succeed', said: 'Pulled in 14 s', line: '✓ Pulled in 14 s' },
    { ending: 'warn', said: 'Pulled, from a mirror', line: '⚠ Pulled, from a mirror' },
    {
      ending: 'fail',
      said: "Couldn't pull: the network is down",
      line: "✗ Couldn't pull: the network is down"
    },
    { ending: 'skip', said: 'Nothing to pull', line: '– Nothing to pull' }
  ] as const)(
    'settles a task that ends with $ending into its mark and its words',
    ({ ending, said, line }) => {
      const { progress, shown, time } = onScreen();
      const task = progress.task('Pulling…');

      task[ending](said);
      time.tick(SETTLED);

      expect({ lines: shown.lines(), running: time.running() }).toEqual({
        lines: [line],
        running: false
      });
    }
  );

  // A pass is twelve frames, the last blank: ended on the first, the snake goes on through its
  // pass, the cell shows blank on the twelfth, and the mark takes its place on the next
  test('lets the snake of an ended task finish its pass, a blank frame, then shows its mark', () => {
    const { progress, shown, time } = onScreen();
    progress.task('Pulling…').succeed('Pulled.');

    time.tick(10);
    const passing = shown.lines();
    time.tick();
    const blank = shown.lines();
    time.tick();

    expect({ passing, blank, then: shown.lines() }).toEqual({
      passing: ['⡀ Pulling…'],
      blank: ['⠀ Pulling…'],
      then: ['✓ Pulled.']
    });
  });

  test('shows the mark on the next frame for a task ended while its cell shows blank', () => {
    const { progress, shown, time } = onScreen();
    const task = progress.task('Pulling…');
    time.tick(11);
    const blank = shown.lines();

    task.succeed('Pulled.');
    time.tick();

    expect({ blank, then: shown.lines() }).toEqual({ blank: ['⠀ Pulling…'], then: ['✓ Pulled.'] });
  });

  test('lets each of two tasks finish its own pass, their snakes apart', () => {
    const { progress, shown, time } = onScreen();
    progress.task('One…', 'a ').succeed('One.');
    progress.task('Two…', 'b ').succeed('Two.');

    time.tick(8);
    const apart = shown.lines();
    time.tick(SETTLED);

    expect({ apart, then: shown.lines() }).toEqual({
      apart: ['a ⣠ One…', 'b ⠀ Two…'],
      then: ['a ✓ One.', 'b ✓ Two.']
    });
  });

  test('holds the text in place: a running task and an ended one start their text at one column', () => {
    const { progress, shown, time } = onScreen();
    progress.task('Pulling…', 'one  ');
    progress.task('Pulling…', 'two  ').succeed('Pulled.');

    time.tick(SETTLED);

    expect(shown.lines().map((line) => line.indexOf('Pull'))).toEqual([7, 7]);
  });

  test('draws several tasks, and a line between them, each under the lines before it, their snakes apart', () => {
    const { progress, shown } = onScreen();

    progress.line('local');
    progress.task('Connecting…', '  main  ');
    progress.line('production');
    progress.task('Connecting…', '  stats ');

    expect(shown.lines()).toEqual([
      'local',
      '  main  ⠁ Connecting…',
      'production',
      '  stats ⠛ Connecting…'
    ]);
  });

  test('cuts a line too long for the terminal, so it never wraps onto the next', () => {
    const { progress, shown } = onScreen({}, { columns: 20 });

    progress.task('Pulling PostgreSQL 16 (about 115 MB)…');

    // Nineteen columns: one is left free, as a line that fills the last wraps on some terminals
    expect(shown.lines()).toEqual(['⠁ Pulling PostgreS…']);
  });

  test('cuts a label too long for the terminal, its snake still shown', () => {
    const { progress, shown } = onScreen({}, { columns: 12 });

    progress.task('Connecting…', 'a-very-long-database-name ');

    expect(shown.lines()).toEqual(['a-very-… ⠁ ']);
  });

  // `script`'s terminal, and others, give a width of 0
  test('cuts nothing on a terminal that gives a width of 0', () => {
    const { progress, shown } = onScreen({}, { columns: 0 });

    progress.task('Pulling PostgreSQL 16 (about 115 MB)…');

    expect(shown.lines()).toEqual(['⠁ Pulling PostgreSQL 16 (about 115 MB)…']);
  });

  test('shows a tab as a space, as a terminal draws a tab as wide as it likes', () => {
    const { progress, shown } = onScreen();

    progress.task('a\tb');

    expect(shown.lines()).toEqual(['⠁ a b']);
  });

  test('shows a control character in a text as its code, never acting on it', () => {
    const { progress, shown } = onScreen();

    progress.task('a\x1b[2Jb');

    expect(shown.lines()).toEqual(['⠁ a\\u001b[2Jb']);
  });

  test('throws when a task ends a second time', () => {
    const { progress } = onScreen();
    const task = progress.task('Pulling…');
    task.succeed('Pulled.');

    expect(() => task.fail('Failed.')).toThrow(
      new Error('A task ends once: "Pulling…" has ended already.')
    );
  });
});

describe('createProgress, on a terminal too short for its lines', () => {
  test('erases what it drew and writes each line once instead, as a redraw cannot reach above the screen', () => {
    const { progress, shown, time } = onScreen({}, { rows: 3 });
    progress.line('local');
    const first = progress.task('Connecting…', 'one ');
    first.succeed('Reachable.');

    progress.task('Connecting…', 'two ');
    time.tick(SETTLED);

    expect({ lines: shown.lines(), hidden: shown.cursorHidden() }).toEqual({
      lines: ['local', 'one ✓ Reachable.', 'two   Connecting…'],
      hidden: false
    });
  });
});

describe('createProgress, transient, on a terminal too short for its lines', () => {
  test('erases what it drew and writes nothing more, as what follows shows the same', () => {
    const { progress, shown } = onScreen({ transient: true }, { rows: 3 });
    progress.line('local');
    progress.task('Connecting…', 'one ');

    progress.task('Connecting…', 'two ');

    expect({ lines: shown.lines(), hidden: shown.cursorHidden() }).toEqual({
      lines: [],
      hidden: false
    });
  });
});

describe('running', () => {
  test('says a progress runs until it has finished, while finish waits for its tasks too', async () => {
    const { progress, time } = onScreen();
    const made = progress.running();
    progress.task('Pulling…').succeed('Pulled.');
    const finishing = progress.finish();
    const settling = progress.running();

    time.tick(SETTLED);
    await finishing;

    expect([made, settling, progress.running()]).toEqual([true, true, false]);
  });

  test('says a stopped progress no longer runs', () => {
    const { progress } = onScreen();
    progress.task('Pulling…');

    progress.stop();

    expect(progress.running()).toBe(false);
  });
});

describe('finish', () => {
  test('waits for every task to give way to its mark, then gives the cursor back, the lines kept', async () => {
    const { progress, shown, time } = onScreen();
    progress.task('Pulling…').succeed('Pulled.');
    let finished = false;
    const finishing = progress.finish().then(() => {
      finished = true;
    });

    time.tick(3);
    await Promise.resolve();
    const early = finished;
    time.tick(SETTLED);
    await finishing;

    expect({ early, lines: shown.lines(), hidden: shown.cursorHidden() }).toEqual({
      early: false,
      lines: ['✓ Pulled.'],
      hidden: false
    });
  });

  test('erases the lines of a transient progress, for what is written next', async () => {
    const { progress, shown, time } = onScreen({ transient: true });
    progress.line('local');
    progress.task('Connecting…', '  main  ').succeed('Reachable.');
    const finishing = progress.finish();

    time.tick(SETTLED);
    await finishing;

    expect({ lines: shown.lines(), hidden: shown.cursorHidden() }).toEqual({
      lines: [],
      hidden: false
    });
  });

  test('finishes a progress of lines alone at once, the cursor given back', async () => {
    const { progress, shown } = onScreen();
    progress.line('local');

    await progress.finish();

    expect({ lines: shown.lines(), hidden: shown.cursorHidden() }).toEqual({
      lines: ['local'],
      hidden: false
    });
  });

  test('refuses a line or a task once finished, which would bring its lines back', async () => {
    const { progress } = onScreen();
    await progress.finish();
    await progress.finish();

    expect(() => progress.line('later')).toThrow(
      new Error('This progress has finished or stopped: start another for more lines.')
    );
  });
});

describe('stop', () => {
  test('shows each running task stopped, its suffix kept, stops the frames, and gives the cursor back', () => {
    const { progress, shown, time } = onScreen({}, { columns: 30 });
    progress.task('Pulled.').succeed('Pulled.');
    time.tick(SETTLED);
    progress.task('Pulling PostgreSQL 16…');

    progress.stop();

    expect({
      lines: shown.lines(),
      hidden: shown.cursorHidden(),
      running: time.running()
    }).toEqual({
      lines: ['✓ Pulled.', '■ Pulling PostgreS… (stopped)'],
      hidden: false,
      running: false
    });
  });

  test('shows a task that ended but was still finishing its pass with its mark, not as stopped', () => {
    const { progress, shown } = onScreen();
    progress.task('Connecting…').succeed('Reachable.');

    progress.stop();

    expect(shown.lines()).toEqual(['✓ Reachable.']);
  });

  test('ignores a task ended after it, and a second stop', () => {
    const { progress, shown } = onScreen();
    const task = progress.task('Connecting…');
    progress.stop();

    task.succeed('Reachable.');
    progress.stop();

    expect(shown.lines()).toEqual(['■ Connecting (stopped)']);
  });

  // main.ts stops every progress as the process ends, one that finished normally among them
  test('writes nothing after a finish, the lines left as they were', async () => {
    const { progress, raw, time } = onScreen();
    progress.task('Pulling…').succeed('Pulled.');
    const finishing = progress.finish();
    time.tick(SETTLED);
    await finishing;
    const before = raw();

    progress.stop();

    expect(raw()).toBe(before);
  });

  test('keeps its stopped lines on a transient progress whose finish was waiting', async () => {
    const { progress, shown } = onScreen({ transient: true });
    progress.task('Connecting…');
    const finishing = progress.finish();

    progress.stop();
    await finishing;

    expect(shown.lines()).toEqual(['■ Connecting (stopped)']);
  });

  test('lets a waiting finish go', async () => {
    const { progress } = onScreen();
    progress.task('Pulling…');
    const finishing = progress.finish();

    progress.stop();

    expect(await finishing).toBeUndefined();
  });
});

describe('createProgress, where the stream shows no motion', () => {
  test("writes a task's running text once, then the line it ends with, uncut and with no code", async () => {
    const { progress, text } = written();
    const task = progress.task('Pulling PostgreSQL 16…');
    task.update('Still pulling…');

    task.succeed('Pulled in 14 s');
    await progress.finish();

    expect(text()).toBe('  Pulling PostgreSQL 16…\n✓ Pulled in 14 s\n');
  });

  test('writes a stopped task as stopped', () => {
    const { progress, text } = written();
    progress.task('Pulling…');

    progress.stop();

    expect(text()).toBe('  Pulling…\n■ Pulling (stopped)\n');
  });

  test('writes nothing for a transient progress, as what follows shows the same', async () => {
    const { progress, text } = written({ transient: true });
    progress.line('local');
    progress.task('Connecting…').succeed('Reachable.');

    await progress.finish();

    expect(text()).toBe('');
  });
});

describe('createProgress, in colour', () => {
  test('paints each mark in its colour, a skipped text grey, a heading bold', () => {
    const { progress, text } = written({}, 16);

    progress.line('local', 'bold');
    progress.task('One…').succeed('One.');
    progress.task('Two…').warn('Two.');
    progress.task('Three…').fail('Three.');
    progress.task('Four…').skip('Four.');

    expect(
      text()
        .split('\n')
        .filter((line) => !line.startsWith(' '))
    ).toEqual([
      '\x1b[1mlocal\x1b[22m',
      '\x1b[32m✓\x1b[39m One.',
      '\x1b[33m⚠\x1b[39m Two.',
      '\x1b[31m✗\x1b[39m Three.',
      '\x1b[90m–\x1b[39m \x1b[90mFour.\x1b[39m',
      ''
    ]);
  });

  test('paints the snake cyan, and a stopped task grey, on a terminal', () => {
    const { progress, raw } = onScreen({}, { colours: 256 });
    progress.task('One…');

    progress.stop();

    expect(raw()).toBe(
      '\x1b[?25l\r\x1b[2K\x1b[36m⠁\x1b[39m One…\n' +
        '\x1b[1A\r\x1b[2K\x1b[90m■\x1b[39m \x1b[90mOne (stopped)\x1b[39m\n' +
        '\x1b[?25h'
    );
  });
});

// A checklist's time: what the clock says when each task starts and ends is the spec's to set
function atTimes(options: ProgressOptions, stream: Parameters<typeof onScreen>[1] = {}) {
  let ms = 0;
  const on = onScreen({ ...options, checklist: true, now: () => ms }, stream);
  return { ...on, at: (next: number) => (ms = next) };
}

describe('createProgress, as a checklist, on a terminal', () => {
  test('shows the time an ended task took, dim, at the right edge', () => {
    const { progress, shown, time, at } = atTimes({}, { columns: 40 });
    const task = progress.task('Replaying…');

    at(2100);
    task.succeed('Replayed.');
    time.tick(SETTLED);

    expect(shown.lines()).toEqual([`✓ Replayed.${' '.repeat(24)}2.1s`]);
    expect(shown.lines()[0]?.length).toBe(39);
  });

  test('shows a time over a minute as minutes and seconds', () => {
    const { progress, shown, time, at } = atTimes({}, { columns: 30 });
    const task = progress.task('Pulling…');

    at(63_000);
    task.succeed('Pulled.');
    time.tick(SETTLED);

    expect(shown.lines()).toEqual([`✓ Pulled.${' '.repeat(14)}1m 03s`]);
  });

  test('counts a task from when it started, not from when the progress did', () => {
    const { progress, shown, time, at } = atTimes({}, { columns: 30 });
    const first = progress.task('One…');
    at(1000);
    first.succeed('One.');
    const second = progress.task('Two…');
    at(1500);
    second.fail('Two.');
    time.tick(SETTLED);

    expect(shown.lines()).toEqual([`✓ One.${' '.repeat(19)}1.0s`, `✗ Two.${' '.repeat(19)}0.5s`]);
  });

  test('keeps the time two spaces from the words where the terminal gives no width', () => {
    const { progress, shown, time, at } = atTimes({});
    const task = progress.task('Pulling…');

    at(400);
    task.warn('Pulled.');
    time.tick(SETTLED);

    expect(shown.lines()).toEqual(['⚠ Pulled.  0.4s']);
  });

  test('cuts long words to leave room for the time, two spaces between', () => {
    const { progress, shown, time, at } = atTimes({}, { columns: 20 });
    const task = progress.task('Pulling…');

    at(2100);
    task.succeed('Pulled a very long image name');
    time.tick(SETTLED);

    expect(shown.lines()).toEqual(['✓ Pulled a v…  2.1s']);
  });

  test('shows the time a running task has run, ticking each frame, at the right edge', () => {
    const { progress, shown, time, at } = atTimes({}, { columns: 30 });
    progress.task('Testing…');

    const first = shown.lines();
    at(1200);
    time.tick(1);
    const second = shown.lines();
    at(63_000);
    time.tick(1);

    expect({ first, second, third: shown.lines() }).toEqual({
      first: [`⠁ Testing…${' '.repeat(15)}0.0s`],
      second: [`⠉ Testing…${' '.repeat(15)}1.2s`],
      third: [`⠙ Testing…${' '.repeat(13)}1m 03s`]
    });
  });

  test('keeps a running time in the place the ended time takes, so the line does not jump', () => {
    const { progress, shown, time, at } = atTimes({}, { columns: 30 });
    const task = progress.task('Testing…');
    at(2100);
    time.tick(1);
    const running = shown.lines()[0];
    const where = (line: string | undefined) => line?.lastIndexOf('2.1s');

    task.succeed('Tested.');
    time.tick(SETTLED);

    // The time starts at the same column, and the line ends there as well
    const ended = shown.lines()[0];

    expect({ running: where(running), ended: where(ended) }).toEqual({ running: 25, ended: 25 });
    expect({ running: running?.length, ended: ended?.length }).toEqual({ running: 29, ended: 29 });
  });

  test('freezes the time of a task that has ended while its snake finishes its pass', () => {
    const { progress, shown, time, at } = atTimes({}, { columns: 30 });
    const task = progress.task('Testing…');
    at(2100);
    task.succeed('Tested.');

    at(9000);
    time.tick(1);

    expect(shown.lines()[0]?.endsWith('2.1s')).toBe(true);
  });

  test('cuts a running task’s text to leave room for its time, two spaces between', () => {
    const { progress, shown, at } = atTimes({}, { columns: 20 });
    progress.task('Testing a very long package name');
    at(2100);

    progress.task('Other…');

    expect(shown.lines()[0]).toBe('⠁ Testing a …  2.1s');
  });

  test('shows no running time where the stream shows no motion', () => {
    const { progress, text } = written({ checklist: true });

    progress.task('Testing…');

    expect(text()).toBe('  Testing…\n');
  });

  test('shows no running time when it is not a checklist', () => {
    const { progress, shown } = onScreen({}, { columns: 30 });

    progress.task('Testing…');

    expect(shown.lines()).toEqual(['⠁ Testing…']);
  });

  test('shows no time while a task is stopped', () => {
    const { progress, shown, at } = atTimes({}, { columns: 30 });
    progress.task('One…');
    at(5000);

    progress.stop();

    expect(shown.lines()).toEqual(['■ One (stopped)']);
  });

  test('paints the time dim and a skipped task’s mark dim, the other marks as they are', () => {
    const { progress, raw, time, at } = atTimes({}, { colours: 256, columns: 20 });
    const task = progress.task('Done…');
    progress.task('Nothing…').skip('Skipped.');
    at(2100);
    task.succeed('Done.');
    time.tick(SETTLED);

    expect(raw()).toContain('\x1b[32m✓\x1b[39m Done.');
    expect(raw()).toContain('\x1b[2m–\x1b[22m \x1b[90mSkipped.\x1b[39m');
    expect(raw()).toContain('\x1b[2m2.1s\x1b[22m');
  });

  test('leaves the ended tasks as lines, with their times, when a transient progress finishes', async () => {
    const { progress, shown, time, at } = atTimes({ transient: true }, { columns: 30 });
    progress.line('Replaying', 'bold');
    const first = progress.task('One…');
    at(2100);
    first.succeed('One.');
    const second = progress.task('Two…');
    at(2200);
    second.skip('Two.');
    time.tick(SETTLED);

    const finished = progress.finish();
    time.tick(SETTLED);
    await finished;

    expect(shown.lines()).toEqual([`✓ One.${' '.repeat(19)}2.1s`, `– Two.${' '.repeat(19)}0.1s`]);
    expect(shown.cursorHidden()).toBe(false);
  });

  test('leaves the stopped lines as they are, as without a checklist', () => {
    const { progress, shown, at } = atTimes({ transient: true }, { columns: 30 });
    progress.task('One…').succeed('One.');
    progress.task('Two…');
    at(10);

    progress.stop();

    expect(shown.lines()).toEqual([`✓ One.${' '.repeat(19)}0.0s`, '■ Two (stopped)']);
  });

  test('erases everything when it is not told to be a checklist, as before', async () => {
    const { progress, shown, time } = onScreen({ transient: true }, { columns: 30 });
    progress.task('One…').succeed('One.');
    time.tick(SETTLED);

    const finished = progress.finish();
    time.tick(SETTLED);
    await finished;

    expect(shown.lines()).toEqual([]);
  });
});

describe('createProgress, as a checklist, off a terminal', () => {
  test('draws nothing for a transient progress, as without a checklist', async () => {
    const { progress, text } = written({ transient: true, checklist: true });
    progress.task('One…').succeed('One.');

    await progress.finish();

    expect(text()).toBe('');
  });

  test('writes each line once, without a time, as without a checklist', () => {
    const { progress, text } = written({ checklist: true });
    progress.task('One…').succeed('One.');

    expect(text()).toBe('  One…\n✓ One.\n');
  });
});

describe('createProgress, whether it shows', () => {
  test('shows on a terminal, transient or not, and still after it finished', async () => {
    const kept = onScreen();
    const transient = onScreen({ transient: true });

    transient.progress.task('One…').succeed('One.');
    transient.time.tick(SETTLED);
    await transient.progress.finish();

    expect(kept.progress.shows()).toBe(true);
    expect(transient.progress.shows()).toBe(true);
  });

  test('shows where the stream has no motion, unless it is transient, which writes nothing', () => {
    const kept = written();
    const transient = written({ transient: true });

    transient.progress.task('One…').succeed('One.');

    expect(kept.progress.shows()).toBe(true);
    expect(transient.progress.shows()).toBe(false);
    expect(transient.text()).toBe('');
  });
});
