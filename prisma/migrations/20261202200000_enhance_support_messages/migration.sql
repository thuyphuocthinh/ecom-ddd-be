-- AlterTable
ALTER TABLE "SupportTicketMessage"
ADD COLUMN "attachments" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "isInternal" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "SupportTicketMessage_ticketId_isInternal_createdAt_idx"
ON "SupportTicketMessage"("ticketId", "isInternal", "createdAt" ASC);
