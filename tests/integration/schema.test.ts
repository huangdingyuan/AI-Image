import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, pool } from "@/server/db/client";
import { resetDatabase } from "./helpers";

beforeAll(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

describe("database schema", () => {
  it("contains the Better Auth identity and MVP domain tables", async () => {
    const result = await db.execute(sql`
      select table_name
      from information_schema.tables
      where table_schema = 'public'
    `);
    const names = result.map((row) => String(row.table_name));

    expect(names).toEqual(
      expect.arrayContaining([
        "user",
        "session",
        "account",
        "verification",
        "credit_wallet",
        "credit_transaction",
        "template",
        "generation_batch",
        "generation_item",
        "work",
        "outbox_event",
        "admin_audit_log",
      ]),
    );
  });

  it("contains unique keys and non-negative credit constraints", async () => {
    const constraints = await db.execute(sql`
      select constraint_name
      from information_schema.table_constraints
      where table_schema = 'public'
        and constraint_type = 'CHECK'
    `);
    const uniqueIndexes = await db.execute(sql`
      select indexname
      from pg_indexes
      where schemaname = 'public'
        and indexdef like 'CREATE UNIQUE INDEX%'
    `);
    const names = [
      ...constraints.map((row) => String(row.constraint_name)),
      ...uniqueIndexes.map((row) => String(row.indexname)),
    ];

    expect(names).toEqual(
      expect.arrayContaining([
        "credit_wallet_user_id_unique",
        "credit_wallet_balance_non_negative",
        "credit_transaction_idempotency_key_unique",
        "generation_batch_user_id_idempotency_key_unique",
        "work_item_id_unique",
      ]),
    );
  });

  it("indexes user status, template ordering, and pending outbox queries", async () => {
    const result = await db.execute(sql`
      select indexname
      from pg_indexes
      where schemaname = 'public'
    `);
    const names = result.map((row) => String(row.indexname));

    expect(names).toEqual(
      expect.arrayContaining([
        "generation_batch_user_status_idx",
        "generation_item_user_status_idx",
        "template_enabled_sort_order_idx",
        "outbox_event_status_created_at_idx",
      ]),
    );
  });

  it("rejects a generation batch whose cost differs from its requested count", async () => {
    await db.execute(sql`
      insert into "user" (id, name, email)
      values ('cost-user', 'Cost User', 'cost@example.com')
    `);

    await expect(
      db.execute(sql`
        insert into generation_batch (
          user_id,
          prompt,
          requested_count,
          cost,
          idempotency_key
        )
        values ('cost-user', 'A valid prompt', 4, 0, 'cost-mismatch')
      `),
    ).rejects.toMatchObject({
      cause: {
        code: "23514",
        constraint_name: "generation_batch_cost_matches_requested_count",
      },
    });
  });
});
