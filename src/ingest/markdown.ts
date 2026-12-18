export interface ProfileSection {
  heading: string;
  fields: Record<string, string>;
}

function splitRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;
  return trimmed
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}

function isSeparator(cells: string[]): boolean {
  return cells.every((cell) => /^:?-+:?$/.test(cell));
}

// A document of "## Heading" sections, each followed by a | Field | Value | table.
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
    if (!current) continue;

    const cells = splitRow(line);
    if (!cells || cells.length !== 2 || isSeparator(cells)) continue;
    const [field, value] = cells as [string, string];
    if (field === "Field" && value === "Value") continue;
    current.fields[field] = value;
  }
  return sections;
}

// The first table in a document, one record per row keyed by the header row.
export function parseTable(markdown: string): Record<string, string>[] {
  let headers: string[] | null = null;
  const rows: Record<string, string>[] = [];

  for (const line of markdown.split(/\r?\n/)) {
    const cells = splitRow(line);
    if (!cells) {
      if (headers) break;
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
