// The only module that touches disk. Reads OpenCode's SQLite, never writes to it.
import { DatabaseSync } from "node:sqlite";

export const OPENCODE_DB = `${process.env.HOME}/.local/share/opencode/opencode.db`;

export function readBashCalls(dbPath = OPENCODE_DB) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rows = db
      .prepare(
        `select session_id as session,
                json_extract(data, '$.state.status') as status,
                json_extract(data, '$.state.input.command') as command
           from part
          where data like '%"tool":"bash"%'`,
      )
      .all();
    return rows.filter((row) => typeof row.command === "string" && row.command.trim() !== "");
  } finally {
    db.close();
  }
}
