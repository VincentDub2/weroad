import { database } from "../src/lib/agent/checkpoints";

async function setup() {
  const url = process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL?.trim();
  if (!url) throw new Error("Set DATABASE_URL_UNPOOLED or DATABASE_URL.");
  const db = database(url);
  try {
    await db.setup();
    console.log("Chat checkpoint tables are ready.");
  } finally {
    await db.pool.end();
  }
}

setup().catch(() => {
  console.error("Could not initialize chat checkpoints. Check the direct database URL and schema permissions.");
  process.exitCode = 1;
});
