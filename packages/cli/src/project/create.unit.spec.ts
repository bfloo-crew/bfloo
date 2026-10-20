// `envFilesAbove`: the `.env` files of the folders above a project, nearest first, up to a top
// folder and never past it, by their paths from the project

import { describe, expect, test } from 'bun:test';

import { envFilesAbove } from './create.ts';

describe('envFilesAbove', () => {
  test('lists the files of each folder above, nearest first, up to the top', () => {
    expect(envFilesAbove('/repo/apps/api', '/repo', ['.env.local', '.env'])).toEqual([
      '../.env.local',
      '../.env',
      '../../.env.local',
      '../../.env'
    ]);
  });

  test.each([
    { case: 'the project itself', top: '/repo/apps/api' },
    { case: 'a folder beside it', top: '/elsewhere' },
    { case: 'a folder below it', top: '/repo/apps/api/inner' }
  ])('lists nothing when the top is $case', ({ top }) => {
    expect(envFilesAbove('/repo/apps/api', top, ['.env'])).toEqual([]);
  });
});
