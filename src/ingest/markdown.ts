// Minimal Markdown readers for the two shapes used in docs/:
//
//   1. "Profile" documents: one `## Heading` per person followed by a | Field | Value | table.
//   2. A plain table with a header row (visit.MD).
//
// These are deliberately small, purpose-built readers rather than a Markdown library:
// the input format is tiny and fixed, and a dependency would be harder to justify than
// ~50 lines of code.

export interface ProfileSection {
  heading: string;
  fields: Record<string, string>;
}

/** Split "| a | b |" into ["a", "b"]. Returns null when the line is not a table row. */
function splitRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;
  return trimmed
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}

/** A separator row looks like |-----|-----|. */
function isSeparator(cells: string[]): boolean {
  return cells.every((cell) => /^:?-+:?$/.test(cell));
}

/** Parse a document made of `## Heading` sections, each holding a Field/Value table. */
export function parseProfileSections(markdown: string): ProfileSection[] {
  const sections: ProfileSection[] = [];
  let current: ProfileSection | null = null;

  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      current = { heading: heading[1]!, fields: {} };
      sections.push(current);
      continue;
    }
    if (!current) continue; // preamble before the first heading

    const cells = splitRow(line);
    if (!cells || cells.length !== 2 || isSeparator(cells)) continue;
    const [field, value] = cells as [string, string];
    if (field === "Field" && value === "Value") continue; // table header
    current.fields[field] = value;
  }
  return sections;
}

/** Parse the first Markdown table in a document into one record per row, keyed by header. */
export function parseTable(markdown: string): Record<string, string>[] {
  let headers: string[] | null = null;
  const rows: Record<string, string>[] = [];

  for (const line of markdown.split(/\r?\n/)) {
    const cells = splitRow(line);
    if (!cells) {
      if (headers) break; // the table has ended
      continue;
    }
    if (!headers) {
      headers = cells;
      continue;
    }
    if (isSeparator(cells)) continue;
    const row: Record<string, string> = {};
    headers.forEach((header, i) => {
      row[header] = cells[i] ?? "";
    });
    rows.push(row);
  }
  return rows;
}
