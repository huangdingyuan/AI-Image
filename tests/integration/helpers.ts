import { resolve } from "node:path";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { db } from "@/server/db/client";

const migrationsFolder = resolve("drizzle");

export async function resetDatabase() {
  await migrate(db, { migrationsFolder });

  const tables = await db.execute(sql`
    select tablename
    from pg_tables
    where schemaname = 'public'
      and tablename <> '__drizzle_migrations'
    order by tablename
  `);

  if (tables.length === 0) return;

  const identifiers = tables.map((row) => sql.identifier(String(row.tablename)));
  await db.execute(sql`
    truncate table ${sql.join(identifiers, sql`, `)} restart identity cascade
  `);
}
