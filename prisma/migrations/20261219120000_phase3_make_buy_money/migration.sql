-- AlterTable
ALTER TABLE "SalesDoc" ADD COLUMN     "ackDate" TIMESTAMP(3),
ADD COLUMN     "ackNo" TEXT,
ADD COLUMN     "commissionedBy" TEXT,
ADD COLUMN     "commissionedOn" DATE,
ADD COLUMN     "commissioningNotes" TEXT,
ADD COLUMN     "creditNoteReason" TEXT,
ADD COLUMN     "dispatchedAt" TIMESTAMP(3),
ADD COLUMN     "distanceKm" INTEGER,
ADD COLUMN     "dueDate" DATE,
ADD COLUMN     "einvoiceError" TEXT,
ADD COLUMN     "einvoiceStatus" TEXT,
ADD COLUMN     "ewbDate" TIMESTAMP(3),
ADD COLUMN     "ewbNo" TEXT,
ADD COLUMN     "ewbStatus" TEXT,
ADD COLUMN     "ewbValidUntil" TIMESTAMP(3),
ADD COLUMN     "irn" TEXT,
ADD COLUMN     "irnCancelledAt" TIMESTAMP(3),
ADD COLUMN     "locationId" TEXT,
ADD COLUMN     "lrDate" DATE,
ADD COLUMN     "lrNo" TEXT,
ADD COLUMN     "packages" JSONB,
ADD COLUMN     "paidAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "signedQr" TEXT,
ADD COLUMN     "transportMode" TEXT,
ADD COLUMN     "transporterGstin" TEXT,
ADD COLUMN     "transporterName" TEXT,
ADD COLUMN     "vehicleNo" TEXT;

-- CreateTable
CREATE TABLE "StockBalance" (
    "id" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "companyId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "value" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "StockBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockLedger" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "companyId" TEXT NOT NULL,
    "fyId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "qtyIn" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "qtyOut" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "balanceQty" DECIMAL(18,3) NOT NULL,
    "balanceValue" DECIMAL(18,2) NOT NULL,
    "refType" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "refNo" TEXT NOT NULL,
    "refLineId" TEXT,
    "workOrderId" TEXT,
    "serialNo" TEXT,
    "batchNo" TEXT,
    "note" TEXT,

    CONSTRAINT "StockLedger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockDoc" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "fyId" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "docDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "fromLocationId" TEXT,
    "toLocationId" TEXT,
    "workOrderId" TEXT,
    "vendorId" TEXT,
    "partyName" TEXT,
    "returnable" BOOLEAN NOT NULL DEFAULT false,
    "expectedReturn" DATE,
    "returnedAt" TIMESTAMP(3),
    "purpose" TEXT,
    "vehicleNo" TEXT,
    "reason" TEXT,
    "postedAt" TIMESTAMP(3),
    "postedByName" TEXT,
    "cancelledReason" TEXT,

    CONSTRAINT "StockDoc_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockDocLine" (
    "id" TEXT NOT NULL,
    "docId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "uomCode" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "systemQty" DECIMAL(18,3),
    "countedQty" DECIMAL(18,3),
    "rate" DECIMAL(18,4),
    "serialNo" TEXT,
    "note" TEXT,
    "orderBomLineId" TEXT,

    CONSTRAINT "StockDocLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BomTemplate" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "companyId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "labourHours" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "BomTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BomTemplateLine" (
    "id" TEXT NOT NULL,
    "bomId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "altItemIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "stage" TEXT,
    "note" TEXT,

    CONSTRAINT "BomTemplateLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BomChange" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "bomId" TEXT NOT NULL,
    "ecnNo" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "changes" JSONB NOT NULL,
    "userId" TEXT,
    "userName" TEXT,

    CONSTRAINT "BomChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkOrder" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "fyId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "docDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "soId" TEXT,
    "soLineId" TEXT,
    "soNo" TEXT,
    "customerName" TEXT,
    "itemId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "dueDate" DATE,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "storeLocationId" TEXT,
    "fgLocationId" TEXT,
    "serialNos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "progressPct" INTEGER NOT NULL DEFAULT 0,
    "labourRate" DECIMAL(18,2) NOT NULL DEFAULT 450,
    "overheadPct" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "releasedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "cancelledReason" TEXT,
    "notes" TEXT,

    CONSTRAINT "WorkOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderBomLine" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "uomCode" TEXT NOT NULL,
    "qtyPer" DECIMAL(18,3) NOT NULL,
    "requiredQty" DECIMAL(18,3) NOT NULL,
    "issuedQty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "stdRate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "path" TEXT,
    "stage" TEXT,
    "altItemIds" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "OrderBomLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionJobCard" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "companyId" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "stage" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "operatorName" TEXT,
    "plannedHours" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "actualHours" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "outsourced" BOOLEAN NOT NULL DEFAULT false,
    "vendorId" TEXT,
    "vendorName" TEXT,
    "challanNo" TEXT,
    "sentOn" DATE,
    "receivedOn" DATE,
    "jobWorkCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,

    CONSTRAINT "ProductionJobCard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QcInspection" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "companyId" TEXT NOT NULL,
    "fyId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "result" TEXT,
    "purchaseDocId" TEXT,
    "purchaseLineId" TEXT,
    "workOrderId" TEXT,
    "jobCardId" TEXT,
    "itemId" TEXT,
    "itemName" TEXT NOT NULL,
    "refNo" TEXT,
    "qtyInspected" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "qtyAccepted" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "qtyRejected" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "checks" JSONB,
    "inspectorName" TEXT,
    "inspectedAt" TIMESTAMP(3),
    "remarks" TEXT,

    CONSTRAINT "QcInspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestCertificate" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "companyId" TEXT NOT NULL,
    "fyId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "modelName" TEXT NOT NULL,
    "serialNo" TEXT NOT NULL,
    "customerName" TEXT,
    "soNo" TEXT,
    "testDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "capacityLph" INTEGER,
    "flowRateLph" DECIMAL(10,1),
    "vacuumMbar" DECIMAL(10,3),
    "heaterKw" DECIMAL(10,1),
    "oilTempC" DECIMAL(6,1),
    "bdvBeforeKv" DECIMAL(6,1),
    "bdvAfterKv" DECIMAL(6,1),
    "moistureBeforePpm" DECIMAL(8,1),
    "moistureAfterPpm" DECIMAL(8,1),
    "tests" JSONB,
    "result" TEXT,
    "remarks" TEXT,
    "testedByName" TEXT,
    "witnessedBy" TEXT,
    "issuedAt" TIMESTAMP(3),
    "issuedByName" TEXT,
    "cancelledReason" TEXT,

    CONSTRAINT "TestCertificate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseDoc" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "fyId" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "docDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "vendorId" TEXT,
    "vendorName" TEXT,
    "vendorGstin" TEXT,
    "vendorStateCode" TEXT,
    "placeOfSupply" TEXT NOT NULL DEFAULT '24',
    "isInterState" BOOLEAN NOT NULL DEFAULT false,
    "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discountTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "taxableTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cgstTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgstTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igstTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "taxTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "roundOff" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "grandTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "requiredBy" DATE,
    "workOrderId" TEXT,
    "locationId" TEXT,
    "paymentTerms" TEXT,
    "deliveryTerms" TEXT,
    "rfqVendorIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "vendorInvoiceNo" TEXT,
    "vendorInvoiceDate" DATE,
    "dueDate" DATE,
    "challanNo" TEXT,
    "vehicleNo" TEXT,
    "tdsSection" TEXT,
    "tdsRatePct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tdsAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "netPayable" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "paidAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "matchStatus" TEXT,
    "matchNotes" JSONB,
    "costCentre" TEXT,
    "notes" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "cancelledReason" TEXT,
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "PurchaseDoc_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseDocLine" (
    "id" TEXT NOT NULL,
    "docId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "itemId" TEXT,
    "description" TEXT NOT NULL,
    "hsnSac" TEXT NOT NULL,
    "uomCode" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "rate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discountPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "taxRatePct" DECIMAL(5,2) NOT NULL DEFAULT 18,
    "taxableAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cgst" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "lineTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sourceLineId" TEXT,
    "acceptedQty" DECIMAL(18,3),
    "rejectedQty" DECIMAL(18,3),
    "qcStatus" TEXT,
    "requiredBy" DATE,
    "workOrderId" TEXT,
    "matchNote" TEXT,

    CONSTRAINT "PurchaseDocLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RfqQuote" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "rfqId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "vendorName" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "rate" DECIMAL(18,2) NOT NULL,
    "leadDays" INTEGER,
    "remarks" TEXT,
    "isAwarded" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "RfqQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerAccount" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "group" TEXT NOT NULL,
    "parentId" TEXT,
    "isGroup" BOOLEAN NOT NULL DEFAULT false,
    "kind" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "bankAccountId" TEXT,
    "openingBalance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "LedgerAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "fyId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "voucherType" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "narration" TEXT,
    "refType" TEXT,
    "refId" TEXT,
    "refNo" TEXT,
    "status" TEXT NOT NULL DEFAULT 'POSTED',
    "total" DECIMAL(18,2) NOT NULL,
    "isAuto" BOOLEAN NOT NULL DEFAULT true,
    "createdByName" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledReason" TEXT,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalLine" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "accountId" TEXT NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "partyType" TEXT,
    "partyId" TEXT,
    "partyName" TEXT,
    "costCentre" TEXT,
    "note" TEXT,
    "bankLineId" TEXT,

    CONSTRAINT "JournalLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "fyId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "customerId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "tdsAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "mode" TEXT NOT NULL DEFAULT 'NEFT',
    "bankAccountId" TEXT NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'POSTED',
    "unallocated" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "journalId" TEXT,
    "cancelledReason" TEXT,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptAllocation" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "invoiceNo" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "ReceiptAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorPayment" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "fyId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "vendorId" TEXT NOT NULL,
    "vendorName" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'NEFT',
    "bankAccountId" TEXT NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'POSTED',
    "unallocated" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "journalId" TEXT,
    "cancelledReason" TEXT,

    CONSTRAINT "VendorPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAllocation" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "billNo" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "PaymentAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankStatement" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "companyId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "openingBalance" DECIMAL(18,2),
    "closingBalance" DECIMAL(18,2),

    CONSTRAINT "BankStatement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankStatementLine" (
    "id" TEXT NOT NULL,
    "statementId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "balance" DECIMAL(18,2),
    "status" TEXT NOT NULL DEFAULT 'UNMATCHED',
    "journalLineId" TEXT,
    "score" INTEGER,
    "matchedAt" TIMESTAMP(3),
    "matchedByName" TEXT,

    CONSTRAINT "BankStatementLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockBalance_companyId_idx" ON "StockBalance"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "StockBalance_itemId_locationId_key" ON "StockBalance"("itemId", "locationId");

-- CreateIndex
CREATE INDEX "StockLedger_itemId_locationId_date_idx" ON "StockLedger"("itemId", "locationId", "date");

-- CreateIndex
CREATE INDEX "StockLedger_refId_idx" ON "StockLedger"("refId");

-- CreateIndex
CREATE INDEX "StockLedger_workOrderId_idx" ON "StockLedger"("workOrderId");

-- CreateIndex
CREATE INDEX "StockLedger_companyId_date_idx" ON "StockLedger"("companyId", "date");

-- CreateIndex
CREATE INDEX "StockDoc_workOrderId_idx" ON "StockDoc"("workOrderId");

-- CreateIndex
CREATE INDEX "StockDoc_companyId_docType_status_idx" ON "StockDoc"("companyId", "docType", "status");

-- CreateIndex
CREATE UNIQUE INDEX "StockDoc_companyId_docType_docNo_key" ON "StockDoc"("companyId", "docType", "docNo");

-- CreateIndex
CREATE INDEX "StockDocLine_docId_idx" ON "StockDocLine"("docId");

-- CreateIndex
CREATE INDEX "StockDocLine_itemId_idx" ON "StockDocLine"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "BomTemplate_companyId_itemId_key" ON "BomTemplate"("companyId", "itemId");

-- CreateIndex
CREATE INDEX "BomTemplateLine_bomId_idx" ON "BomTemplateLine"("bomId");

-- CreateIndex
CREATE INDEX "BomTemplateLine_itemId_idx" ON "BomTemplateLine"("itemId");

-- CreateIndex
CREATE INDEX "BomChange_bomId_idx" ON "BomChange"("bomId");

-- CreateIndex
CREATE INDEX "WorkOrder_soId_idx" ON "WorkOrder"("soId");

-- CreateIndex
CREATE INDEX "WorkOrder_companyId_status_idx" ON "WorkOrder"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "WorkOrder_companyId_docNo_key" ON "WorkOrder"("companyId", "docNo");

-- CreateIndex
CREATE INDEX "OrderBomLine_workOrderId_idx" ON "OrderBomLine"("workOrderId");

-- CreateIndex
CREATE INDEX "OrderBomLine_itemId_idx" ON "OrderBomLine"("itemId");

-- CreateIndex
CREATE INDEX "ProductionJobCard_workOrderId_idx" ON "ProductionJobCard"("workOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionJobCard_companyId_docNo_key" ON "ProductionJobCard"("companyId", "docNo");

-- CreateIndex
CREATE INDEX "QcInspection_purchaseDocId_idx" ON "QcInspection"("purchaseDocId");

-- CreateIndex
CREATE INDEX "QcInspection_workOrderId_idx" ON "QcInspection"("workOrderId");

-- CreateIndex
CREATE INDEX "QcInspection_companyId_status_idx" ON "QcInspection"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "QcInspection_companyId_docNo_key" ON "QcInspection"("companyId", "docNo");

-- CreateIndex
CREATE INDEX "TestCertificate_workOrderId_idx" ON "TestCertificate"("workOrderId");

-- CreateIndex
CREATE INDEX "TestCertificate_serialNo_idx" ON "TestCertificate"("serialNo");

-- CreateIndex
CREATE UNIQUE INDEX "TestCertificate_companyId_docNo_key" ON "TestCertificate"("companyId", "docNo");

-- CreateIndex
CREATE INDEX "PurchaseDoc_companyId_docType_status_idx" ON "PurchaseDoc"("companyId", "docType", "status");

-- CreateIndex
CREATE INDEX "PurchaseDoc_vendorId_idx" ON "PurchaseDoc"("vendorId");

-- CreateIndex
CREATE INDEX "PurchaseDoc_docNo_trgm" ON "PurchaseDoc" USING GIN ("docNo" gin_trgm_ops);

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseDoc_companyId_docType_docNo_key" ON "PurchaseDoc"("companyId", "docType", "docNo");

-- CreateIndex
CREATE INDEX "PurchaseDocLine_docId_idx" ON "PurchaseDocLine"("docId");

-- CreateIndex
CREATE INDEX "PurchaseDocLine_sourceLineId_idx" ON "PurchaseDocLine"("sourceLineId");

-- CreateIndex
CREATE INDEX "PurchaseDocLine_itemId_idx" ON "PurchaseDocLine"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "RfqQuote_rfqId_vendorId_lineId_key" ON "RfqQuote"("rfqId", "vendorId", "lineId");

-- CreateIndex
CREATE INDEX "LedgerAccount_companyId_kind_idx" ON "LedgerAccount"("companyId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_companyId_code_key" ON "LedgerAccount"("companyId", "code");

-- CreateIndex
CREATE INDEX "JournalEntry_refId_idx" ON "JournalEntry"("refId");

-- CreateIndex
CREATE INDEX "JournalEntry_companyId_date_idx" ON "JournalEntry"("companyId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_companyId_docNo_key" ON "JournalEntry"("companyId", "docNo");

-- CreateIndex
CREATE INDEX "JournalLine_entryId_idx" ON "JournalLine"("entryId");

-- CreateIndex
CREATE INDEX "JournalLine_accountId_idx" ON "JournalLine"("accountId");

-- CreateIndex
CREATE INDEX "JournalLine_partyId_idx" ON "JournalLine"("partyId");

-- CreateIndex
CREATE INDEX "Receipt_customerId_idx" ON "Receipt"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_companyId_docNo_key" ON "Receipt"("companyId", "docNo");

-- CreateIndex
CREATE INDEX "ReceiptAllocation_receiptId_idx" ON "ReceiptAllocation"("receiptId");

-- CreateIndex
CREATE INDEX "ReceiptAllocation_invoiceId_idx" ON "ReceiptAllocation"("invoiceId");

-- CreateIndex
CREATE INDEX "VendorPayment_vendorId_idx" ON "VendorPayment"("vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorPayment_companyId_docNo_key" ON "VendorPayment"("companyId", "docNo");

-- CreateIndex
CREATE INDEX "PaymentAllocation_paymentId_idx" ON "PaymentAllocation"("paymentId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_billId_idx" ON "PaymentAllocation"("billId");

-- CreateIndex
CREATE INDEX "BankStatement_companyId_accountId_idx" ON "BankStatement"("companyId", "accountId");

-- CreateIndex
CREATE INDEX "BankStatementLine_statementId_idx" ON "BankStatementLine"("statementId");

-- CreateIndex
CREATE INDEX "BankStatementLine_journalLineId_idx" ON "BankStatementLine"("journalLineId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesDoc_irn_key" ON "SalesDoc"("irn");

-- AddForeignKey
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLedger" ADD CONSTRAINT "StockLedger_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockLedger" ADD CONSTRAINT "StockLedger_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocLine" ADD CONSTRAINT "StockDocLine_docId_fkey" FOREIGN KEY ("docId") REFERENCES "StockDoc"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BomTemplate" ADD CONSTRAINT "BomTemplate_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BomTemplateLine" ADD CONSTRAINT "BomTemplateLine_bomId_fkey" FOREIGN KEY ("bomId") REFERENCES "BomTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BomTemplateLine" ADD CONSTRAINT "BomTemplateLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BomChange" ADD CONSTRAINT "BomChange_bomId_fkey" FOREIGN KEY ("bomId") REFERENCES "BomTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderBomLine" ADD CONSTRAINT "OrderBomLine_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionJobCard" ADD CONSTRAINT "ProductionJobCard_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseDoc" ADD CONSTRAINT "PurchaseDoc_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseDocLine" ADD CONSTRAINT "PurchaseDocLine_docId_fkey" FOREIGN KEY ("docId") REFERENCES "PurchaseDoc"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseDocLine" ADD CONSTRAINT "PurchaseDocLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfqQuote" ADD CONSTRAINT "RfqQuote_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "PurchaseDoc"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerAccount" ADD CONSTRAINT "LedgerAccount_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "LedgerAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptAllocation" ADD CONSTRAINT "ReceiptAllocation_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Receipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "VendorPayment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "BankStatement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

