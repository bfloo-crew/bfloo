# Doc comments

A doc comment is the `/** … */` block an editor renders when someone hovers a name. For most
declarations it is the only documentation a caller ever reads. This page is how to write one here:
what belongs in it, how each kind of declaration is shaped, and what to leave out. It covers `.ts`
files, the only kind of source the doc comments cover (as of 2026-10-19).

## Doc comments and the other comments

| Comment                | Says                                                                        | Read by                              |
| ---------------------- | --------------------------------------------------------------------------- | ------------------------------------ |
| `/** … */` doc comment | The contract: what it is, what to rely on, what can go wrong                | Someone using the code, on hover     |
| `//` comment           | The walk-through: what each step achieves and why, what a reader could miss | Someone reading or changing the code |
| `TODO(scope): …`       | Work deferred, with the area it belongs to                                  | Whoever picks the work up            |

The conventions for `//` comments, `TODO(scope)` and dated comments are in
[AGENTS.md](../AGENTS.md). A doc comment never carries a reason that belongs beside the code, and a
`//` comment never carries a contract a caller needs.

## What a doc comment is for

Hover renders Markdown, so a doc comment is written as Markdown and read in a small popup by
someone who has not opened the file and does not want to.

- **The doc comment is the contract.** What the thing is, what a caller can rely on, what they
  must provide, what comes back, and what goes wrong.
- **A `//` comment is the walk-through.** What each step achieves, and why it is done that way,
  next to the code it explains.
- **The type is not repeated.** The editor already shows it. A doc comment says what the type
  can't: units, ranges, what `null` or an empty value means, what is returned and what is thrown.

## What gets a doc comment

Every exported declaration: a function, class, method, type, interface, zod schema, prop, enum or
constant, including one that only other files in its folder or package import. A declaration that
isn't exported gets a `//` line saying what it is for (AGENTS.md).

An overview of a file is a `//` comment too. A `/** */` at the top of a file belongs to the
statement below it: above an import it shows nowhere, above a declaration with its own doc it is
hidden, and above an undocumented declaration it shows as that one's doc.

Documented too, though not exported:

- **Globals and augmentations** (a `declare global` block, a module augmentation): they are hovered
  everywhere, so they follow the rules for types.
- **The members of a class whose instance is exported:** they show on hover through the instance.
  The class itself gets a `//`.

Nothing is written for:

- **A package's entry, a re-export, or a `default` that aliases a named export.** The declaration
  it points to has the doc.
- **A tool config's default export** (`eslint.config.js` and the like). Only the tool reads it, and
  the file's name says what it serves; anything in it that isn't obvious is explained with `//`.

Hover shows a doc only where it attaches, so each documented name is declared on its own:
`export const [findBook, findLoan] = buildFinders(db)` shows no doc on either name, while
`export const findBook = finders[0]`, with its own comment, does.

## Writing one

### The summary line

One sentence, in the reader's words, ending with a period. It is the whole comment when there is
nothing more to say.

- A function or method starts with a verb: "Lends a book to a member, for the loan period." A
  predicate starts with "Whether…".
- A type, schema or constant is a noun phrase: "A book's ISBN-13: its 13 digits, without hyphens."
- Never "This function…", and never the name restated: `/** Gets the book. */` on `getBook` says
  nothing.

### Markdown

Use what hover renders, and keep it scannable:

- Inline code for identifiers and values: `` `loan.dueAt` ``, `` `null` ``, `` `'out'` ``.
- A **bold run-in label** to open a list or table: **Rules:**, **Failures:**. No headings: they
  are too large for a popup.
- Bullet and numbered lists. Numbered when the order matters.
- Tables where the content has columns: outcomes, options, fields. One table per idea, with short
  cells. An explanation too long for a cell goes in a sentence under the table.
- `{@link Name}` to navigate to related code. The name must be in scope in that file, declared or
  imported there, and one reached through a namespace import is linked by its qualified name
  (`{@link props.Book_TitleProp}`). Anything else renders as plain text, so write it in backticks.
  A name is never imported only for a link: lint counts that import as unused. A link stays on one
  line: broken after `{@link`, it doesn't resolve.
- No code fences: doc comments carry no examples, so there is no `@example` tag anywhere. The
  contract is written out, not demonstrated: a worked call goes stale when the code changes and
  nothing notices.

### Tags

These TSDoc tags and no others, never with a type in them (the signature has it), in this order:

1. `@typeParam T - …`
2. `@param name - …`
3. `@returns …`
4. `@throws {ErrorClass} …`
5. `@see …`

`@throws {unknown}` names what a function passes on without knowing its type: what a callback it
runs throws, or what the database driver throws.

A documented function documents **every** parameter or none, and none only when each is plain from
its name and type. A generic function, class or type documents each type parameter with
`@typeParam`. A tag's description may wrap onto the next line, which is not indented.

### Dates

A fact that will stop being true carries its date: "(as of 2026-10-16)". A comment that describes a
future or temporary state without one misleads every reader after it passes.

A library's version is not cited ("zod 4.2.1"): dependency updates outdate it without changing
anything a reader needs. State the behaviour the code relies on plainly, and where it matters, a
test holds it.

## By kind

The examples below use a made-up library catalogue (books, loans and members), so they decide
nothing about this repository's code: the comment is the shape to follow. The rules for zod schemas
apply to its schemas (`Config_Schema`). The `Result` in the examples is a library's shape: this
repository returns a failure as named fields (`{ settings } | { problem }`, AGENTS.md), listed
under a run-in label, as `connectionSettings` lists its **Problems**.

### Functions and methods

The summary says what it does. The body says what a caller can rely on. A failure returned as a
value (named fields here, a `Result`'s `Err` side in the examples) is listed under a run-in label,
**Failures** or **Problems**, as a table when each needs its own words and as a list when a line
each says it; what is thrown goes in `@throws`.

```ts
// lend.ts

/**
 * Lends a book to a member, for the loan period.
 *
 * The book must be on the shelf, and the member may hold at most {@link MAX_LOANS} books at once,
 * none of them overdue. The due date is {@link LOAN_DAYS} days away, at the end of that day in the
 * library's time zone.
 *
 * **Failures** (never thrown, always the `Err` side, an outage included):
 *
 * | Tag            | When                                     |
 * | -------------- | ---------------------------------------- |
 * | `BookNotFound` | No book has that `bookId`                |
 * | `BookOnLoan`   | The book is lent to someone already      |
 * | `TooManyLoans` | The member holds the most books they may |
 * | `OverdueLoan`  | The member has a book past its due date  |
 * | `Unavailable`  | The catalogue's database didn't answer   |
 *
 * @param bookId - The book to lend.
 * @param memberId - The member who borrows it.
 * @returns Ok: the new {@link Loan}. Err: one of the tags above.
 */
export async function lendBook(
  bookId: string,
  memberId: string
): Promise<Result<Loan, LendBook_ErrorTag>>;
```

A function that both returns a failure and throws says which is which. A side effect is named in
the body, in bold when a caller could miss it:

```ts
// return.ts

/**
 * Records a lent book as returned, and charges a fine when it came back late.
 *
 * A late return **adds the fine to the member's balance** in the same transaction, so a return and
 * its fine are never recorded apart.
 *
 * **Failures** (the `Err` side):
 *
 * | Tag            | When                          |
 * | -------------- | ----------------------------- |
 * | `LoanNotFound` | No loan has that `id`         |
 * | `NotOnLoan`    | The loan was returned already |
 *
 * @param params - The loan's `id`, when the book came back (`returnedAt`), and the `client` to run
 * on.
 * @returns Ok: the closed loan, with its fine. Err: one of the tags above.
 * @throws {unknown} What the database driver throws. That is an outage, not a case for the caller
 * to handle.
 */
export const returnBook = async (params): Promise<Result<...>>;
```

```ts
// overdue.ts

/**
 * Whether a loan is overdue at a given moment.
 *
 * A loan is overdue from the first second after its due date until it comes back, and **never once
 * returned**, however late that was.
 *
 * @param loan - The loan to judge, returned or not.
 * @param at - The moment to judge it at, usually now.
 * @returns `false` for a returned loan, or one not yet due.
 */
export function isOverdue(loan: Loan, at: Date): boolean;
```

An overloaded function documents each overload and not its implementation, since callers only ever
see the overloads.

A generic function's `@typeParam` says what the type parameter's inference spares the caller:

```ts
// retry.ts

/**
 * Runs an operation that can fail for a moment until it succeeds or runs out of attempts.
 *
 * After each failure it waits, then tries again:
 *
 * 1. 100 milliseconds after the first failure;
 * 2. twice as long after each one after that;
 * 3. never past `attempts` tries in all.
 *
 * @typeParam T - What the operation resolves to, inferred from `operation`.
 * @param operation - Runs once per attempt. A rejection counts as a failure.
 * @param attempts - How many tries in all, 1 or more. Defaults to 3.
 * @returns What `operation` resolved to on the first attempt that succeeded.
 * @throws {unknown} What the last attempt threw, when every attempt failed.
 */
export async function withRetry<T>(operation: () => Promise<T>, attempts?: number): Promise<T>;
```

A method a factory assembles is hovered where callers reach it, not where it is written:

- **The full contract goes on the method itself,** as on `returnBook` above.
- **Where callers hover gets the method's summary line,** what the wrapper adds, and a link to the
  method. That is the factory's property, or the field of the named type the factory returns:
  - `catalogue.loans.return`, a property of `buildCatalogue`'s object: its wrapper runs the method
    in a transaction of its own, or inside the caller's when given that `client`;
  - `cache.loans.get`, a field of `LoanCache_Interface`: its wrapper passes the cache's
    connection, so the caller passes none.
- **The factory itself** says what the object is in `@returns` (`buildCatalogue`: the catalogue,
  one property per kind of record), not member by member.

Some contracts are shared or have no named type:

- **Functions that hand off to one function, and so fail as it does,** link its Failures table
  instead of copying it: each function that lends several books at once links `lendBook`'s.
- **A parameter whose type isn't exported** has its fields spelled out in its `@param`.
- **A function that returns an object literal with no named type** lists the object's members in
  `@returns`, unless each member has a doc of its own, as a factory's do.

### Types, interfaces and classes

A type, interface or class documents **each field where it is declared**, one `/** … */` per field,
so hover on a field shows its own text. A field whose type is an object written in place documents
that object's fields the same way, and so do each member of a union of object shapes and a mapped
type's value. The parent's comment says what the whole is and what is true of all of it, and never
repeats the fields.

```ts
// loan.ts

/** A book lent to a member, from the day it leaves the shelf until it comes back. */
export type Loan = {
  /** The loan's own id, never reused, even after the loan is closed. */
  id: string;
  /** The id of the book lent. */
  bookId: string;
  /** The id of the member who borrowed it. */
  memberId: string;
  /** When it left the shelf, as an ISO 8601 timestamp in UTC. */
  lentAt: string;
  /** When it is due back, as an ISO 8601 timestamp in UTC. */
  dueAt: string;
  /** When it came back, or `null` while it is still out. */
  returnedAt: string | null;
};
```

An options interface says what it extends, and each option what it changes:

```ts
// errors.ts

/** Options for {@link CatalogueError}. Extends `ErrorOptions`, so `cause` chains as usual. */
export interface CatalogueErrorOptions extends ErrorOptions {
  /** Detail for the log and for the code that handles the error. Never shown to a member. */
  context?: Record<string, unknown>;
  /** What a member may be shown. Defaults to a generic apology. `message` is for logs only. */
  publicMessage?: string;
}
```

A class says what it is for and what its users must do, then documents its fields, constructor and
methods, each by the rules for functions above. Hover decides the exceptions:

- **A field declared as a constructor parameter** (`public readonly data`) is documented on that
  parameter: hover on `result.data` reads it there.
- **A constructor with no parameters** needs no doc: hover on `new X()` shows the class's.
- **A constructor with parameters** opens with a summary line: its doc replaces the class's on
  hover over `new X(…)`, and tags alone leave it blank.
- **A setter beside its getter** gets a `//`: hover joins the two docs into one.
- **A member that implements an interface, or overrides a base class's member and is marked
  `override`,** gets none: hover shows the doc it inherits. A member the class adds beyond the
  interface is documented as usual.

```ts
// errors.ts

/**
 * An expected failure that a member can be told about: a book that isn't on the shelf, a card that
 * has expired, a fine that must be paid first.
 *
 * A function returns it as the `Err` of its `Result`. Unlike a thrown error it is not a bug:
 * `publicMessage` **is shown to the member**, so write it for a person and keep internal detail
 * out of it.
 */
export class CatalogueError extends Error {
  /** What the member is shown. */
  public readonly publicMessage: string;
  /** What the code that handles the error tells failures apart by, e.g. `{ reason: 'expired' }`. */
  public readonly context?: Record<string, unknown>;
}
```

```ts
// shelf.ts

/**
 * The books on one shelf, in shelf order, found by id.
 *
 * A shelf is built once from a list and never changes. An id that appears twice keeps its first
 * book, and the id is listed in `duplicates`.
 *
 * @typeParam T - The book type. Books are told apart by `id`.
 */
export class Shelf<T extends { id: string }> {
  /** The ids that appear more than once, in the order their second copy appears. */
  readonly duplicates: string[];

  /**
   * Puts books on the shelf.
   *
   * @param books - The books, in shelf order.
   */
  constructor(books: readonly T[]);

  /**
   * Finds a book by its id.
   *
   * @param id - The id to look for. `undefined`, as from a link that names nothing, finds nothing.
   * @returns The book, or `null` when there is none.
   */
  find(id: string | undefined): T | null;
}
```

### Enums, and types that combine options

An enum, a union of literals and a zod enum are documented **as a whole**: the doc lists every
option and what it does, in one table. The options themselves get no comments of their own.

```ts
// loan-state.ts

/**
 * Where a loan stands.
 *
 * | Option     | Value      | Meaning                     |
 * | ---------- | ---------- | --------------------------- |
 * | `OUT`      | `out`      | Lent, and not yet due       |
 * | `OVERDUE`  | `overdue`  | Lent, and past its due date |
 * | `RETURNED` | `returned` | Back on the shelf           |
 *
 * A loan only moves down the table: a returned loan never goes out again.
 */
export enum LoanState {
  OUT = 'out',
  OVERDUE = 'overdue',
  RETURNED = 'returned'
}
```

```ts
// lend.ts

/**
 * The ways lending a book fails, by the check that refused it.
 *
 * | Tag            | The loan was refused because             |
 * | -------------- | ---------------------------------------- |
 * | `BookNotFound` | No book has the id asked for             |
 * | `BookOnLoan`   | The book is lent to someone already      |
 * | `TooManyLoans` | The member holds {@link MAX_LOANS} books |
 * | `OverdueLoan`  | The member has a book past its due date  |
 * | `Unavailable`  | The catalogue's database didn't answer   |
 */
export type LendBook_ErrorTag =
  'BookNotFound' | 'BookOnLoan' | 'TooManyLoans' | 'OverdueLoan' | 'Unavailable';
```

### Constants

The unit and the human value come first, so nobody does the arithmetic. A constant derived from
another says how.

```ts
// rules.ts

/**
 * How long a book can be kept, in days (21: three weeks) from the day it is lent.
 *
 * The due date is the end of the last day in the library's time zone, so a book lent in the evening
 * still gets the whole of its 21st day.
 */
export const LOAN_DAYS = 21;

/**
 * How long a loan can last with renewals, in days (42): twice a loan, so a renewed book is due back
 * within six weeks of being lent.
 */
export const MAX_RENEWED_DAYS = 2 * LOAN_DAYS;

/**
 * How many books a member can hold at once (5), overdue ones included.
 *
 * A member holding 5 is refused another until one comes back. Renewing a loan doesn't count as
 * a new one.
 */
export const MAX_LOANS = 5;
```

An object constant is documented by how its keys are read:

- **Keys written out where they are read** (`LIBRARY_PATHS.catalogue.search`,
  `NOTICE_MESSAGES.bookOnLoan`): each key gets its own `/** … */` where it is declared, like a
  type's fields, so hover on the key shows it.
- **A map read only with a value of a type** (`STATE_LABELS[state]`, keyed by `LoanState`): one
  doc that names the type its keys come from.
- **A large set of tokens grouped in nested objects** (`SHELF_THEME`'s sizes and colours): a doc on
  each group's key (`SHELF_THEME.spine`) saying what it styles and the units its numbers are in,
  and on a token only where its name doesn't say what it is (`labelShadowAlpha`).

### Zod props

A prop lists **every rule that applies, in the order the rules run**, even when it looks
self-evident: the schema says how, the doc says what, and a reader shouldn't have to decode a chain
of calls.

```ts
// props.ts

/**
 * A book's ISBN-13: its 13 digits, without hyphens.
 *
 * **Rules:**
 * - Text, trimmed of surrounding whitespace
 * - Exactly 13 digits
 */
export const Book_IsbnProp = z.string().trim().regex(...);
```

A prop built on another links it and lists only what it adds:

```ts
// props.ts

/**
 * The email a member gave for overdue notices, or `null` when they asked for none.
 *
 * **Rules:**
 * - Every rule of {@link Primitive_EmailAddress}
 * - Or `null`
 */
export const Member_NoticeEmailProp = Primitive_EmailAddress.nullable();
```

A shared primitive with many rules numbers them, because the order they run in matters:

```ts
// primitives.ts

/**
 * A library card number, as a member types it.
 *
 * **Rules**, in the order they run:
 * 1. Trimmed of surrounding whitespace, then uppercased
 * 2. Spaces and hyphens removed
 * 3. Exactly 10 characters. When this fails, the rules below don't run
 * 4. Two letters, then eight digits
 * 5. The last digit is the check digit of the seven digits before it
 */
export const Primitive_CardNumber = z.string().trim().toUpperCase()...;
```

### Zod object schemas

An object schema lists **every field**. A field taken from a prop links the prop. A field whose
constraints are written in the schema lists them. A `.strict()` schema says so. A field that takes
a shared rule (a primitive) may add a few words on what it holds after the link
(`{@link Primitive_CardNumber}: the borrower's card`); anything longer goes in a sentence under the
table.

All fields from props, as a table of links:

```ts
// book.ts

/**
 * A book in the catalogue.
 *
 * | Field     | Prop                         |
 * | --------- | ---------------------------- |
 * | `id`      | {@link props.Book_IdProp}    |
 * | `isbn`    | {@link props.Book_IsbnProp}  |
 * | `title`   | {@link props.Book_TitleProp} |
 * | `shelfId` | {@link Shelf_IdProp}         |
 */
export const Book_Schema = z.object({...});
```

A strict schema, its field from a primitive:

```ts
// lend.ts

/**
 * A request to lend a book at the desk.
 *
 * **Strict:** any field besides these is refused.
 *
 * | Field        | Rules                                             |
 * | ------------ | ------------------------------------------------- |
 * | `cardNumber` | {@link Primitive_CardNumber}: the borrower's card |
 * | `isbn`       | {@link Book_IsbnProp}                             |
 */
export const Lend_RequestSchema = z.object({...}).strict();
```

Constraints written in the schema, listed:

```ts
// lend.ts

/**
 * A loan refused because the member holds too many books.
 *
 * | Field       | Rules                                                        |
 * | ----------- | ------------------------------------------------------------ |
 * | `error`     | The literal `too_many_loans`                                 |
 * | `heldCount` | A safe integer, `MAX_LOANS` or more: the books they hold now |
 *
 * A member with an overdue book is refused with `overdue_loan` instead, however many they hold.
 */
export const Lend_TooManyLoans_ErrorSchema = z.object({...});
```

Both in one schema:

```ts
// lend.ts

/**
 * A loan that went through: the due date to tell the member.
 *
 * | Field     | Rules                       |
 * | --------- | --------------------------- |
 * | `success` | The literal `true`          |
 * | `dueAt`   | {@link Primitive_Timestamp} |
 *
 * The date is the end of the due day in the library's time zone, which a receipt prints as a day
 * without a time.
 */
export const Lend_SuccessSchema = z.object({...});
```

Rules that compare fields (a `.refine()` or `.superRefine()` on the object) follow the table as a
list under **Rules** across fields. The label says where the issues are reported: the path when
every rule reports on one, or "each reported where it fails" when they report on different paths:

```ts
// loan.ts

/**
 * …the field table…
 *
 * **Rules** across fields, each reported where it fails:
 * - `dueAt` is after `lentAt`, reported on `dueAt`
 * - `returnedAt`, when set, is not before `lentAt`, reported on `returnedAt`
 */
export const Loan_Schema = z.object({...}).strict().refine(...);
```

### Discriminated unions

A discriminated union names its discriminator and lists **every member schema**, linked, with the
value each carries.

```ts
// lend.ts

/**
 * Why a book can't be lent, wherever lending is asked for. Discriminated by `error`.
 *
 * | `error`          | Schema                                |
 * | ---------------- | ------------------------------------- |
 * | `too_many_loans` | {@link Lend_TooManyLoans_ErrorSchema} |
 * | `overdue_loan`   | {@link Lend_OverdueLoan_ErrorSchema}  |
 *
 * An overdue loan is reported first: no book is lent until it comes back.
 */
export const Lend_Refusal_ErrorSchema = z.discriminatedUnion('error', [...]);
```

A member written inline in the union has no schema to link, so its options are listed in a second
table, the way an enum's are:

```ts
// search.ts

/**
 * How a search of the catalogue ended. Discriminated by `status`.
 *
 * Every member also carries `query` (text): the search as the catalogue read it, trimmed.
 *
 * | Member                     | `status`                 |
 * | -------------------------- | ------------------------ |
 * | {@link Search_FoundSchema} | `found`                  |
 * | An inline object           | One of the options below |
 *
 * **The inline object's `status` options:**
 *
 * | Option        | Meaning                                         |
 * | ------------- | ----------------------------------------------- |
 * | `no_match`    | Nothing in the catalogue matched                |
 * | `too_broad`   | Over 1,000 matches: the search must be narrower |
 * | `unavailable` | The catalogue didn't answer in time             |
 *
 * `too_broad` also carries `count` (a safe integer): how many books matched.
 */
export const Search_ResultSchema = z.discriminatedUnion('status', [...]);
```

## What to leave out

```ts
/** Gets the book. */ // restates the name
/** @param {string} id - The id. */ // a type in a tag, and nothing the name didn't say
/** Loops over the loans and then… */ // mechanism: a `//` comment inside the body
/** TODO: remove after the move. */ // a temporary fact needs a date, or a `TODO(scope)`
/** @example … */ // no examples
/** `LoanState.OUT` - Lent, not yet due. */ // a doc on one enum member: the enum's doc lists all
```

- **No filler.** A comment that restates the signature costs the reader a line and tells them
  nothing.
- **No promises about the future.** "Will be replaced by…" is false the day it is replaced: say
  what is true now, with its date.
- **No internal detail a caller can't act on.** Which helper is called, which query runs, why a
  loop is written the way it is: a `//` comment beside the code.
- **No secrets and no real data** in a doc comment, the same as anywhere else in the repo.

## Before you push

- [ ] Everything you added or changed that [What gets a doc comment](#what-gets-a-doc-comment)
      covers has one, and no tool config's default export or re-export does. The summary line says
      what it is or does without restating its name.
- [ ] Each doc shows where callers hover: every documented name is declared on its own, not
      destructured, and a method a factory assembles has its contract on the method and its
      summary, what the wrapper adds and a link on what the factory hands out.
- [ ] Every `{@link}` names something in scope in the file; anything else is in backticks.
- [ ] The comment is the contract and the `//` comments are the reasons: nothing about how it works
      is in the doc comment, and nothing a caller needs is only in the body.
- [ ] A function documents every parameter or none (none only when each is plain from its name and
      type), and a generic one each type parameter; the tags are only the five, in order, with no
      type in any.
- [ ] A failure returned as a value is listed under a run-in label, and what is thrown is in
      `@throws`.
- [ ] A zod prop lists every rule in the order it runs; an object schema lists every field, linked
      or written out; a discriminated union lists every member; an enum lists every option, in its
      own doc and not on its members.
- [ ] A fact that will go stale carries its date.
- [ ] A comment your change made false is fixed in the same change.
