// What an agent or a program it wrote has said, made safe to stand in a text of the script.

/** The most characters of an output that are quoted. */
const MAX_QUOTED = 30_000;
/** The most paths that a prompt or a message names. */
const MAX_NAMED = 100;

/** As a blockquote, so that no Markdown in the text can swallow or imitate a section. */
export function quote(text: string): string {
  return text.split(/\r\n?|\n/).map((line) => (line === "" ? ">" : `> ${line}`)).join("\n");
}

/** As one plain line, for text with a path in it: a path can hold line breaks and other control characters. */
export function printable(text: string): string {
  // The backtick, so that the result can stand in Markdown code; the backslash, so that it stays unambiguous.
  return text.replace(/[\\`\p{C}\p{Zl}\p{Zp}]/gu, (char) => `\\u{${char.codePointAt(0)?.toString(16)}}`);
}

/** All paths as a Markdown list. */
export function pathList(paths: readonly string[]): string {
  return paths.map((path) => `- \`${printable(path)}\``).join("\n");
}

/** The first paths as a Markdown list, and how many more there are. */
export function shortPathList(paths: readonly string[]): string {
  return [pathList(paths.slice(0, MAX_NAMED)), ...more(paths).map((text) => `- ${text}`)].join("\n");
}

/** The first paths in one line, and how many more there are. */
export function shortPathLine(paths: readonly string[]): string {
  return [...paths.slice(0, MAX_NAMED).map(printable), ...more(paths)].join(", ");
}

function more(paths: readonly string[]): string[] {
  return paths.length > MAX_NAMED ? [`and ${paths.length - MAX_NAMED} more`] : [];
}

/** The end of what a program printed, as a quote, and whether it is all of it. */
export function quotedEnd(output: string): string {
  if (output.trim() === "") return "It printed nothing.";
  const end = quote(output.slice(-MAX_QUOTED).trimEnd());
  return output.length > MAX_QUOTED ? `The output is cut. This is its end:\n\n${end}` : end;
}
