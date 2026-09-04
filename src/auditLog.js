// auditLog.js
//
// Every decision the agent makes (and its outcome) is appended here as one
// JSON object per line. This is the artifact judges/reviewers actually check:
// it should let a human reconstruct, for any cart, exactly what happened and why.

import fs from "fs";

const LOG_PATH = new URL("../audit-log.jsonl", import.meta.url);

export function appendAuditEntry(entry) {
  const line = JSON.stringify({ timestamp: new Date().toISOString(), ...entry }) + "\n";
  fs.appendFileSync(LOG_PATH, line);
}

export function resetAuditLog() {
  fs.writeFileSync(LOG_PATH, "");
}

export function readAuditLog() {
  if (!fs.existsSync(LOG_PATH)) return [];
  return fs
    .readFileSync(LOG_PATH, "utf-8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}
