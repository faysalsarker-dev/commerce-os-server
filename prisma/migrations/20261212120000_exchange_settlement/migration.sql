-- AlterTable
ALTER TABLE "Exchange"
ADD COLUMN "dueOffsetAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN "payoutAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN "payoutMethod" "PaymentMethod",
ADD COLUMN "payoutReference" TEXT,
ADD COLUMN "replacementSaleId" TEXT,
ADD COLUMN "returnAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN "returnRefundId" TEXT;

-- AlterTable
ALTER TABLE "ExchangeItem"
ADD COLUMN "replacementAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN "returnedAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "Exchange_replacementSaleId_key" ON "Exchange"("replacementSaleId");

-- CreateIndex
CREATE UNIQUE INDEX "Exchange_returnRefundId_key" ON "Exchange"("returnRefundId");

-- AddForeignKey
ALTER TABLE "Exchange"
ADD CONSTRAINT "Exchange_replacementSaleId_fkey"
FOREIGN KEY ("replacementSaleId") REFERENCES "Sale"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exchange"
ADD CONSTRAINT "Exchange_returnRefundId_fkey"
FOREIGN KEY ("returnRefundId") REFERENCES "Refund"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
