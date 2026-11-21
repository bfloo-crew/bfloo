// What a tool printed, made safe to read and to show: the terminal's control codes removed, so
// colour never hides a line from what reads it, and a name a test chose never moves the cursor,
// retitles the window or paints over the report

/**
 * Removes every terminal control code from text: operating-system commands (such as a window
 * title), every escape sequence that begins with `ESC [` (colours and cursor moves among them), and
 * the other control characters, keeping only newlines, carriage returns and tabs.
 *
 * @param text - What a tool printed.
 * @returns The text without its control codes.
 */
export function withoutControlCodes(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex -- terminal escape codes start with the ESC control character
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
      // eslint-disable-next-line no-control-regex -- terminal escape codes start with the ESC control character
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
      // eslint-disable-next-line no-control-regex -- the control characters are what this removes
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
  );
}
