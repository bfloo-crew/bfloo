// `jobSummaryMarkdown` and `moreLine`: the words that close a cut list, a link to the run when its
// address is known and has the shape the comment links from

import { describe, expect, test } from 'bun:test';

import { jobSummaryMarkdown, moreLine } from './comment-more.ts';

// A run's address on GitHub
const RUN = 'https://github.com/bfloo-crew/bfloo/actions/runs/123';

describe('jobSummaryMarkdown', () => {
  test('is plain words when the run’s address is not known', () => {
    expect(jobSummaryMarkdown()).toBe("this run's job summary");
  });

  test('links the words to the run when its address is known', () => {
    expect(jobSummaryMarkdown(RUN)).toBe(`[this run's job summary](${RUN})`);
  });

  test('is plain words for an address that has not the shape the comment links from', () => {
    expect(jobSummaryMarkdown('https://example.com/a)b')).toBe("this run's job summary");
    expect(jobSummaryMarkdown('javascript:alert(1)')).toBe("this run's job summary");
    expect(jobSummaryMarkdown('https://example.com/run?x=1')).toBe("this run's job summary");
  });
});

describe('moreLine', () => {
  test('counts what a cut leaves out and says where the whole text is', () => {
    expect(moreLine(12)).toBe("- and 12 more, in this run's job summary");
  });

  test('links the run when its address is known', () => {
    expect(moreLine(1, RUN)).toBe(`- and 1 more, in [this run's job summary](${RUN})`);
  });

  test('only counts in the job summary’s own text, with no words of where and no link', () => {
    expect(moreLine(12, undefined, true)).toBe('- and 12 more');
    expect(moreLine(1, RUN, true)).toBe('- and 1 more');
  });
});
