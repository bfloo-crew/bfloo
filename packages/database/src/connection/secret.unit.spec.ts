// `hideSecrets`: a secret of four characters or more hidden wherever it appears, a shorter one only
// where it stands alone, and what is put in its place never taken for a secret itself

import { describe, expect, test } from 'bun:test';

import { hideSecrets } from './secret.ts';

describe('hideSecrets', () => {
  test.each([
    // A secret of four or more characters: wherever it appears
    {
      case: 'a long secret in a sentence',
      text: 'bad word hunter2 here',
      secrets: ['hunter2'],
      said: 'bad word *** here'
    },
    {
      case: 'a four-character secret inside a word',
      text: 'xabcdx',
      secrets: ['abcd'],
      said: 'x***x'
    },
    {
      case: 'a long secret at the start',
      text: 'abcd then more',
      secrets: ['abcd'],
      said: '*** then more'
    },
    {
      case: 'a long secret at the end',
      text: 'ends with abcd',
      secrets: ['abcd'],
      said: 'ends with ***'
    },
    {
      case: 'a long secret repeated',
      text: 'abcd and abcd',
      secrets: ['abcd'],
      said: '*** and ***'
    },
    {
      case: 'a long secret inside an address',
      text: 'postgres://u:abcd@host/db',
      secrets: ['abcd'],
      said: 'postgres://u:***@host/db'
    },

    // A secret of three characters or fewer: only where it stands alone
    {
      case: 'a one-character secret inside a word',
      text: 'permission denied',
      secrets: ['p'],
      said: 'permission denied'
    },
    {
      case: 'a one-character secret in an address',
      text: 'postgres://u:p@host',
      secrets: ['p'],
      said: 'postgres://u:***@host'
    },
    {
      case: 'a one-character secret at the start',
      text: 'p is wrong',
      secrets: ['p'],
      said: '*** is wrong'
    },
    {
      case: 'a one-character secret at the end',
      text: 'wrong is p',
      secrets: ['p'],
      said: 'wrong is ***'
    },
    { case: 'a one-character secret alone', text: 'p', secrets: ['p'], said: '***' },
    {
      case: 'a one-character secret repeated',
      text: 'p, p and p!',
      secrets: ['p'],
      said: '***, *** and ***!'
    },
    {
      case: 'a one-character secret beside a digit',
      text: 'p1 and 2p',
      secrets: ['p'],
      said: 'p1 and 2p'
    },
    {
      case: 'a one-character secret beside an accented letter',
      text: 'pé and ép',
      secrets: ['p'],
      said: 'pé and ép'
    },
    {
      case: 'a three-character secret inside a word',
      text: 'absorbed by abs',
      secrets: ['abs'],
      said: 'absorbed by ***'
    },
    {
      case: 'a three-character secret between spaces',
      text: 'the abs here',
      secrets: ['abs'],
      said: 'the *** here'
    },
    {
      case: 'a three-character secret in an address',
      text: 'postgres://u:abs@host',
      secrets: ['abs'],
      said: 'postgres://u:***@host'
    },
    {
      case: 'a short secret of characters a pattern would read',
      text: 'a.b is not axb, but a.b is',
      secrets: ['a.b'],
      said: '*** is not axb, but *** is'
    },

    // A short secret ruled out beside a letter or digit only at an end that is one
    {
      case: 'a short secret starting with a symbol, in a word',
      text: 'x!a',
      secrets: ['!a'],
      said: 'x***'
    },
    {
      case: 'a short secret ending with a symbol, before a word',
      text: 'a!x',
      secrets: ['a!'],
      said: '***x'
    },
    {
      case: 'a short secret with no letter or digit, in a sentence',
      text: 'end . here',
      secrets: ['.'],
      said: 'end *** here'
    },
    {
      case: 'a short secret with no letter or digit, between letters',
      text: 'a.b',
      secrets: ['.'],
      said: 'a.b'
    },

    // The encoded form, which an address holds, alongside the written one
    {
      case: 'an encoded secret and the written one',
      text: 'p%40ss%20word@db and p@ss word',
      secrets: ['p%40ss%20word', 'p@ss word'],
      said: '***@db and ***'
    },
    {
      case: 'a short secret that encodes as itself',
      text: 'u:ab@h',
      secrets: [encodeURIComponent('ab'), 'ab'],
      said: 'u:***@h'
    },

    // More than one secret, and what is put in place of one
    {
      case: 'a secret that holds another, hidden whole',
      text: 'a://b:abcd@h then abcd',
      secrets: ['abcd', 'a://b:abcd@h'],
      said: '*** then ***'
    },
    { case: 'the mask itself as a secret', text: 'a * b', secrets: ['*'], said: 'a *** b' },
    { case: 'no secret', text: 'nothing here', secrets: [], said: 'nothing here' },
    { case: 'an empty secret', text: 'nothing here', secrets: [''], said: 'nothing here' },
    { case: 'empty text', text: '', secrets: ['abcd', 'p'], said: '' },

    // The password of any address, listed or not
    {
      case: 'the password of an address no secret lists',
      text: 'connecting to postgres://app:hunter2@db.example.com:5432/app',
      secrets: [],
      said: 'connecting to postgres://app:***@db.example.com:5432/app'
    },
    {
      case: 'the password of an address, whatever the scheme',
      text: 'redis://:pw@h and mysql+ssl://root:r00t!@h/x',
      secrets: ['unrelated'],
      said: 'redis://:***@h and mysql+ssl://root:***@h/x'
    },
    {
      case: 'the passwords of two addresses on a line',
      text: 'a://u:one@h b://v:two@g',
      secrets: [],
      said: 'a://u:***@h b://v:***@g'
    },
    {
      case: 'a password that holds an at sign, as far as the last one',
      text: 'pg://u:p@ss@host/db failed',
      secrets: [],
      said: 'pg://u:***@host/db failed'
    },
    {
      case: 'a password that holds several at signs and slashes',
      text: 'cannot reach pg://u:a@b/c@d@host:5432/db now',
      secrets: [],
      said: 'cannot reach pg://u:***@host:5432/db now'
    },
    {
      case: 'a password after a user that holds an at sign',
      text: 'pg://user@server:password@host/db',
      secrets: [],
      said: 'pg://user@server:***@host/db'
    },
    {
      case: 'a password after a user that holds a slash',
      text: 'pg://us/er:hunter2@host/db and pg://us/er@x:hunter2@host/db',
      secrets: [],
      said: 'pg://us/er:***@host/db and pg://us/er@x:***@host/db'
    },
    {
      case: 'an address with no password',
      text: 'postgres://app@db/app and postgres://db:5432/app and 12:30 at https://x.test/a',
      secrets: [],
      said: 'postgres://app@db/app and postgres://db:5432/app and 12:30 at https://x.test/a'
    }
  ])('hides $case', ({ text, secrets, said }) => {
    expect(hideSecrets(text, secrets)).toBe(said);
  });
});
