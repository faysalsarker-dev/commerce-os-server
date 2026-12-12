import prisma from "../../lib/prisma";
import { AppError } from "../../errors/AppError";
import { $Enums, Prisma } from "../../generated/prisma/client";
import { broadcastStockUpdate, type StockUpdatePayload } from "../../config/socket";
import { getById } from "../../services/base.service";
import {
  getRefundsQuerySchema,
  type CreateExchangePayload,
} from "./refund.validation";

export type CreateRefundPayload = {
  saleId: string;
  idempotencyKey: string;
  items: Array<{
    saleItemId: string;
    quantity: number;
    amount?: number;
  }>;
  method?:
    | "CASH"
    | "BKASH"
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

const getNetRefundableCentsByItem = (
  items: Array<{ id: string; subtotal: number }>,
  saleDiscount: number,
) => {
  const itemSubtotalCents = items.map((item) =>
    Math.max(0, Math.round(item.subtotal * 100)),
  );
  const saleSubtotalCents = itemSubtotalCents.reduce(
    (sum, amount) => sum + amount,
    0,
  );
  const saleDiscountCents = Math.min(
    Math.max(0, Math.round(saleDiscount * 100)),
    saleSubtotalCents,
  );
  const itemDiscountCents = itemSubtotalCents.map((subtotalCents) =>
    saleSubtotalCents > 0
      ? Math.floor((saleDiscountCents * subtotalCents) / saleSubtotalCents)
      : 0,
  );
  const remainders = itemSubtotalCents
    .map((subtotalCents, index) => ({
      index,
      remainder:
        saleSubtotalCents > 0
          ? (saleDiscountCents * subtotalCents) % saleSubtotalCents
          : 0,
    }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  let unallocatedCents =
    saleDiscountCents -
    itemDiscountCents.reduce((sum, amount) => sum + amount, 0);
  for (const { index } of remainders) {
    if (unallocatedCents === 0) break;
    itemDiscountCents[index] += 1;
    unallocatedCents -= 1;
  }
  return new Map(
    items.map((item, index) => [
      item.id,
      Math.max(0, itemSubtotalCents[index] - itemDiscountCents[index]),
    ]),
  );
};

const generateExchangeInvoiceNo = () => {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = `${Date.now().toString().slice(-5)}${Math.floor(
    1000 + Math.random() * 9000,
  )}`;
  return `INV-${date}-${suffix}`;
};

const refundActionInclude = {
  payments: true,
  items: { include: { saleItem: true } },
  processedBy: { select: { id: true, name: true, email: true } },
} satisfies Prisma.RefundInclude;

export const createRefund = async (payload: CreateRefundPayload) => {
  const refundMethod = mapPaymentMethod(payload.method);

  const transactionResult = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT "id" FROM "Sale" WHERE "id" = ${payload.saleId} FOR UPDATE`,
    );
    const previousRequest = await tx.refund.findUnique({
      where: { idempotencyKey: payload.idempotencyKey },
      include: refundActionInclude,
    });
    if (previousRequest) {
      if (previousRequest.saleId !== payload.saleId) {
        throw new AppError(
          "This idempotency key has already been used for another sale.",
          409,
        );
      }
      const currentSale = await tx.sale.findUniqueOrThrow({
        where: { id: payload.saleId },
      });
      return {
        refund: previousRequest,
        sale: currentSale,
        stockUpdates: [],
      };
    }
    await tx.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT "id" FROM "SaleItem" WHERE "saleId" = ${payload.saleId} ORDER BY "id" FOR UPDATE`,
    );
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
    const exchangeRefundIds = new Set(
      sale.exchanges
        .map((exchange) => exchange.returnRefundId)
        .filter((id): id is string => id !== null),
    );
    const refundedQtyMap = new Map<string, number>();
    for (const ref of sale.refunds) {
      if (exchangeRefundIds.has(ref.id)) continue;
      for (const refItem of ref.items) {
        const current = refundedQtyMap.get(refItem.saleItemId) ?? 0;
        refundedQtyMap.set(refItem.saleItemId, current + refItem.quantity);
      }
    }
    const exchangedQtyMap = new Map<string, number>();
    for (const exchange of sale.exchanges) {
      for (const exchangeItem of exchange.items) {
        const current = exchangedQtyMap.get(exchangeItem.originalSaleItemId) ?? 0;
        exchangedQtyMap.set(
          exchangeItem.originalSaleItemId,
          current + exchangeItem.quantity,
        );
      }
    }

    const netRefundableCentsByItem = getNetRefundableCentsByItem(
      sale.items.map((item) => ({
        id: item.id,
        subtotal: Number(item.subtotal),
      })),
      Number(sale.discount),
    );

    const preparedRefundItems: Prisma.RefundItemCreateWithoutRefundInput[] = [];
    const stockUpdates: StockUpdatePayload[] = [];
    const requestedItems = new Map<string, number>();
    let totalRefundCents = 0;

    for (const itemInput of payload.items) {
      const saleItem = sale.items.find((si) => si.id === itemInput.saleItemId);

      if (!saleItem) {
        throw new AppError(
          `Sale item ${itemInput.saleItemId} does not belong to sale ${payload.saleId}`,
          400,
        );
      }

      if (requestedItems.has(saleItem.id)) {
        throw new AppError("Each sale item can only appear once in a refund.", 400);
      }
      requestedItems.set(saleItem.id, itemInput.quantity);

      const alreadyRefundedQty = refundedQtyMap.get(saleItem.id) ?? 0;
      const alreadyExchangedQty = exchangedQtyMap.get(saleItem.id) ?? 0;
      const maxRefundableQty =
        saleItem.quantity - alreadyRefundedQty - alreadyExchangedQty;

      if (itemInput.quantity > maxRefundableQty) {
        throw new AppError(
          `Cannot refund ${itemInput.quantity} units for product ${saleItem.productName}. Maximum refundable: ${maxRefundableQty}`,
          400,
        );
      }

      const netRefundableCents =
        netRefundableCentsByItem.get(saleItem.id) ?? 0;
      const alreadyProcessedQty =
        (refundedQtyMap.get(saleItem.id) ?? 0) +
        (exchangedQtyMap.get(saleItem.id) ?? 0);
      const calculatedAmountCents =
        saleItem.quantity > 0
          ? Math.round(
              (netRefundableCents * (alreadyProcessedQty + itemInput.quantity)) /
                saleItem.quantity,
            ) -
            Math.round(
              (netRefundableCents * alreadyProcessedQty) / saleItem.quantity,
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

      preparedRefundItems.push({
        saleItem: { connect: { id: saleItem.id } },
        variantId: saleItem.variantId,
        quantity: itemInput.quantity,
        amount: calculatedAmount,
      });
    }

    const totalRefundAmount = totalRefundCents / 100;
    const dueAmountCents = Math.max(
      0,
      Math.round(Number(sale.dueAmount) * 100),
    );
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
        `Refund payments must total ${(cashPayoutCents / 100).toFixed(2)} after applying ${(dueOffsetCents / 100).toFixed(2)} to the sale's due balance.`,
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

    for (const [saleItemId, quantity] of requestedItems) {
      const saleItem = sale.items.find((item) => item.id === saleItemId);
      if (!saleItem) {
        throw new AppError("Sale item no longer exists.", 409);
      }
      const updatedVariant = await tx.productVariant.update({
        where: { id: saleItem.variantId },
        data: { stockQty: { increment: quantity } },
        include: {
          size: true,
          productColor: { include: { product: true } },
        },
      });
      await tx.stockMovement.create({
        data: {
          variantId: saleItem.variantId,
          type: $Enums.StockMovementType.RETURN_IN,
          quantity,
          reason: payload.reason ?? `Refund for Sale ${sale.invoiceNo}`,
        },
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
    }

    const refund = await tx.refund.create({
      data: {
        saleId: sale.id,
        idempotencyKey: payload.idempotencyKey,
        amount: totalRefundAmount,
        method: aggregateRefundMethod,
        reason: payload.reason ?? null,
        processedById,
        items: { create: preparedRefundItems },
        ...(refundPayments.length > 0 && {
          payments: { create: refundPayments },
        }),
      },
      include: refundActionInclude,
    });

    // 5. Update Sale refundedAmount and statuses
    const newTotalRefunded =
      (Math.round(Number(sale.refundedAmount) * 100) + totalRefundCents) / 100;

    let isFullyRefunded = true;
    for (const si of sale.items) {
      const refQty =
        (refundedQtyMap.get(si.id) ?? 0) +
        (requestedItems.get(si.id) ?? 0);
      const exchangedQty = exchangedQtyMap.get(si.id) ?? 0;
      if (refQty + exchangedQty < si.quantity) {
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
  }, { timeout: 15000 });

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

  conditions.push({ exchangeReturn: { is: null } });
  const where: Prisma.RefundWhereInput = { AND: conditions };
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
    where: { saleId, exchangeReturn: { is: null } },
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

  return refunds;
};

export const getExchangesBySaleId = async (saleId: string) => {
  return prisma.exchange.findMany({
    where: { saleId },
    include: {
      items: { include: { originalSaleItem: true, originalVariant: true, replacementVariant: true } },
      processedBy: { select: { id: true, name: true } },
      replacementSale: { include: { items: true, payments: true } },
      returnRefund: { include: { items: true, payments: true } },
    },
    orderBy: { createdAt: "desc" },
  });
};

export const createExchange = async (payload: CreateExchangePayload) => {
  const stockUpdates: StockUpdatePayload[] = [];
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT "id" FROM "Sale" WHERE "id" = ${payload.saleId} FOR UPDATE`,
    );
    await tx.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT "id" FROM "SaleItem" WHERE "saleId" = ${payload.saleId} ORDER BY "id" FOR UPDATE`,
    );

    const sale = await tx.sale.findUnique({
      where: { id: payload.saleId },
      include: {
        items: true,
        refunds: { include: { items: true, payments: true } },
        exchanges: { include: { items: true } },
      },
    });
    if (!sale) throw new AppError("Sale not found", 404);
    if (
      sale.status !== $Enums.SaleStatus.COMPLETED &&
      sale.status !== $Enums.SaleStatus.CONFIRMED &&
      sale.status !== $Enums.SaleStatus.PARTIALLY_RETURNED
    ) {
      throw new AppError("This sale is not eligible for an exchange.", 409);
    }

    const processedById = payload.processedById?.trim();
    if (!processedById || !(await tx.user.findUnique({ where: { id: processedById } }))) {
      throw new AppError("A valid staff user is required to process an exchange.", 400);
    }

    const exchangeRefundIds = new Set(
      sale.exchanges
        .map((exchange) => exchange.returnRefundId)
        .filter((id): id is string => id !== null),
    );
    const refundedQtyMap = new Map<string, number>();
    for (const refund of sale.refunds) {
      if (exchangeRefundIds.has(refund.id)) continue;
      for (const item of refund.items) {
        refundedQtyMap.set(
          item.saleItemId,
          (refundedQtyMap.get(item.saleItemId) ?? 0) + item.quantity,
        );
      }
    }
    const exchangedQtyMap = new Map<string, number>();
    for (const priorExchange of sale.exchanges) {
      for (const item of priorExchange.items) {
        exchangedQtyMap.set(
          item.originalSaleItemId,
          (exchangedQtyMap.get(item.originalSaleItemId) ?? 0) + item.quantity,
        );
      }
    }

    const netRefundableCentsByItem = getNetRefundableCentsByItem(
      sale.items.map((item) => ({
        id: item.id,
        subtotal: Number(item.subtotal),
      })),
      Number(sale.discount),
    );
    const lockedVariantIds = [
      ...new Set([
        ...sale.items
          .filter((item) => payload.items.some((input) => input.saleItemId === item.id))
          .map((item) => item.variantId),
        ...payload.items.map((item) => item.replacementVariantId),
      ]),
    ].sort();
    await tx.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT "id" FROM "ProductVariant" WHERE "id" IN (${Prisma.join(lockedVariantIds)}) ORDER BY "id" FOR UPDATE`,
    );
    const replacementVariants = await Promise.all(
      payload.items.map((input) =>
        tx.productVariant.findUnique({
          where: { id: input.replacementVariantId },
          include: { size: true, productColor: { include: { product: true } } },
        }),
      ),
    );

    const preparedItems: Array<{
      soldItem: (typeof sale.items)[number];
      replacement: NonNullable<(typeof replacementVariants)[number]>;
      quantity: number;
      returnedAmountCents: number;
      replacementAmountCents: number;
      replacementCost: number;
      difference: number;
    }> = [];
    let returnAmountCents = 0;
    let replacementTotalCents = 0;

    for (const [index, input] of payload.items.entries()) {
      const soldItem = sale.items.find((item) => item.id === input.saleItemId);
      if (!soldItem) throw new AppError("Sale item does not belong to this sale", 400);
      const alreadyProcessed =
        (refundedQtyMap.get(soldItem.id) ?? 0) +
        (exchangedQtyMap.get(soldItem.id) ?? 0);
      const remaining = soldItem.quantity - alreadyProcessed;
      if (input.quantity > remaining) {
        throw new AppError(
          `Only ${remaining} unit(s) remain eligible for exchange.`,
          409,
        );
      }
      const replacement = replacementVariants[index];
      if (!replacement) throw new AppError("Replacement variant not found", 404);
      if (replacement.id === soldItem.variantId) {
        throw new AppError("Replacement must be a different variant", 400);
      }
      const replacementUnitPriceCents = Math.max(
        0,
        Math.round(
          Number(
            replacement.sellingPriceOverride ??
              replacement.productColor.product.sellingPrice,
          ) * 100,
        ),
      );
      const replacementCost = Number(
        replacement.costPriceOverride ?? replacement.productColor.product.costPrice,
      );
      const netRefundableCents =
        netRefundableCentsByItem.get(soldItem.id) ?? 0;
      const returnedAmountCents =
        Math.round(
          (netRefundableCents * (alreadyProcessed + input.quantity)) /
            soldItem.quantity,
        ) -
        Math.round((netRefundableCents * alreadyProcessed) / soldItem.quantity);
      const replacementAmountCents =
        replacementUnitPriceCents * input.quantity;
      const differenceCents = replacementAmountCents - returnedAmountCents;
      preparedItems.push({
        soldItem,
        replacement,
        quantity: input.quantity,
        returnedAmountCents,
        replacementAmountCents,
        replacementCost,
        difference: Math.round(differenceCents / input.quantity) / 100,
      });
      returnAmountCents += returnedAmountCents;
      replacementTotalCents += replacementAmountCents;
    }

    const dueOffsetCents = Math.min(
      returnAmountCents,
      Math.max(0, Math.round(Number(sale.dueAmount) * 100)),
    );
    if (dueOffsetCents > 0 && !sale.customerId) {
      throw new AppError(
        "A customer is required to apply the return value to an outstanding sale balance.",
        409,
      );
    }
    const payoutCents = returnAmountCents - dueOffsetCents;
    const previousPayoutCents = sale.refunds.reduce(
      (sum, refund) =>
        sum +
        refund.payments.reduce(
          (paymentSum, payment) =>
            paymentSum + Math.round(Number(payment.amount) * 100),
          0,
        ),
      0,
    );
    if (
      payoutCents >
      Math.max(
        0,
        Math.round(Number(sale.paidAmount) * 100) - previousPayoutCents,
      )
    ) {
      throw new AppError(
        "Exchange refund cannot exceed the sale's remaining collected payments.",
        400,
      );
    }

    const replacementTotal = replacementTotalCents / 100;
    const replacementPayments = payload.payments
      ? payload.payments.map((payment) => ({
          method: payment.method,
          amount: Math.round(payment.amount * 100) / 100,
          reference: payment.reference ?? null,
        }))
      : payload.isFullPayment && replacementTotalCents > 0
        ? [
            {
              method: mapPaymentMethod(payload.paymentMethod),
              amount: replacementTotal,
              reference: null,
            },
          ]
        : [];
    const replacementPaidCents = replacementPayments.reduce(
      (sum, payment) => sum + Math.round(payment.amount * 100),
      0,
    );
    if (replacementPaidCents > replacementTotalCents) {
      throw new AppError(
        "Replacement payments cannot exceed the replacement sale total.",
        400,
      );
    }
    if (
      payload.isFullPayment &&
      replacementPaidCents !== replacementTotalCents
    ) {
      throw new AppError(
        "Replacement payments must equal the replacement sale total.",
        400,
      );
    }
    const replacementDueCents = replacementTotalCents - replacementPaidCents;
    if (replacementDueCents > 0 && !sale.customerId) {
      throw new AppError(
        "A customer is required when the replacement sale has a due balance.",
        400,
      );
    }

    const returnPayments = payoutCents > 0
      ? [{
          method: payload.refundMethod,
          amount: payoutCents / 100,
          reference: payload.refundReference ?? null,
        }]
      : [];
    const refundMethods = new Set(returnPayments.map((payment) => payment.method));
    const refundMethod =
      refundMethods.size === 0
        ? $Enums.PaymentMethod.CASH
        : returnPayments[0].method;
    const exchangeItemCreates: Prisma.ExchangeItemCreateWithoutExchangeInput[] =
      preparedItems.map((item) => ({
        originalSaleItem: { connect: { id: item.soldItem.id } },
        originalVariant: { connect: { id: item.soldItem.variantId } },
        replacementVariant: { connect: { id: item.replacement.id } },
        quantity: item.quantity,
        unitPriceDifference: item.difference,
        returnedAmount: item.returnedAmountCents / 100,
        replacementAmount: item.replacementAmountCents / 100,
        replacementUnitCostSnapshot: item.replacementCost,
      }));
    const replacementSaleItems: Prisma.SaleItemCreateWithoutSaleInput[] =
      preparedItems.map((item) => ({
        variant: { connect: { id: item.replacement.id } },
        productName: [
          item.replacement.productColor.product.name,
          item.replacement.productColor.colorName,
          item.replacement.size.size,
        ]
          .filter(Boolean)
          .join(" - "),
        sku: item.replacement.sku,
        unitPrice: item.replacementAmountCents / item.quantity / 100,
        unitCostSnapshot: item.replacementCost,
        quantity: item.quantity,
        discount: 0,
        subtotal: item.replacementAmountCents / 100,
      }));

    const stockDeltas = new Map<string, number>();
    const movements: Prisma.StockMovementCreateManyInput[] = [];
    for (const item of preparedItems) {
      stockDeltas.set(
        item.soldItem.variantId,
        (stockDeltas.get(item.soldItem.variantId) ?? 0) + item.quantity,
      );
      stockDeltas.set(
        item.replacement.id,
        (stockDeltas.get(item.replacement.id) ?? 0) - item.quantity,
      );
      movements.push(
        {
          variantId: item.soldItem.variantId,
          type: $Enums.StockMovementType.RETURN_IN,
          quantity: item.quantity,
          reason: payload.reason ?? `Exchange for Sale ${sale.invoiceNo}`,
        },
        {
          variantId: item.replacement.id,
          type: $Enums.StockMovementType.SALE_OUT,
          quantity: item.quantity,
          reason: `Replacement sale for Sale ${sale.invoiceNo}`,
        },
      );
    }
    for (const [variantId, delta] of [...stockDeltas].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      if (delta > 0) {
        await tx.productVariant.update({
          where: { id: variantId },
          data: { stockQty: { increment: delta } },
        });
      } else if (delta < 0) {
        const stockResult = await tx.productVariant.updateMany({
          where: { id: variantId, stockQty: { gte: Math.abs(delta) } },
          data: { stockQty: { decrement: Math.abs(delta) } },
        });
        if (stockResult.count === 0) {
          throw new AppError("Insufficient replacement stock.", 409);
        }
      }
    }
    await tx.stockMovement.createMany({ data: movements });
    const updatedVariants = await tx.productVariant.findMany({
      where: { id: { in: lockedVariantIds } },
      include: { size: true, productColor: { include: { product: true } } },
    });
    const variantById = new Map(updatedVariants.map((variant) => [variant.id, variant]));
    for (const movement of movements) {
      const variant = variantById.get(movement.variantId);
      if (!variant) continue;
      stockUpdates.push({
        variantId: variant.id,
        productId: variant.productColor.product.id,
        productName: variant.productColor.product.name,
        colorName: variant.productColor.colorName,
        size: variant.size.size,
        stockQty: variant.stockQty,
        movementType:
          movement.type === $Enums.StockMovementType.RETURN_IN
            ? "RETURN_IN"
            : "SALE_OUT",
        updatedAt: new Date(),
      });
    }

    const exchange = await tx.exchange.create({
      data: {
        sale: { connect: { id: sale.id } },
        processedBy: { connect: { id: processedById } },
        reason: payload.reason ?? null,
        returnAmount: returnAmountCents / 100,
        dueOffsetAmount: dueOffsetCents / 100,
        payoutAmount: payoutCents / 100,
        payoutMethod: payoutCents > 0 ? payload.refundMethod : null,
        payoutReference: payoutCents > 0 ? payload.refundReference ?? null : null,
        items: { create: exchangeItemCreates },
      },
      select: { id: true },
    });

    const replacementPaidAmount = replacementPaidCents / 100;
    const replacementDueAmount = replacementDueCents / 100;
    const replacementSale = await tx.sale.create({
      data: {
        invoiceNo: generateExchangeInvoiceNo(),
        customerId: sale.customerId,
        soldById: processedById,
        channel: sale.channel,
        status: $Enums.SaleStatus.COMPLETED,
        subtotal: replacementTotal,
        discount: 0,
        shippingFee: 0,
        total: replacementTotal,
        paidAmount: replacementPaidAmount,
        dueAmount: replacementDueAmount,
        dueDate:
          replacementDueAmount > 0 && payload.dueDate
            ? new Date(payload.dueDate)
            : null,
        paymentStatus:
          replacementDueAmount === 0
            ? $Enums.PaymentStatus.PAID
            : replacementPaidAmount > 0
              ? $Enums.PaymentStatus.PARTIAL
              : $Enums.PaymentStatus.UNPAID,
        notes: `Replacement sale for exchange ${exchange.id} on invoice ${sale.invoiceNo}`,
        items: { create: replacementSaleItems },
      },
    });
    if (replacementPayments.length > 0) {
      await tx.payment.createMany({
        data: replacementPayments.map((payment) => ({
          saleId: replacementSale.id,
          method: payment.method,
          amount: payment.amount,
          reference: payment.reference,
          receivedById: processedById,
          notes: `Replacement sale for exchange ${exchange.id}`,
        })),
      });
    }

    const returnRefund = await tx.refund.create({
      data: {
        saleId: sale.id,
        idempotencyKey: `exchange-${exchange.id}`,
        amount: returnAmountCents / 100,
        method: refundMethod,
        reason: payload.reason ?? `Exchange for Sale ${sale.invoiceNo}`,
        processedById,
        items: {
          create: preparedItems.map((item) => ({
            saleItem: { connect: { id: item.soldItem.id } },
            variantId: item.soldItem.variantId,
            quantity: item.quantity,
            amount: item.returnedAmountCents / 100,
          })),
        },
        ...(returnPayments.length > 0 && {
          payments: { create: returnPayments },
        }),
      },
      select: { id: true },
    });

    await tx.exchange.update({
      where: { id: exchange.id },
      data: {
        returnRefundId: returnRefund.id,
        replacementSaleId: replacementSale.id,
      },
    });

    const processedQuantities = new Map<string, number>();
    for (const [saleItemId, quantity] of refundedQtyMap) {
      processedQuantities.set(saleItemId, quantity);
    }
    for (const [saleItemId, quantity] of exchangedQtyMap) {
      processedQuantities.set(
        saleItemId,
        (processedQuantities.get(saleItemId) ?? 0) + quantity,
      );
    }
    for (const item of preparedItems) {
      processedQuantities.set(
        item.soldItem.id,
        (processedQuantities.get(item.soldItem.id) ?? 0) + item.quantity,
      );
    }
    const fullyDisposed = sale.items.every(
      (item) => (processedQuantities.get(item.id) ?? 0) >= item.quantity,
    );
    const remainingOriginalDueCents =
      Math.max(0, Math.round(Number(sale.dueAmount) * 100) - dueOffsetCents);
    const updatedSale = await tx.sale.update({
      where: { id: sale.id },
      data: {
        refundedAmount:
          (Math.round(Number(sale.refundedAmount) * 100) + returnAmountCents) /
          100,
        dueAmount: remainingOriginalDueCents / 100,
        ...(remainingOriginalDueCents === 0 && { dueDate: null }),
        status: fullyDisposed
          ? $Enums.SaleStatus.RETURNED
          : $Enums.SaleStatus.PARTIALLY_RETURNED,
        paymentStatus: fullyDisposed
          ? $Enums.PaymentStatus.REFUNDED
          : $Enums.PaymentStatus.PARTIALLY_REFUNDED,
      },
    });

    if (sale.customerId) {
      const customerDueDeltaCents =
        replacementDueCents - dueOffsetCents;
      const customerDueUpdateWhere = {
        id: sale.customerId,
        totalDue: { gte: dueOffsetCents / 100 },
      };
      if (customerDueDeltaCents < 0) {
        const dueUpdate = await tx.customer.updateMany({
          where: customerDueUpdateWhere,
          data: { totalDue: { decrement: Math.abs(customerDueDeltaCents) / 100 } },
        });
        if (dueUpdate.count === 0) {
          throw new AppError("Customer due balance is lower than the exchange credit.", 409);
        }
      } else if (customerDueDeltaCents > 0) {
        const dueUpdate = await tx.customer.updateMany({
          where: customerDueUpdateWhere,
          data: { totalDue: { increment: customerDueDeltaCents / 100 } },
        });
        if (dueUpdate.count === 0) {
          throw new AppError("Customer due balance is lower than the exchange credit.", 409);
        }
      } else if (dueOffsetCents > 0) {
        const dueUpdate = await tx.customer.updateMany({
          where: customerDueUpdateWhere,
          data: { totalDue: { increment: 0 } },
        });
        if (dueUpdate.count === 0) {
          throw new AppError("Customer due balance is lower than the exchange credit.", 409);
        }
      }
      await tx.customer.update({
        where: { id: sale.customerId },
        data: {
          totalOrders: { increment: 1 },
          totalSpent: { increment: replacementTotal },
          lastPurchaseAt: new Date(),
        },
      });
    }

    if (fullyDisposed) {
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
          data: {
            orderId: linkedOrder.id,
            status: "RETURNED",
            changedById: processedById,
          },
        });
      }
    }

    const completeExchange = await tx.exchange.findUniqueOrThrow({
      where: { id: exchange.id },
      include: {
        items: {
          include: {
            originalSaleItem: true,
            originalVariant: true,
            replacementVariant: true,
          },
        },
        processedBy: { select: { id: true, name: true } },
        replacementSale: { include: { items: true, payments: true } },
        returnRefund: { include: { items: true, payments: true } },
      },
    });
    return {
      exchange: completeExchange,
      sale: updatedSale,
      replacementSale,
      stockUpdates,
    };
  }, { timeout: 15000, maxWait: 8000 });
  result.stockUpdates.forEach(broadcastStockUpdate);
  const { stockUpdates: _stockUpdates, ...response } = result;
  return response;
};
