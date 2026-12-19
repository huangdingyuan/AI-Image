import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import { outboxEvent } from "@/server/db/schema";
import { inngest } from "@/server/inngest/client";

export type OutboxTransportEvent = {
  id: string;
  name: string;
  data: Record<string, unknown>;
};

export type OutboxTransport = {
  send(event: OutboxTransportEvent): Promise<unknown>;
};

export type OutboxDispatchDependencies = {
  userId?: string;
  transport?: OutboxTransport;
  now?: () => Date;
};

export type OutboxDispatchResult = {
  delivered: number;
  failed: number;
};

const defaultTransport: OutboxTransport = {
  async send(event) {
    await inngest.send(event);
  },
};

export async function dispatchPendingOutbox(
  limit: number,
  deps: OutboxDispatchDependencies = {},
): Promise<OutboxDispatchResult> {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  if (safeLimit === 0) return { delivered: 0, failed: 0 };

  const statusFilter = eq(outboxEvent.status, "pending");
  const filter = deps.userId
    ? and(statusFilter, sql`${outboxEvent.payload}->>'userId' = ${deps.userId}`)
    : statusFilter;
  const rows = await db
    .select({
      id: outboxEvent.id,
      eventName: outboxEvent.eventName,
      payload: outboxEvent.payload,
    })
    .from(outboxEvent)
    .where(filter)
    .orderBy(asc(outboxEvent.createdAt), asc(outboxEvent.id))
    .limit(safeLimit);

  const transport = deps.transport ?? defaultTransport;
  const now = deps.now ?? (() => new Date());
  const result: OutboxDispatchResult = { delivered: 0, failed: 0 };

  for (const row of rows) {
    const event: OutboxTransportEvent = {
      id: `outbox:${row.id}`,
      name: row.eventName,
      data: row.payload,
    };

    try {
      await transport.send(event);
      const deliveredAt = now();
      try {
        await db
          .update(outboxEvent)
          .set({
            status: "delivered",
            attempts: sql`${outboxEvent.attempts} + 1`,
            lastError: null,
            lastAttemptedAt: deliveredAt,
            dispatchedAt: deliveredAt,
            updatedAt: deliveredAt,
          })
          .where(and(eq(outboxEvent.id, row.id), eq(outboxEvent.status, "pending")));
        result.delivered += 1;
      } catch {
        result.failed += 1;
      }
    } catch {
      const failedAt = now();
      try {
        await db
          .update(outboxEvent)
          .set({
            attempts: sql`${outboxEvent.attempts} + 1`,
            lastError: "dispatch_failed",
            lastAttemptedAt: failedAt,
            updatedAt: failedAt,
          })
          .where(and(eq(outboxEvent.id, row.id), eq(outboxEvent.status, "pending")));
      } catch {
        // The row remains pending for reconciliation; never expose infrastructure details.
      }
      result.failed += 1;
    }
  }

  return result;
}
