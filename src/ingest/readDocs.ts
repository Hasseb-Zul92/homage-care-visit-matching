import { readFileSync } from "node:fs";
import type { SourceDocs } from "./parseDocs.ts";

const DOCS_DIR = new URL("../../docs/", import.meta.url);

export function readSourceDocs(): SourceDocs {
  const read = (name: string) => readFileSync(new URL(encodeURIComponent(name), DOCS_DIR), "utf8");
  return {
    careProfessionals: read("cp profile.MD"),
    careRecipients: read("cr profile.MD"),
    visits: read("visit.MD"),
  };
}
