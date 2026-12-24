import { drizzle } from 'drizzle-orm/sqlite-proxy';
import * as schema from './schema';

type Context = { env: { DB: any }; user: { id: number; username: string; display_name: string; role: string } };
// Request-keyed context avoids mixing users or database bindings across concurrent requests.
const contexts = new WeakMap<Request, Context>();
export function bindContext(request: Request, context: Context) { contexts.set(request, context); }
export function getContext(request: Request) {
  const context = contexts.get(request);
  if (!context) throw new Error('평가 요청에 인증 컨텍스트가 없습니다.');
  return context;
}
// Drizzle calls the same in-process SQLite connection as the daily and master modules.
export function getDb(request: Request) {
  const { DB } = getContext(request).env;
  return drizzle(async (sql, params, method) => {
    const statement = DB.prepare(sql).bind(...params);
    if (method === "run") {
      const result = await statement.run();
      return { rows: [], changes: result.meta.changes, lastInsertRowid: result.meta.last_row_id };
    }
    const rows = await statement.raw();
    return { rows: method === "get" ? rows[0] : rows };
  }, { schema });
}
