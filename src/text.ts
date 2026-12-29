// What an agent or a program it wrote has said, made safe to stand in a text of the script.

/** As a blockquote, so that no Markdown in the text can swallow or imitate a section. */
export function quote(text: string): string {
  return text.split(/\r\n?|\n/).map((line) => (line === "" ? ">" : `> ${line}`)).join("\n");
}

/** As one plain line, for text with a path in it: a path can hold line breaks and other control characters. */
export function printable(text: string): string {
  // The backtick, so that the result can stand in Markdown code; the backslash, so that it stays unambiguous.
  return text.replace(/[\\`\p{C}\p{Zl}\p{Zp}]/gu, (char) => `\\u{${char.codePointAt(0)?.toString(16)}}`);
}
