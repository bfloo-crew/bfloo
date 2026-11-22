// A URL as a person sees it: a link where the terminal makes links clickable, the URL itself
// everywhere else, so a log or an agent reads it whole

import type { Link } from '@bfloo/terminal';

/**
 * A link span whose text is the URL itself. Wherever the stream has colour it is underlined, in
 * the accent colour; where it shows links (`wantsLinks`) it is clickable too. With no colour the
 * URL is written plain, so it is never lost. Only an `http` or `https` URL with no control
 * character or space is made clickable.
 *
 * @param url - The URL.
 * @returns The span.
 */
export function urlLink(url: string): Link {
  return { link: url, href: url };
}
