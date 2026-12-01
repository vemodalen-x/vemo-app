import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const cloudOperation = sqliteTable('cloud_operation', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull(),
  day: text('day').notNull(),
  actor: text('actor').notNull(),
  kind: text('kind').notNull(),
  units: integer('units').notNull(),
  state: text('state').notNull(),
  startedAt: integer('started_at').notNull(),
  leaseUntil: integer('lease_until').notNull(),
  expiresAt: integer('expires_at').notNull(),
  model: text('model'),
  requestedSize: text('requested_size'),
  failure: text('failure'),
}, table => [
  index('cloud_operation_usage').on(table.day, table.actor),
  index('cloud_operation_active').on(table.state, table.leaseUntil),
  index('cloud_operation_expiry').on(table.expiresAt),
]);
