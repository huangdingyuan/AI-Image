import { resolve } from "node:path";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { db } from "@/server/db/client";
import { env } from "@/server/env";

const migrationsFolder = resolve("drizzle");
const testDatabaseNamePattern = /(?:^|[_-])test(?:[_-]?\d+)?$/i;

function getDatabaseName(databaseUrl: string) {
  try {
    return decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\/+/, ""));
  } catch {
    return "";
  }
}

function assertTestDatabaseName(databaseName: string) {
  if (!testDatabaseNamePattern.test(databaseName)) {
    throw new Error(
      `Refusing destructive database operation: "${databaseName || "<unknown>"}" is not positively identified as a test database.`,
    );
  }
}

async function assertTestDatabase(database: typeof db) {
  assertTestDatabaseName(getDatabaseName(env.DATABASE_URL));

  const result = await database.execute(sql`select current_database() as name`);
  assertTestDatabaseName(String(result[0]?.name ?? ""));
}

export async function resetDatabase(database: typeof db = db) {
  await assertTestDatabase(database);
  await migrate(database, { migrationsFolder });
  await clearDatabase(database);
}

export async function clearDatabase(database: typeof db = db) {
  await assertTestDatabase(database);
  const tables = await database.execute(sql`
    select tablename
    from pg_tables
    where schemaname = 'public'
      and tablename <> '__drizzle_migrations'
    order by tablename
  `);

  if (tables.length === 0) return;

  const identifiers = tables.map((row) => sql.identifier(String(row.tablename)));
  await database.execute(sql`
    truncate table ${sql.join(identifiers, sql`, `)} restart identity cascade
  `);
}
