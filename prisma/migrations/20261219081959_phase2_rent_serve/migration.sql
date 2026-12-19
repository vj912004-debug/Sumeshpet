-- AlterTable
ALTER TABLE "SalesDoc" ADD COLUMN     "amcContractId" TEXT,
ADD COLUMN     "billingRef" TEXT,
ADD COLUMN     "periodFrom" DATE,
ADD COLUMN     "periodTo" DATE,
ADD COLUMN     "rentalContractId" TEXT,
ADD COLUMN     "serviceCallId" TEXT;

-- AlterTable
ALTER TABLE "SalesDocLine" ADD COLUMN     "billingNote" TEXT,
ADD COLUMN     "periodFrom" DATE,
ADD COLUMN     "periodTo" DATE,
ADD COLUMN     "rentalLineId" TEXT;

-- CreateTable
CREATE TABLE "RentalMachine" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "code" TEXT NOT NULL,
    "serialNo" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "itemId" TEXT,
    "capacityLph" INTEGER,
    "stages" INTEGER,
    "mounting" TEXT,
    "yearOfMfg" INTEGER,
    "purchaseDate" DATE,
    "purchaseCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "location" TEXT NOT NULL DEFAULT 'Rental yard',
    "hourMeter" DECIMAL(18,1) NOT NULL DEFAULT 0,
    "qrToken" TEXT NOT NULL,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "RentalMachine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalRateCard" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "companyId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "dayRate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "weekRate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "monthRate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "floorMonthRate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "minDays" INTEGER NOT NULL DEFAULT 30,
    "depositAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "operatorDayRate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "defaultBasis" TEXT NOT NULL DEFAULT 'MONTH',
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "RentalRateCard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerEquipment" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "companyId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "siteAddressId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'TRANSFORMER',
    "name" TEXT NOT NULL,
    "serialNo" TEXT,
    "make" TEXT,
    "ratingKva" INTEGER,
    "voltageClass" TEXT,
    "oilQtyLtr" INTEGER,
    "yearOfMfg" INTEGER,
    "itemId" TEXT,
    "commissionedOn" DATE,
    "warrantyUntil" DATE,
    "qrToken" TEXT NOT NULL,
    "oilVerdict" TEXT,
    "oilAlert" TEXT,
    "oilCheckedAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CustomerEquipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Technician" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "skills" TEXT NOT NULL DEFAULT '',
    "baseCity" TEXT NOT NULL DEFAULT 'Vadodara',
    "dayRate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Technician_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OilTestParameter" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "direction" TEXT NOT NULL DEFAULT 'MIN',
    "warnLimit" DECIMAL(18,4),
    "failLimit" DECIMAL(18,4) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "OilTestParameter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalContract" (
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
    "customerId" TEXT NOT NULL,
    "billingAddressId" TEXT NOT NULL,
    "siteAddressId" TEXT NOT NULL,
    "contactId" TEXT,
    "customerName" TEXT NOT NULL,
    "billingGstin" TEXT,
    "billingAddress" JSONB NOT NULL,
    "siteAddress" JSONB NOT NULL,
    "contactName" TEXT,
    "placeOfSupply" TEXT NOT NULL,
    "isInterState" BOOLEAN NOT NULL DEFAULT false,
    "customerPoNo" TEXT,
    "customerPoDate" DATE,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "currentEndDate" DATE NOT NULL,
    "billingBasis" TEXT NOT NULL DEFAULT 'MONTH',
    "minDays" INTEGER NOT NULL DEFAULT 30,
    "depositAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "depositReceived" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "depositReceivedOn" DATE,
    "depositRef" TEXT,
    "depositRefunded" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "depositRefundedOn" DATE,
    "damageDeducted" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "transportCharges" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "transportBilled" BOOLEAN NOT NULL DEFAULT false,
    "transportCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "operatorRequired" BOOLEAN NOT NULL DEFAULT false,
    "operatorDayRate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "terms" TEXT,
    "notes" TEXT,
    "sourceQuoteId" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "cancelledReason" TEXT,

    CONSTRAINT "RentalContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalContractLine" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "machineId" TEXT NOT NULL,
    "itemId" TEXT,
    "description" TEXT NOT NULL,
    "hsnSac" TEXT NOT NULL DEFAULT '997319',
    "taxRatePct" DECIMAL(5,2) NOT NULL DEFAULT 18,
    "rate" DECIMAL(18,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BOOKED',
    "dispatchedAt" DATE,
    "returnedAt" DATE,
    "billedUpTo" DATE,
    "minChargeBilled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "RentalContractLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalAmendment" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contractId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "oldEndDate" DATE NOT NULL,
    "newEndDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "byId" TEXT,
    "byName" TEXT,

    CONSTRAINT "RentalAmendment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalBooking" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "companyId" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "contractId" TEXT,
    "contractLineId" TEXT,
    "maintenanceJobId" TEXT,
    "label" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "RentalBooking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalChallan" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "companyId" TEXT NOT NULL,
    "fyId" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "docDate" DATE NOT NULL,
    "contractId" TEXT NOT NULL,
    "vehicleNo" TEXT,
    "transporter" TEXT,
    "lrNo" TEXT,
    "driverName" TEXT,
    "driverPhone" TEXT,
    "checklist" JSONB,
    "notes" TEXT,
    "createdByName" TEXT,

    CONSTRAINT "RentalChallan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalChallanLine" (
    "id" TEXT NOT NULL,
    "challanId" TEXT NOT NULL,
    "contractLineId" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "machineLabel" TEXT NOT NULL,
    "hourMeter" DECIMAL(18,1),
    "condition" TEXT NOT NULL DEFAULT 'OK',
    "remarks" TEXT,

    CONSTRAINT "RentalChallanLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DamageAssessment" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "companyId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "contractLineId" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "challanId" TEXT,
    "description" TEXT NOT NULL,
    "repairEstimate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "chargeAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ASSESSED',
    "maintenanceJobId" TEXT,
    "invoiceId" TEXT,

    CONSTRAINT "DamageAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaintenanceJob" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "companyId" TEXT NOT NULL,
    "fyId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "docDate" DATE NOT NULL,
    "machineId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "contractId" TEXT,
    "atSite" BOOLEAN NOT NULL DEFAULT false,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "workDone" TEXT,
    "labourCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "otherCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "MaintenanceJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaintenanceSpare" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "itemId" TEXT,
    "description" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "unitCost" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "MaintenanceSpare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalInvoiceRun" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "companyId" TEXT NOT NULL,
    "periodFrom" DATE NOT NULL,
    "periodTo" DATE NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'MANUAL',
    "byName" TEXT,
    "invoices" INTEGER NOT NULL DEFAULT 0,
    "totalValue" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "skipped" JSONB,

    CONSTRAINT "RentalInvoiceRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceCall" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "fyId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "reportedAt" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'PHONE',
    "kind" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "coverage" TEXT NOT NULL DEFAULT 'CHARGEABLE',
    "customerId" TEXT NOT NULL,
    "siteAddressId" TEXT,
    "contactId" TEXT,
    "customerName" TEXT NOT NULL,
    "siteLabel" TEXT,
    "siteCity" TEXT,
    "siteStateCode" TEXT,
    "contactName" TEXT,
    "contactPhone" TEXT,
    "equipmentId" TEXT,
    "rentalMachineId" TEXT,
    "rentalContractId" TEXT,
    "amcContractId" TEXT,
    "amcVisitId" TEXT,
    "description" TEXT NOT NULL,
    "reportedBy" TEXT,
    "responseDueAt" TIMESTAMP(3) NOT NULL,
    "resolutionDueAt" TIMESTAMP(3) NOT NULL,
    "respondedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "resolution" TEXT,
    "cancelledReason" TEXT,

    CONSTRAINT "ServiceCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceVisit" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "companyId" TEXT NOT NULL,
    "fyId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "callId" TEXT NOT NULL,
    "plannedDate" DATE NOT NULL,
    "plannedDays" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "leadTechnicianId" TEXT NOT NULL,
    "technicianIds" TEXT[],
    "kit" JSONB,
    "instructions" TEXT,
    "startedAt" TIMESTAMP(3),

    CONSTRAINT "ServiceVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteReport" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "companyId" TEXT NOT NULL,
    "fyId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "callId" TEXT NOT NULL,
    "arrivedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL,
    "hoursWorked" DECIMAL(6,2) NOT NULL,
    "workDone" TEXT NOT NULL,
    "checklist" JSONB,
    "oilProcessedLtr" INTEGER,
    "customerRemarks" TEXT,
    "signedByName" TEXT,
    "signatureAttachmentId" TEXT,
    "arrivalLat" DECIMAL(9,6),
    "arrivalLng" DECIMAL(9,6),
    "clientId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "submittedById" TEXT,
    "submittedByName" TEXT,
    "verifiedById" TEXT,
    "verifiedByName" TEXT,
    "verifiedAt" TIMESTAMP(3),

    CONSTRAINT "SiteReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OilReading" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "companyId" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "takenAt" TIMESTAMP(3) NOT NULL,
    "stage" TEXT NOT NULL,
    "values" JSONB NOT NULL,
    "verdict" TEXT NOT NULL,
    "flags" TEXT,
    "siteReportId" TEXT,
    "labReportId" TEXT,
    "takenByName" TEXT,

    CONSTRAINT "OilReading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabReport" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "companyId" TEXT NOT NULL,
    "fyId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "docDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "customerId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "equipmentId" TEXT,
    "callId" TEXT,
    "sampleNo" TEXT NOT NULL,
    "sampledAt" DATE NOT NULL,
    "receivedAt" DATE NOT NULL,
    "sampledBy" TEXT,
    "samplePoint" TEXT,
    "results" JSONB NOT NULL,
    "verdict" TEXT NOT NULL DEFAULT 'PASS',
    "remarks" TEXT,
    "testedByName" TEXT,
    "issuedAt" TIMESTAMP(3),
    "cancelledReason" TEXT,

    CONSTRAINT "LabReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseClaim" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "companyId" TEXT NOT NULL,
    "fyId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "claimDate" DATE NOT NULL,
    "technicianId" TEXT NOT NULL,
    "visitId" TEXT,
    "callId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3),
    "comment" TEXT,
    "clientId" TEXT,

    CONSTRAINT "ExpenseClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseLine" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "ExpenseLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AmcContract" (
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
    "customerId" TEXT NOT NULL,
    "billingAddressId" TEXT NOT NULL,
    "siteAddressId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "billingGstin" TEXT,
    "billingAddress" JSONB NOT NULL,
    "siteAddress" JSONB NOT NULL,
    "placeOfSupply" TEXT NOT NULL,
    "isInterState" BOOLEAN NOT NULL DEFAULT false,
    "customerPoNo" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "visitsPerYear" INTEGER NOT NULL DEFAULT 4,
    "scope" TEXT NOT NULL,
    "value" DECIMAL(18,2) NOT NULL,
    "sacCode" TEXT NOT NULL DEFAULT '998719',
    "taxRatePct" DECIMAL(5,2) NOT NULL DEFAULT 18,
    "billingFrequency" TEXT NOT NULL DEFAULT 'QUARTERLY',
    "responseHours" INTEGER NOT NULL DEFAULT 24,
    "renewedFromId" TEXT,
    "renewalQuoteId" TEXT,
    "sourceQuoteId" TEXT,
    "activatedAt" TIMESTAMP(3),
    "cancelledReason" TEXT,

    CONSTRAINT "AmcContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AmcEquipment" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,

    CONSTRAINT "AmcEquipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AmcVisit" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "callId" TEXT,

    CONSTRAINT "AmcVisit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RentalMachine_qrToken_key" ON "RentalMachine"("qrToken");

-- CreateIndex
CREATE INDEX "RentalMachine_companyId_status_idx" ON "RentalMachine"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RentalMachine_companyId_code_key" ON "RentalMachine"("companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "RentalRateCard_itemId_key" ON "RentalRateCard"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerEquipment_qrToken_key" ON "CustomerEquipment"("qrToken");

-- CreateIndex
CREATE INDEX "CustomerEquipment_companyId_customerId_idx" ON "CustomerEquipment"("companyId", "customerId");

-- CreateIndex
CREATE INDEX "CustomerEquipment_serialNo_idx" ON "CustomerEquipment"("serialNo");

-- CreateIndex
CREATE UNIQUE INDEX "Technician_userId_key" ON "Technician"("userId");

-- CreateIndex
CREATE INDEX "Technician_companyId_idx" ON "Technician"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "OilTestParameter_companyId_code_key" ON "OilTestParameter"("companyId", "code");

-- CreateIndex
CREATE INDEX "RentalContract_companyId_status_idx" ON "RentalContract"("companyId", "status");

-- CreateIndex
CREATE INDEX "RentalContract_docNo_trgm" ON "RentalContract" USING GIN ("docNo" gin_trgm_ops);

-- CreateIndex
CREATE UNIQUE INDEX "RentalContract_companyId_docNo_key" ON "RentalContract"("companyId", "docNo");

-- CreateIndex
CREATE INDEX "RentalContractLine_contractId_idx" ON "RentalContractLine"("contractId");

-- CreateIndex
CREATE INDEX "RentalContractLine_machineId_idx" ON "RentalContractLine"("machineId");

-- CreateIndex
CREATE INDEX "RentalAmendment_contractId_idx" ON "RentalAmendment"("contractId");

-- CreateIndex
CREATE UNIQUE INDEX "RentalBooking_contractLineId_key" ON "RentalBooking"("contractLineId");

-- CreateIndex
CREATE UNIQUE INDEX "RentalBooking_maintenanceJobId_key" ON "RentalBooking"("maintenanceJobId");

-- CreateIndex
CREATE INDEX "RentalBooking_machineId_fromDate_toDate_idx" ON "RentalBooking"("machineId", "fromDate", "toDate");

-- CreateIndex
CREATE INDEX "RentalChallan_contractId_idx" ON "RentalChallan"("contractId");

-- CreateIndex
CREATE UNIQUE INDEX "RentalChallan_companyId_docType_docNo_key" ON "RentalChallan"("companyId", "docType", "docNo");

-- CreateIndex
CREATE INDEX "RentalChallanLine_challanId_idx" ON "RentalChallanLine"("challanId");

-- CreateIndex
CREATE INDEX "DamageAssessment_contractId_idx" ON "DamageAssessment"("contractId");

-- CreateIndex
CREATE INDEX "MaintenanceJob_machineId_idx" ON "MaintenanceJob"("machineId");

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceJob_companyId_docNo_key" ON "MaintenanceJob"("companyId", "docNo");

-- CreateIndex
CREATE INDEX "MaintenanceSpare_jobId_idx" ON "MaintenanceSpare"("jobId");

-- CreateIndex
CREATE INDEX "RentalInvoiceRun_companyId_periodFrom_idx" ON "RentalInvoiceRun"("companyId", "periodFrom");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceCall_amcVisitId_key" ON "ServiceCall"("amcVisitId");

-- CreateIndex
CREATE INDEX "ServiceCall_companyId_status_idx" ON "ServiceCall"("companyId", "status");

-- CreateIndex
CREATE INDEX "ServiceCall_equipmentId_idx" ON "ServiceCall"("equipmentId");

-- CreateIndex
CREATE INDEX "ServiceCall_docNo_trgm" ON "ServiceCall" USING GIN ("docNo" gin_trgm_ops);

-- CreateIndex
CREATE UNIQUE INDEX "ServiceCall_companyId_docNo_key" ON "ServiceCall"("companyId", "docNo");

-- CreateIndex
CREATE INDEX "ServiceVisit_callId_idx" ON "ServiceVisit"("callId");

-- CreateIndex
CREATE INDEX "ServiceVisit_plannedDate_idx" ON "ServiceVisit"("plannedDate");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceVisit_companyId_docNo_key" ON "ServiceVisit"("companyId", "docNo");

-- CreateIndex
CREATE UNIQUE INDEX "SiteReport_visitId_key" ON "SiteReport"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "SiteReport_clientId_key" ON "SiteReport"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "SiteReport_companyId_docNo_key" ON "SiteReport"("companyId", "docNo");

-- CreateIndex
CREATE INDEX "OilReading_equipmentId_takenAt_idx" ON "OilReading"("equipmentId", "takenAt");

-- CreateIndex
CREATE INDEX "LabReport_equipmentId_idx" ON "LabReport"("equipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "LabReport_companyId_docNo_key" ON "LabReport"("companyId", "docNo");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseClaim_clientId_key" ON "ExpenseClaim"("clientId");

-- CreateIndex
CREATE INDEX "ExpenseClaim_technicianId_idx" ON "ExpenseClaim"("technicianId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseClaim_companyId_docNo_key" ON "ExpenseClaim"("companyId", "docNo");

-- CreateIndex
CREATE INDEX "ExpenseLine_claimId_idx" ON "ExpenseLine"("claimId");

-- CreateIndex
CREATE INDEX "AmcContract_companyId_status_idx" ON "AmcContract"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AmcContract_companyId_docNo_key" ON "AmcContract"("companyId", "docNo");

-- CreateIndex
CREATE UNIQUE INDEX "AmcEquipment_contractId_equipmentId_key" ON "AmcEquipment"("contractId", "equipmentId");

-- CreateIndex
CREATE INDEX "AmcVisit_contractId_idx" ON "AmcVisit"("contractId");

-- CreateIndex
CREATE INDEX "AmcVisit_dueDate_idx" ON "AmcVisit"("dueDate");

-- CreateIndex
CREATE INDEX "SalesDoc_rentalContractId_idx" ON "SalesDoc"("rentalContractId");

-- CreateIndex
CREATE INDEX "SalesDoc_amcContractId_idx" ON "SalesDoc"("amcContractId");

-- CreateIndex
CREATE INDEX "SalesDocLine_rentalLineId_idx" ON "SalesDocLine"("rentalLineId");

-- AddForeignKey
ALTER TABLE "RentalMachine" ADD CONSTRAINT "RentalMachine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalRateCard" ADD CONSTRAINT "RentalRateCard_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerEquipment" ADD CONSTRAINT "CustomerEquipment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerEquipment" ADD CONSTRAINT "CustomerEquipment_siteAddressId_fkey" FOREIGN KEY ("siteAddressId") REFERENCES "CustomerAddress"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerEquipment" ADD CONSTRAINT "CustomerEquipment_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalContract" ADD CONSTRAINT "RentalContract_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalContractLine" ADD CONSTRAINT "RentalContractLine_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "RentalContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalContractLine" ADD CONSTRAINT "RentalContractLine_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "RentalMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalAmendment" ADD CONSTRAINT "RentalAmendment_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "RentalContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalBooking" ADD CONSTRAINT "RentalBooking_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "RentalMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalChallan" ADD CONSTRAINT "RentalChallan_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "RentalContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalChallanLine" ADD CONSTRAINT "RentalChallanLine_challanId_fkey" FOREIGN KEY ("challanId") REFERENCES "RentalChallan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DamageAssessment" ADD CONSTRAINT "DamageAssessment_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "RentalContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceJob" ADD CONSTRAINT "MaintenanceJob_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "RentalMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceSpare" ADD CONSTRAINT "MaintenanceSpare_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "MaintenanceJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceCall" ADD CONSTRAINT "ServiceCall_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceCall" ADD CONSTRAINT "ServiceCall_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "CustomerEquipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceVisit" ADD CONSTRAINT "ServiceVisit_callId_fkey" FOREIGN KEY ("callId") REFERENCES "ServiceCall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteReport" ADD CONSTRAINT "SiteReport_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "ServiceVisit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OilReading" ADD CONSTRAINT "OilReading_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "CustomerEquipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabReport" ADD CONSTRAINT "LabReport_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseLine" ADD CONSTRAINT "ExpenseLine_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "ExpenseClaim"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AmcContract" ADD CONSTRAINT "AmcContract_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AmcEquipment" ADD CONSTRAINT "AmcEquipment_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "AmcContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AmcEquipment" ADD CONSTRAINT "AmcEquipment_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "CustomerEquipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AmcVisit" ADD CONSTRAINT "AmcVisit_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "AmcContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;
