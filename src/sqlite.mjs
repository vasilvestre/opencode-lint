// The only module that touches disk. Reads OpenCode's SQLite, never writes to it.
// OpenCode v2 stores tool calls in session_part; the v1 tables (part, message)
// stopped in October and reading them reports history as if it were current.
import { DatabaseSync } from "node:sqlite";

export const OPENCODE_DB = `${process.env.HOME}/.local/share/opencode/opencode.db`;

const SQL = `select sp.session_id as session,
                    json_extract(sp.data, '$.state.status') as status,
                    json_extract(sp.data, '$.state.input.command') as command,
                    s.agent as agent
               from session_part sp
               left join session_v2 s on s.id = sp.session_id
              where sp.type = 'tool'
                and json_extract(sp.data, '$.name') in ('shell', 'bash')
                and json_extract(sp.data, '$.state.input.command') is not null`;

export function readBashCalls(dbPath = OPENCODE_DB) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return db.prepare(SQL).all().filter((row) => typeof row.command === "string" && row.command.trim() !== "");
  } catch (error) {
    if (/no such table/i.test(error.message)) {
      throw new Error(`${dbPath} has no session_part table: this OpenCode install is v1, and opencode-lint reads v2 only`);
    }
    throw error;
  } finally {
    db.close();
  }
}
