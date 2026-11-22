// `bfloo init`'s questions with a scripted `ask`: which address, the variable when none was found,
// and the plan confirmed, refused, left unanswered or edited, never asking a name an option gave,
// and taking only an answer typed once the plan shows

import { describe, expect, test } from 'bun:test';

import { scriptedAsk } from '../../test/ask.fixtures.ts';
import { planWith, planWithNothingFound } from './plan.fixtures.ts';
import { askVariable, askWhichGuess, confirmPlan, withVariable } from './questions.ts';

// Neither name given by an option
const NONE_GIVEN = { database: false, environment: false };

// Both names given by options
const BOTH_GIVEN = { database: true, environment: true };

// The plan as shown above "Write it?", for the common plan
const PLAN_SHOWN = [
  'bfloo init will write bfloo/config.yaml',
  '  database      main, PostgreSQL 16',
  '  environment   local, reads DATABASE_URL from .env.local',
  '  .gitignore    gets .env.local'
];

// What a plan with no address found notes above its first question
const NOTHING_FOUND = '• No PostgreSQL address in .env.local, .env.development, .env or your shell';

describe('askWhichGuess', () => {
  test('lists each address with its variables and files, the likeliest the default', async () => {
    const scripted = scriptedAsk('2');

    const answer = await askWhichGuess(
      [
        { variables: ['DATABASE_URL'], files: ['.env.local', '.env'] },
        { variables: ['PGHOST', 'PGDATABASE', 'PGUSER'], files: [] }
      ],
      scripted.ask
    );

    expect(answer).toEqual({ answer: 1 });
    expect(scripted.shown().split('\n')).toEqual([
      '? Several addresses found: which should bfloo read? (1)',
      '  1  DATABASE_URL in .env.local and .env',
      '  2  PGHOST, PGDATABASE and PGUSER in your shell',
      '› '
    ]);
  });
});

describe('askVariable', () => {
  test('says why and where above, offers the fallback, and asks again for a bad name', async () => {
    const scripted = scriptedAsk('MY-URL', 'SHOP_DATABASE_URL');

    const answer = await askVariable(planWithNothingFound(), scripted.ask);

    expect(answer).toEqual({ answer: 'SHOP_DATABASE_URL' });
    expect(scripted.shown().split('\n')).toEqual([
      NOTHING_FOUND,
      'bfloo will read it from .env.local.',
      "? Which variable will hold the address? (DATABASE_URL) ✗ A variable's name is letters, digits and '_', not starting with a digit.",
      '? Which variable will hold the address? (DATABASE_URL) '
    ]);
  });

  test('leaves the notes out when they were shown already', async () => {
    const scripted = scriptedAsk('');

    await askVariable(planWithNothingFound(), scripted.ask, false);

    expect(scripted.shown()).toBe(
      'bfloo will read it from .env.local.\n? Which variable will hold the address? (DATABASE_URL) '
    );
  });
});

describe('confirmPlan', () => {
  test('shows the plan above "Write it?", and gives it back for yes', async () => {
    const scripted = scriptedAsk('');

    const confirmed = await confirmPlan(planWith(), NONE_GIVEN, scripted.ask);

    expect(confirmed).toEqual({ found: 'confirmed', plan: planWith() });
    expect(scripted.shown().split('\n')).toEqual([...PLAN_SHOWN, '? Write it? (Y/n, e to edit) ']);
  });

  test('takes only an answer typed once the plan shows', async () => {
    const scripted = scriptedAsk('');

    await confirmPlan(planWith(), NONE_GIVEN, scripted.ask);

    expect(scripted.questions().map(({ fresh }) => fresh)).toEqual([true]);
  });

  test('leaves the notes out of the plan when an earlier question showed them', async () => {
    const scripted = scriptedAsk('');

    await confirmPlan(planWithNothingFound(), NONE_GIVEN, scripted.ask, true);

    expect(scripted.shown()).not.toContain(NOTHING_FOUND);
  });

  test('says the person declined for no', async () => {
    expect(await confirmPlan(planWith(), NONE_GIVEN, scriptedAsk('n').ask)).toEqual({
      found: 'declined'
    });
  });

  test.each([
    { case: 'at "Write it?"', lines: [] },
    { case: 'while e asks a name', lines: ['e', 'shop'] }
  ])('says no answer came when the input ends $case', async ({ lines }) => {
    expect(await confirmPlan(planWith(), NONE_GIVEN, scriptedAsk(...lines).ask)).toEqual({
      found: 'unanswered'
    });
  });

  test('asks both names on e, then shows the plan again before writing', async () => {
    const scripted = scriptedAsk('e', 'shop', 'dev', 'y');

    const confirmed = await confirmPlan(planWith(), NONE_GIVEN, scripted.ask);

    expect(confirmed).toEqual({
      found: 'confirmed',
      plan: planWith({ database: 'shop', environment: 'dev' })
    });
    expect(
      scripted
        .shown()
        .split('\n')
        .slice(PLAN_SHOWN.length, PLAN_SHOWN.length + 4)
    ).toEqual([
      '? Write it? (Y/n, e to edit) ? Database name (main) ? Environment name (local) bfloo init will write bfloo/config.yaml',
      '  database      shop, PostgreSQL 16',
      '  environment   dev, reads DATABASE_URL from .env.local',
      '  .gitignore    gets .env.local'
    ]);
    expect(scripted.left()).toBe(0);
  });

  test('asks only the name no option gave', async () => {
    const scripted = scriptedAsk('e', 'dev', 'y');

    const confirmed = await confirmPlan(
      planWith(),
      { database: true, environment: false },
      scripted.ask
    );

    expect(confirmed).toEqual({ found: 'confirmed', plan: planWith({ environment: 'dev' }) });
    expect(scripted.questions().map(({ text }) => text)).toEqual([
      'Write it?',
      'Environment name',
      'Write it?'
    ]);
  });

  test('asks the variable too on e when no address was found', async () => {
    const scripted = scriptedAsk('e', 'SHOP_URL', 'y');

    const confirmed = await confirmPlan(planWithNothingFound(), BOTH_GIVEN, scripted.ask);

    expect(confirmed).toEqual({
      found: 'confirmed',
      plan: withVariable(planWithNothingFound(), 'SHOP_URL')
    });
  });

  test('offers no e when nothing can be edited, and asks again for one', async () => {
    const scripted = scriptedAsk('e', 'y');

    await confirmPlan(planWith(), BOTH_GIVEN, scripted.ask);

    expect(scripted.shown().split('\n').slice(PLAN_SHOWN.length)).toEqual([
      '? Write it? (Y/n) ✗ Type y or n, or press Enter for y.',
      '? Write it? (Y/n) '
    ]);
  });

  test('refuses a name that breaks the rule, asking it again', async () => {
    const scripted = scriptedAsk('e', 'My Shop', 'shop', '', 'y');

    const confirmed = await confirmPlan(planWith(), NONE_GIVEN, scripted.ask);

    expect(confirmed).toEqual({ found: 'confirmed', plan: planWith({ database: 'shop' }) });
    expect(scripted.left()).toBe(0);
  });
});

describe('withVariable', () => {
  test('reads the address from the variable given', () => {
    expect(withVariable(planWithNothingFound(), 'SHOP_URL')).toEqual(
      planWithNothingFound({
        connection: { url: { env: 'SHOP_URL' } },
        found: { variables: ['SHOP_URL'], files: ['.env.local'] }
      })
    );
  });
});
