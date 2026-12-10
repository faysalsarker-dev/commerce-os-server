import prisma from "../../lib/prisma";
import { AppError } from "../../errors/AppError";
import { $Enums, Prisma } from "../../generated/prisma/client";
import { broadcastStockUpdate, type StockUpdatePayload } from "../../config/socket";
import { getById } from "../../services/base.service";
import { getRefundsQuerySchema } from "./refund.validation";

export type CreateRefundPayload = {
  saleId: string;
  items: Array<{
    saleItemId: string;
    quantity: number;
    amount?: number;
  }>;
  method?:
    | "CASH"
    | "BKASH"
    | "NAGAD"
    | "ROCKET"
    | "CARD"
    | "BANK_TRANSFER"
    | "BANK"
    | "OTHER"
    | "MIX";
  payments?: Array<{
    method: $Enums.PaymentMethod;
    amount: number;
    reference?: string;
  }>;
  reason?: string;
  processedById?: string;
};

const mapPaymentMethod = (method?: string): $Enums.PaymentMethod => {
  switch (method?.toUpperCase()) {
    case "BKASH":
      return $Enums.PaymentMethod.BKASH;
    case "NAGAD":
      return $Enums.PaymentMethod.NAGAD;
    case "ROCKET":
      return $Enums.PaymentMethod.ROCKET;
    case "CARD":
      return $Enums.PaymentMethod.CARD;
    case "BANK":
    case "BANK_TRANSFER":
      return $Enums.PaymentMethod.BANK_TRANSFER;
    case "MIX":
      return $Enums.PaymentMethod.MIX;
    case "CASH":
    case "OTHER":
    default:
      return $Enums.PaymentMethod.CASH;
  }
};

export const createRefund = async (payload: CreateRefundPayload) => {
  const refundMethod = mapPaymentMethod(payload.method);

  const transactionResult = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT "id" FROM "Sale" WHERE "id" = ${payload.saleId} FOR UPDATE`,
    );
    const lockIds = [...new Set(payload.items.map((item) => item.saleItemId))].sort();
    if (lockIds.length) {
      await tx.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT "id" FROM "SaleItem" WHERE "id" IN (${Prisma.join(lockIds)}) ORDER BY "id" FOR UPDATE`,
      );
    }
    // 1. Fetch sale with existing items and refunds
    const sale = await tx.sale.findUnique({
      where: { id: payload.saleId },
      include: {
        items: true,
        refunds: {
          include: {
            items: true,
            payments: true,
          },
        },
        exchanges: { include: { items: true } },
      },
    });

    if (!sale) {
      throw new AppError("Sale not found", 404);
    }

    // Resolve staff user
    let processedById = payload.processedById?.trim();
    if (processedById) {
      const staffUser = await tx.user.findUnique({ where: { id: processedById } });
      if (!staffUser) {
        processedById = undefined;
      }
    }

    if (!processedById) {
      const fallbackUser =
        (await tx.user.findFirst({
          where: { status: $Enums.EmployeeStatus.ACTIVE },
        })) ?? (await tx.user.findFirst());

      if (!fallbackUser) {
        throw new AppError("No staff/user found to process refund.", 400);
      }
      processedById = fallbackUser.id;
    }

    // Map existing refunded quantities per saleItemId
    const refundedQtyMap = new Map<string, number>();
    for (const ref of sale.refunds) {
      for (const refItem of ref.items) {
        const current = refundedQtyMap.get(refItem.saleItemId) ?? 0;
        refundedQtyMap.set(refItem.saleItemId, current + refItem.quantity);
      }
    }
    const processedQtyMap = new Map(refundedQtyMap);
    for (const exchange of sale.exchanges) {
      for (const exchangeItem of exchange.items) {
        const current = processedQtyMap.get(exchangeItem.originalSaleItemId) ?? 0;
        processedQtyMap.set(
          exchangeItem.originalSaleItemId,
          current + exchangeItem.quantity,
        );
      }
    }

    const itemSubtotalCents = sale.items.map((item) =>
      Math.max(0, Math.round(Number(item.subtotal) * 100)),
    );
    const saleSubtotalCents = itemSubtotalCents.reduce(
      (sum, amount) => sum + amount,
      0,
    );
    const saleDiscountCents = Math.min(
      Math.max(0, Math.round(Number(sale.discount) * 100)),
      saleSubtotalCents,
    );
    const itemSaleDiscountCents = itemSubtotalCents.map((itemSubtotal) =>
      saleSubtotalCents > 0
        ? Math.floor((saleDiscountCents * itemSubtotal) / saleSubtotalCents)
        : 0,
    );
    const discountRemainders = itemSubtotalCents
      .map((itemSubtotal, index) => ({
        index,
        remainder:
          saleSubtotalCents > 0
            ? (saleDiscountCents * itemSubtotal) % saleSubtotalCents
            : 0,
      }))
      .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
    let unallocatedDiscountCents =
      saleDiscountCents -
      itemSaleDiscountCents.reduce((sum, amount) => sum + amount, 0);
    for (const { index } of discountRemainders) {
      if (unallocatedDiscountCents === 0) break;
      itemSaleDiscountCents[index] += 1;
      unallocatedDiscountCents -= 1;
    }
    const netRefundableCentsByItem = new Map(
      sale.items.map((item, index) => [
        item.id,
        Math.max(0, itemSubtotalCents[index] - itemSaleDiscountCents[index]),
      ]),
    );

    const preparedRefundItems: Prisma.RefundItemCreateWithoutRefundInput[] = [];
    const stockUpdates: StockUpdatePayload[] = [];
    let totalRefundCents = 0;

    for (const itemInput of payload.items) {
      const saleItem = sale.items.find((si) => si.id === itemInput.saleItemId);

      if (!saleItem) {
        throw new AppError(
          `Sale item ${itemInput.saleItemId} does not belong to sale ${payload.saleId}`,
          400,
        );
      }

      const alreadyRefundedQty = processedQtyMap.get(saleItem.id) ?? 0;
      const maxRefundableQty = saleItem.quantity - alreadyRefundedQty;

      if (itemInput.quantity > maxRefundableQty) {
        throw new AppError(
          `Cannot refund ${itemInput.quantity} units for product ${saleItem.productName}. Maximum refundable: ${maxRefundableQty}`,
          400,
        );
      }

      const netRefundableCents =
        netRefundableCentsByItem.get(saleItem.id) ?? 0;
      const calculatedAmountCents =
        saleItem.quantity > 0
          ? Math.round(
              (netRefundableCents * itemInput.quantity) / saleItem.quantity,
            )
          : 0;
      if (
        itemInput.amount !== undefined &&
        Math.round(itemInput.amount * 100) !== calculatedAmountCents
      ) {
        throw new AppError(
          "Refund amount changed. Refresh the sale and try again.",
          409,
        );
      }
      const calculatedAmount = calculatedAmountCents / 100;

      totalRefundCents += calculatedAmountCents;

      // 2. Increment stock quantity in ProductVariant
      const updatedVariant = await tx.productVariant.update({
        where: { id: saleItem.variantId },
        data: {
          stockQty: { increment: itemInput.quantity },
        },
        include: {
          size: true,
          productColor: {
            include: {
              product: true,
            },
          },
        },
      });

      // 3. Create StockMovement for return
      await tx.stockMovement.create({
        data: {
          variantId: saleItem.variantId,
          type: $Enums.StockMovementType.RETURN_IN,
          quantity: itemInput.quantity,
          reason: payload.reason ?? `Refund for Sale ${sale.invoiceNo}`,
        },
      });

      preparedRefundItems.push({
        saleItem: { connect: { id: saleItem.id } },
        variantId: saleItem.variantId,
        quantity: itemInput.quantity,
        amount: calculatedAmount,
      });

      stockUpdates.push({
        variantId: saleItem.variantId,
        productId: updatedVariant.productColor?.product?.id,
        productName: updatedVariant.productColor?.product?.name,
        colorName: updatedVariant.productColor?.colorName,
        size: updatedVariant.size.size,
        stockQty: updatedVariant.stockQty,
        movementType: "RETURN_IN",
        updatedAt: new Date(),
      });

      processedQtyMap.set(saleItem.id, alreadyRefundedQty + itemInput.quantity);
      refundedQtyMap.set(
        saleItem.id,
        (refundedQtyMap.get(saleItem.id) ?? 0) + itemInput.quantity,
      );
    }

    const totalRefundAmount = totalRefundCents / 100;
    const dueAmountCents = Math.max(0, Math.round(Number(sale.dueAmount) * 100));
    const dueOffsetCents = Math.min(totalRefundCents, dueAmountCents);
    const cashPayoutCents = totalRefundCents - dueOffsetCents;

    if (
      cashPayoutCents > 0 &&
      refundMethod === $Enums.PaymentMethod.MIX &&
      !payload.payments
    ) {
      throw new AppError(
        "MIX refund method requires individual refund payment entries.",
        400,
      );
    }

    const refundPayments = payload.payments
      ? payload.payments.map((payment) => ({
          method: payment.method,
          amount: Math.round(payment.amount * 100) / 100,
          reference: payment.reference ?? null,
        }))
      : cashPayoutCents > 0
        ? [
            {
              method: refundMethod,
              amount: cashPayoutCents / 100,
              reference: null,
            },
          ]
        : [];
    const refundPaymentCents = refundPayments.reduce(
      (sum, payment) => sum + Math.round(payment.amount * 100),
      0,
    );

    if (refundPaymentCents !== cashPayoutCents) {
      throw new AppError(
        "Refund payment amounts must equal the cash payout after applying the sale's due balance.",
        400,
      );
    }
    if (
      Math.round(Number(sale.refundedAmount) * 100) + totalRefundCents >
      Math.round(Number(sale.total) * 100)
    ) {
      throw new AppError("Refund amount cannot exceed the remaining sale value.", 400);
    }

    const alreadyPaidOutCents = sale.refunds.reduce(
      (sum, refund) =>
        sum +
        refund.payments.reduce(
          (paymentSum, payment) =>
            paymentSum + Math.round(Number(payment.amount) * 100),
          0,
        ),
      0,
    );
    const availablePaidCents = Math.max(
      0,
      Math.round(Number(sale.paidAmount) * 100) - alreadyPaidOutCents,
    );
    if (cashPayoutCents > availablePaidCents) {
      throw new AppError(
        "Cash payout cannot exceed the sale's remaining collected payments.",
        400,
      );
    }

    const refundMethods = new Set(refundPayments.map((payment) => payment.method));
    const aggregateRefundMethod =
      refundPayments.length === 0
        ? $Enums.PaymentMethod.CASH
        : refundMethods.size > 1
          ? $Enums.PaymentMethod.MIX
          : refundPayments[0].method;

    // 4. Create Refund record with its item and payout ledgers
    const refund = await tx.refund.create({
      data: {
        saleId: sale.id,
        amount: totalRefundAmount,
        method: aggregateRefundMethod,
        reason: payload.reason ?? null,
        processedById,
        items: {
          create: preparedRefundItems,
        },
        ...(refundPayments.length > 0 && {
          payments: {
            create: refundPayments,
          },
        }),
      },
      include: {
        payments: true,
        items: {
          include: {
            saleItem: true,
          },
        },
        processedBy: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    // 5. Update Sale refundedAmount and statuses
    const newTotalRefunded =
      (Math.round(Number(sale.refundedAmount) * 100) + totalRefundCents) / 100;

    let isFullyRefunded = true;
    for (const si of sale.items) {
      const refQty = refundedQtyMap.get(si.id) ?? 0;
      if (refQty < si.quantity) {
        isFullyRefunded = false;
        break;
      }
    }

    const newSaleStatus = isFullyRefunded
      ? $Enums.SaleStatus.RETURNED
      : $Enums.SaleStatus.PARTIALLY_RETURNED;

    const remainingDueCents = dueAmountCents - dueOffsetCents;
    const newPaymentStatus = isFullyRefunded
      ? $Enums.PaymentStatus.REFUNDED
      : $Enums.PaymentStatus.PARTIALLY_REFUNDED;

    const updatedSale = await tx.sale.update({
      where: { id: sale.id },
      data: {
        refundedAmount: newTotalRefunded,
        dueAmount: remainingDueCents / 100,
        ...(remainingDueCents === 0 && { dueDate: null }),
        status: newSaleStatus,
        paymentStatus: newPaymentStatus,
      },
    });
    if (dueOffsetCents > 0 && sale.customerId) {
      const customerDueUpdate = await tx.customer.updateMany({
        where: {
          id: sale.customerId,
          totalDue: { gte: dueOffsetCents / 100 },
        },
        data: { totalDue: { decrement: dueOffsetCents / 100 } },
      });
      if (customerDueUpdate.count === 0) {
        throw new AppError(
          "Customer due balance is lower than the amount being offset.",
          409,
        );
      }
    }
    if (isFullyRefunded) {
      const linkedOrder = await tx.order.findUnique({
        where: { saleId: sale.id },
        select: { id: true, status: true },
      });
      if (linkedOrder && linkedOrder.status !== "RETURNED") {
        await tx.order.update({
          where: { id: linkedOrder.id },
          data: { status: "RETURNED" },
        });
        await tx.orderStatusHistory.create({
          data: { orderId: linkedOrder.id, status: "RETURNED", changedById: processedById },
        });
      }
    }

    return {
      refund,
      sale: updatedSale,
      stockUpdates,
    };
  });

  for (const update of transactionResult.stockUpdates) {
    broadcastStockUpdate(update);
  }

  return {
    refund: transactionResult.refund,
    sale: transactionResult.sale,
  };
};

export const getRefunds = async (query: Record<string, unknown>) => {
  const filters = getRefundsQuerySchema.parse(query);
  const conditions: Prisma.RefundWhereInput[] = [];

  if (filters.saleId) conditions.push({ saleId: filters.saleId });
  if (filters.processedById) {
    conditions.push({ processedById: filters.processedById });
  }
  if (filters.searchTerm) {
    conditions.push({
      OR: [
        {
          sale: {
            invoiceNo: { contains: filters.searchTerm, mode: "insensitive" },
          },
        },
        {
          sale: {
            customer: {
              is: {
                name: { contains: filters.searchTerm, mode: "insensitive" },
              },
            },
          },
        },
        {
          sale: {
            customer: {
              is: {
                phone: { contains: filters.searchTerm, mode: "insensitive" },
              },
            },
          },
        },
      ],
    });
  }

  const where: Prisma.RefundWhereInput = conditions.length
    ? { AND: conditions }
    : {};
  const skip = (filters.page - 1) * filters.limit;
  const [data, total] = await Promise.all([
    prisma.refund.findMany({
      where,
      select: {
        id: true,
        amount: true,
        refundedAt: true,
        sale: {
          select: {
            invoiceNo: true,
            createdAt: true,
            customer: {
              select: { id: true, name: true, phone: true, email: true },
            },
          },
        },
        items: {
          select: { quantity: true },
        },
        processedBy: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: { [filters.sortBy]: filters.sortOrder },
      skip,
      take: filters.limit,
    }),
    prisma.refund.count({ where }),
  ]);
  const totalPages = Math.ceil(total / filters.limit);

  return {
    data: data.map((refund) => ({
      id: refund.id,
      amount: refund.amount,
      quantity: refund.items.reduce((sum, item) => sum + item.quantity, 0),
      invoiceNo: refund.sale.invoiceNo,
      invoiceDate: refund.sale.createdAt,
      paymentDate: refund.refundedAt,
      customer: refund.sale.customer,
      processedBy: refund.processedBy,
    })),
    meta: {
      total,
      page: filters.page,
      limit: filters.limit,
      totalPages,
      hasNextPage: filters.page < totalPages,
      hasPrevPage: filters.page > 1,
    },
  };
};

const refundDetailInclude = {
  sale: {
    include: {
      customer: true,
    },
  },
  items: {
    include: {
      saleItem: {
        include: {
          variant: {
            include: {
              size: true,
              productColor: {
                include: {
                  product: {
                    include: {
                      category: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
  payments: true,
  processedBy: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
} satisfies Prisma.RefundInclude;

type RefundDetail = Prisma.RefundGetPayload<{ include: typeof refundDetailInclude }>;

export const getRefundById = async (id: string): Promise<RefundDetail> => {
  const refund = await getById<RefundDetail>(
    prisma.refund,
    id,
    refundDetailInclude,
  );
  return refund;
};

export const getRefundsBySaleId = async (saleId: string) => {
  const refunds = await prisma.refund.findMany({
    where: { saleId },
    include: {
      payments: true,
      items: {
        include: {
          saleItem: true,
        },
      },
      processedBy: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });
console.log("refund data ",refunds)

  return refunds;
};

export const getExchangesBySaleId = async (saleId: string) => {
  return prisma.exchange.findMany({
    where: { saleId },
    include: {
      items: { include: { originalSaleItem: true, originalVariant: true, replacementVariant: true } },
      processedBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
  });
};

export const createExchange = async (payload: {
  saleId: string;
  reason?: string;
  processedById?: string;
  items: Array<{ saleItemId: string; replacementVariantId: string; quantity: number }>;
}) => {
  const stockUpdates: StockUpdatePayload[] = [];
  const exchange = await prisma.$transaction(async (tx) => {
    const saleItemIds = [...new Set(payload.items.map((item) => item.saleItemId))].sort();
    await tx.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT "id" FROM "SaleItem" WHERE "id" IN (${Prisma.join(saleItemIds)}) ORDER BY "id" FOR UPDATE`,
    );

    const sale = await tx.sale.findUnique({
      where: { id: payload.saleId },
      include: {
        items: true,
        refunds: { include: { items: true } },
        exchanges: { include: { items: true } },
      },
    });
    if (!sale) throw new AppError("Sale not found", 404);

    const processed = new Map<string, number>();
    for (const refund of sale.refunds) {
      for (const item of refund.items) {
        processed.set(item.saleItemId, (processed.get(item.saleItemId) ?? 0) + item.quantity);
      }
    }
    for (const priorExchange of sale.exchanges) {
      for (const item of priorExchange.items) {
        processed.set(item.originalSaleItemId, (processed.get(item.originalSaleItemId) ?? 0) + item.quantity);
      }
    }

    const itemCreates: Prisma.ExchangeItemCreateWithoutExchangeInput[] = [];
    for (const input of payload.items) {
      const soldItem = sale.items.find((item) => item.id === input.saleItemId);
      if (!soldItem) throw new AppError("Sale item does not belong to this sale", 400);
      const consumed = processed.get(soldItem.id) ?? 0;
      if (input.quantity > soldItem.quantity - consumed) {
        throw new AppError(`Only ${soldItem.quantity - consumed} unit(s) remain eligible for exchange.`, 409);
      }
      const replacement = await tx.productVariant.findUnique({
        where: { id: input.replacementVariantId },
        include: { size: true, productColor: { include: { product: true } } },
      });
      if (!replacement) throw new AppError("Replacement variant not found", 404);
      if (replacement.id === soldItem.variantId) {
        throw new AppError("Replacement must be a different variant", 400);
      }
      const replacementPrice = Number(
        replacement.sellingPriceOverride ?? replacement.productColor.product.sellingPrice,
      );
      const replacementUnitCostSnapshot = Number(
        replacement.costPriceOverride ?? replacement.productColor.product.costPrice,
      );
      const originalUnitPrice = Number(soldItem.subtotal) / soldItem.quantity;
      const difference = Math.round((replacementPrice - originalUnitPrice) * 100) / 100;
      if (Math.abs(difference) > 0.009) {
        throw new AppError("This exchange requires a price settlement and cannot be balanced automatically.", 409);
      }

      const stockResult = await tx.productVariant.updateMany({
        where: { id: replacement.id, stockQty: { gte: input.quantity } },
        data: { stockQty: { decrement: input.quantity } },
      });
      if (!stockResult.count) throw new AppError("Insufficient replacement stock", 409);
      const returnedVariant = await tx.productVariant.update({
        where: { id: soldItem.variantId },
        data: { stockQty: { increment: input.quantity } },
        include: { size: true, productColor: { include: { product: true } } },
      });
      const replacementAfter = await tx.productVariant.findUniqueOrThrow({
        where: { id: replacement.id },
        include: { size: true, productColor: { include: { product: true } } },
      });
      await tx.stockMovement.createMany({ data: [
        { variantId: replacement.id, type: "SALE_OUT", quantity: input.quantity, reason: "Customer exchange replacement" },
        { variantId: soldItem.variantId, type: "RETURN_IN", quantity: input.quantity, reason: payload.reason ?? "Customer exchange" },
      ] });
      const toPayload = (variant: typeof replacement, movementType: "SALE_OUT" | "RETURN_IN"): StockUpdatePayload => ({
        variantId: variant.id,
        productId: variant.productColor.product.id,
        productName: variant.productColor.product.name,
        colorName: variant.productColor.colorName,
        size: variant.size.size,
        stockQty: variant.stockQty,
        movementType,
        updatedAt: new Date(),
      });
      stockUpdates.push(toPayload(replacementAfter, "SALE_OUT"), toPayload(returnedVariant, "RETURN_IN"));
      itemCreates.push({
        originalSaleItem: { connect: { id: soldItem.id } },
        originalVariant: { connect: { id: soldItem.variantId } },
        replacementVariant: { connect: { id: replacement.id } },
        quantity: input.quantity,
        unitPriceDifference: difference,
        replacementUnitCostSnapshot,
      });
      processed.set(soldItem.id, consumed + input.quantity);
    }

    return tx.exchange.create({
      data: {
        sale: { connect: { id: sale.id } },
        processedBy: payload.processedById ? { connect: { id: payload.processedById } } : undefined,
        reason: payload.reason,
        items: { create: itemCreates },
      },
      include: { items: true, processedBy: { select: { id: true, name: true } } },
    });
  });
  stockUpdates.forEach(broadcastStockUpdate);
  return exchange;
};
