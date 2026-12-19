import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { PRODUCT_RULES } from "../../config/product";

export const user = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    emailVerified: boolean("email_verified").default(false).notNull(),
    image: text("image"),
    locale: text("locale").default("zh-CN").notNull(),
    role: text("role").default("user").notNull(),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("user_email_unique").on(table.email),
    check("user_locale_valid", sql`${table.locale} in ('zh-CN', 'en')`),
    check("user_role_valid", sql`${table.role} in ('user', 'admin')`),
  ],
);

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("session_token_unique").on(table.token),
    index("session_user_id_idx").on(table.userId),
  ],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const creditWallet = pgTable(
  "credit_wallet",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    balance: integer("balance").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("credit_wallet_user_id_unique").on(table.userId),
    check("credit_wallet_balance_non_negative", sql`${table.balance} >= 0`),
  ],
);

export const creditTransaction = pgTable(
  "credit_transaction",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    type: text("type").notNull(),
    amount: integer("amount").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    referenceType: text("reference_type"),
    referenceId: text("reference_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("credit_transaction_idempotency_key_unique").on(table.idempotencyKey),
    index("credit_transaction_user_created_at_idx").on(table.userId, table.createdAt),
    index("credit_transaction_reference_idx").on(table.referenceType, table.referenceId),
    check(
      "credit_transaction_type_valid",
      sql`${table.type} in ('welcome_grant', 'generation_consume', 'generation_refund', 'admin_adjust')`,
    ),
    check("credit_transaction_balance_after_non_negative", sql`${table.balanceAfter} >= 0`),
  ],
);

export const template = pgTable(
  "template",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull(),
    titleZh: text("title_zh").notNull(),
    titleEn: text("title_en").notNull(),
    descriptionZh: text("description_zh").notNull(),
    descriptionEn: text("description_en").notNull(),
    promptPrefix: text("prompt_prefix").notNull(),
    defaultRatio: text("default_ratio").notNull(),
    coverKey: text("cover_key").notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("template_slug_unique").on(table.slug),
    index("template_enabled_sort_order_idx").on(table.enabled, table.sortOrder),
    check(
      "template_default_ratio_valid",
      sql`${table.defaultRatio} in ('1:1', '3:4', '4:3', '16:9', '9:16')`,
    ),
  ],
);

export const generationBatch = pgTable(
  "generation_batch",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    prompt: text("prompt").notNull(),
    templateSnapshot: jsonb("template_snapshot").$type<unknown>(),
    requestedCount: integer("requested_count").notNull(),
    cost: integer("cost").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    status: text("status").default("queued").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("generation_batch_user_id_idempotency_key_unique").on(
      table.userId,
      table.idempotencyKey,
    ),
    index("generation_batch_user_status_idx").on(table.userId, table.status),
    check(
      "generation_batch_prompt_length_valid",
      sql`char_length(${table.prompt}) between 1 and ${sql.raw(String(PRODUCT_RULES.maxPromptLength))}`,
    ),
    check(
      "generation_batch_requested_count_valid",
      sql`${table.requestedCount} between 1 and ${sql.raw(String(PRODUCT_RULES.maxImagesPerBatch))}`,
    ),
    check("generation_batch_cost_non_negative", sql`${table.cost} >= 0`),
    check(
      "generation_batch_cost_matches_requested_count",
      sql`${table.cost} = ${table.requestedCount}`,
    ),
    check(
      "generation_batch_status_valid",
      sql`${table.status} in ('queued', 'processing', 'completed', 'partially_failed', 'failed')`,
    ),
  ],
);

export const generationItem = pgTable(
  "generation_item",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => generationBatch.id),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    providerTaskId: text("provider_task_id"),
    status: text("status").default("queued").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    objectKey: text("object_key"),
    processingStartedAt: timestamp("processing_started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("generation_item_batch_id_idx").on(table.batchId),
    index("generation_item_user_status_idx").on(table.userId, table.status),
    index("generation_item_status_idx").on(table.status),
    check(
      "generation_item_status_valid",
      sql`${table.status} in ('queued', 'submitting', 'processing', 'finalizing', 'succeeded', 'failed')`,
    ),
    check("generation_item_attempts_non_negative", sql`${table.attempts} >= 0`),
  ],
);

export const work = pgTable(
  "work",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    itemId: uuid("item_id")
      .notNull()
      .references(() => generationItem.id),
    objectKey: text("object_key").notNull(),
    prompt: text("prompt").notNull(),
    templateSnapshot: jsonb("template_snapshot").$type<unknown>(),
    mimeType: text("mime_type").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("work_item_id_unique").on(table.itemId),
    index("work_user_deleted_created_at_idx").on(table.userId, table.deletedAt, table.createdAt),
    check("work_width_positive", sql`${table.width} > 0`),
    check("work_height_positive", sql`${table.height} > 0`),
    check("work_size_bytes_positive", sql`${table.sizeBytes} > 0`),
  ],
);

export const outboxEvent = pgTable(
  "outbox_event",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventName: text("event_name").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: text("status").default("pending").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    lastError: text("last_error"),
    lastAttemptedAt: timestamp("last_attempted_at", { withTimezone: true }),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("outbox_event_status_created_at_idx").on(table.status, table.createdAt),
    check("outbox_event_status_valid", sql`${table.status} in ('pending', 'delivered')`),
    check("outbox_event_attempts_non_negative", sql`${table.attempts} >= 0`),
  ],
);

export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    reason: text("reason"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("admin_audit_log_actor_created_at_idx").on(table.actorId, table.createdAt),
    index("admin_audit_log_target_idx").on(table.targetType, table.targetId),
  ],
);
