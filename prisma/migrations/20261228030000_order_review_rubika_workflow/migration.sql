-- Add customer delivery/contact data and asynchronous Rubika notification workflow.

ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'NEEDS_CORRECTION';

ALTER TABLE "orders"
  ADD COLUMN "customerFirstName" TEXT,
  ADD COLUMN "customerLastName" TEXT,
  ADD COLUMN "customerPhone" TEXT,
  ADD COLUMN "shippingAddress" TEXT,
  ADD COLUMN "postalCode" TEXT,
  ADD COLUMN "customerNote" TEXT;

CREATE TYPE "NotificationOutboxStatus" AS ENUM (
  'PENDING',
  'PROCESSING',
  'SENT',
  'FAILED'
);

CREATE TABLE "notification_outbox" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "NotificationOutboxStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedAt" TIMESTAMP(3),
  "processedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "notification_outbox_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "notification_outbox_status_availableAt_idx"
  ON "notification_outbox"("status", "availableAt");

CREATE INDEX "notification_outbox_orderId_idx"
  ON "notification_outbox"("orderId");

CREATE TABLE "rubika_bot_sessions" (
  "chatId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "rubika_bot_sessions_pkey" PRIMARY KEY ("chatId")
);

CREATE INDEX "rubika_bot_sessions_expiresAt_idx"
  ON "rubika_bot_sessions"("expiresAt");
