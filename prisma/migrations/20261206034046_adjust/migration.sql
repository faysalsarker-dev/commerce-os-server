-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE 'RETURNED_REQUEST';

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "cost" DECIMAL(12,2);
