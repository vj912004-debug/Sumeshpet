-- CreateTable
CREATE TABLE "OpeningBill" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "companyId" TEXT NOT NULL,
    "partyType" TEXT NOT NULL,
    "partyId" TEXT NOT NULL,
    "partyName" TEXT NOT NULL,
    "billNo" TEXT NOT NULL,
    "billDate" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "paidAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'STERP',
    "journalId" TEXT,

    CONSTRAINT "OpeningBill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OpeningBill_companyId_partyType_idx" ON "OpeningBill"("companyId", "partyType");

-- CreateIndex
CREATE UNIQUE INDEX "OpeningBill_companyId_partyType_partyId_billNo_key" ON "OpeningBill"("companyId", "partyType", "partyId", "billNo");
