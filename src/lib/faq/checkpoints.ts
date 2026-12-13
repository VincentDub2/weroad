import { MemorySaver } from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";

export function checkpointConfig(env: NodeJS.ProcessEnv) {
  const mode = env.CHAT_CHECKPOINTER?.trim() || "auto";
  const hosted = env.VERCEL_ENV === "preview" || env.VERCEL_ENV === "production"
    || (env.VERCEL === "1" && env.VERCEL_ENV !== "development");
  const url = env.DATABASE_URL?.trim();
  if (mode === "postgres" || (mode === "auto" && (url || hosted))) {
    if (!url) throw new Error("Chat requires DATABASE_URL.");
    return { url, hosted };
  }
  if (hosted || !["auto", "memory"].includes(mode)) throw new Error("Invalid CHAT_CHECKPOINTER.");
  return { url: undefined, hosted };
}

const schema = process.env.NODE_TEST_CONTEXT ? "weroad_chat_test" : "weroad_chat";

export function database(url: string) {
  const pool = new Pool({ connectionString: url, max: 4, idleTimeoutMillis: 5000, connectionTimeoutMillis: 8000 });
  pool.on("error", () => console.warn("Idle chat database connection failed."));
  const saver = new PostgresSaver(pool, undefined, { schema });
  const leases = schema + ".active_turns";
  return {
    pool, saver, leases,
    async setup() {
      await saver.setup();
      await pool.query(`CREATE TABLE IF NOT EXISTS ${leases}
        (thread_id text PRIMARY KEY, token uuid NOT NULL, expires_at timestamptz NOT NULL)`);
    },
  };
}

export async function initializeCheckpoints(env: NodeJS.ProcessEnv) {
  const { url, hosted } = checkpointConfig(env);
  if (!url) {
    const active = new Set<string>();
    return {
      saver: new MemorySaver(),
      async acquire(id: string) {
        if (active.has(id)) return;
        active.add(id);
        return async () => { active.delete(id); };
      },
    };
  }
  const { pool, saver, leases } = database(url);
  try {
    await pool.query(`SELECT 1 FROM ${leases} LIMIT 0`);
    if (hosted) attachDatabasePool(pool);
  } catch (error) {
    await pool.end();
    throw error;
  }

  return {
    saver,
    // Coordinate writers across instances without pinning a connection during model calls.
    async acquire(id: string, elapsedMs: number) {
      const token = crypto.randomUUID();
      const result = await pool.query(`INSERT INTO ${leases} AS active VALUES ($1, $2, now() + $3 * interval '1 millisecond')
        ON CONFLICT (thread_id) DO UPDATE SET token = excluded.token, expires_at = excluded.expires_at
        WHERE active.expires_at < now()`, [id, token, elapsedMs + 60_000]);
      if (!result.rowCount) return;
      return async () => {
        await pool.query(`DELETE FROM ${leases} WHERE thread_id = $1 AND token = $2`, [id, token]);
      };
    },
  };
}

export function sharedCheckpoints(init = () => initializeCheckpoints(process.env)) {
  let pending: ReturnType<typeof initializeCheckpoints> | undefined;
  return () => pending ??= init().catch(error => {
    pending = undefined;
    throw error;
  });
}

export const checkpoints = sharedCheckpoints();
