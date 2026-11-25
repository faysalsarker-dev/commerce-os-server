/*
  Warnings:

  - You are about to drop the column `isVerified` on the `Customer` table. All the data in the column will be lost.
  - You are about to drop the column `otp` on the `Customer` table. All the data in the column will be lost.
  - You are about to drop the `CustomerCredential` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `_CustomerFavoriteProduct` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "CustomerCredential" DROP CONSTRAINT "CustomerCredential_customerId_fkey";

-- DropForeignKey
ALTER TABLE "_CustomerCartItem" DROP CONSTRAINT "_CustomerCartItem_A_fkey";

-- DropForeignKey
ALTER TABLE "_CustomerFavoriteProduct" DROP CONSTRAINT "_CustomerFavoriteProduct_A_fkey";

-- DropForeignKey
ALTER TABLE "_CustomerFavoriteProduct" DROP CONSTRAINT "_CustomerFavoriteProduct_B_fkey";

-- DropIndex
DROP INDEX "Customer_email_idx";

-- DropIndex
DROP INDEX "Customer_phone_idx";

-- AlterTable
ALTER TABLE "Customer" DROP COLUMN "isVerified",
DROP COLUMN "otp",
ADD COLUMN     "isMember" BOOLEAN NOT NULL DEFAULT false;

-- DropTable
DROP TABLE "CustomerCredential";

-- DropTable
DROP TABLE "_CustomerFavoriteProduct";

-- CreateTable
CREATE TABLE "CustomerAccount" (
    "customerId" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "phoneVerified" BOOLEAN NOT NULL DEFAULT false,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "otp" TEXT,
    "otpExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerAccount_pkey" PRIMARY KEY ("customerId")
);

-- CreateTable
CREATE TABLE "_CustomerFavorite" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_CustomerFavorite_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "_CustomerFavorite_B_index" ON "_CustomerFavorite"("B");

-- AddForeignKey
ALTER TABLE "CustomerAccount" ADD CONSTRAINT "CustomerAccount_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_CustomerFavorite" ADD CONSTRAINT "_CustomerFavorite_A_fkey" FOREIGN KEY ("A") REFERENCES "CustomerAccount"("customerId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_CustomerFavorite" ADD CONSTRAINT "_CustomerFavorite_B_fkey" FOREIGN KEY ("B") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_CustomerCartItem" ADD CONSTRAINT "_CustomerCartItem_A_fkey" FOREIGN KEY ("A") REFERENCES "CustomerAccount"("customerId") ON DELETE CASCADE ON UPDATE CASCADE;
