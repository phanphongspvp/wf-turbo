-- ADR-008: transactional outbox
CREATE TABLE "event_outbox" (
    "id" BIGSERIAL NOT NULL,
    "topic" VARCHAR(100) NOT NULL,
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ,

    CONSTRAINT "event_outbox_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "idx_event_outbox_pending" ON "event_outbox" ("processed_at", "id");
