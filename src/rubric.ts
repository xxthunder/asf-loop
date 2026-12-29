import { readFileSync } from "node:fs";
import { join } from "node:path";
import { requireSubmodule } from "./files.ts";

const GENERAL_RUBRIC = join(import.meta.dirname, "../vendor/zettelkasten-template/asf/rubric.md");

/** The rubric for every repository, from the Agentic Software Forge. */
export function readGeneralRubric(): string {
  requireSubmodule(GENERAL_RUBRIC);
  return readFileSync(GENERAL_RUBRIC, "utf8").trim();
}
