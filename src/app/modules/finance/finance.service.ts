import prisma from "../../lib/prisma";
import { $Enums, Prisma } from "../../generated/prisma/client";
import {
  financeDateRangeQuerySchema,
  financeExpenseMonitoringQuerySchema,
  financeInventoryHealthQuerySchema,
  financeRankingQuerySchema,
  financeReportQuerySchema,
} from "./finance.validation";
import type {
  FinanceChartPoint,
  FinanceCategoryRankingData,
  FinanceCollectionSummaryData,
  FinanceCustomerRankingData,
  FinanceExpenseMonitoringData,
  FinanceInventoryHealthData,
  FinanceOrderOperationsData,
  FinanceProfitabilityData,
  FinanceReportData,
  FinanceStaffRankingData,
  FinanceSalesByChannelData,
  FinanceSalesDispositionData,
  TopSellingProduct,
} from "./finance.types";

const toNumber = (value: unknown): number =>
  value instanceof Prisma.Decimal ? value.toNumber() : Number(value ?? 0);

const startOfUtcMonth = (date: Date): Date =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));

const endExclusive = (date: Date): Date => {
  const end = new Date(date);
  end.setUTCDate(end.getUTCDate() + 1);
  end.setUTCHours(0, 0, 0, 0);
  return end;
};

const startOfUtcDay = (date: Date): Date =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

const resolveDateRange = (filters: {
  dateFrom?: Date;
  dateTo?: Date;
}) => {
  const now = new Date();
  const dateFrom = filters.dateFrom ?? startOfUtcMonth(now);
  const dateTo = filters.dateTo ?? now;
  const rangeStart = startOfUtcDay(dateFrom);
  const rangeEnd = endExclusive(dateTo);
  const dayCount = Math.max(
    1,
    Math.ceil((rangeEnd.getTime() - rangeStart.getTime()) / 86400000),
  );

  return { dateFrom: rangeStart, dateTo, rangeStart, rangeEnd, dayCount };
};

const salesCreatedInRange = (
  rangeStart: Date,
  rangeEnd: Date,
): Prisma.SaleWhereInput => ({
  createdAt: { gte: rangeStart, lt: rangeEnd },
  status: { notIn: [$Enums.SaleStatus.DRAFT, $Enums.SaleStatus.CANCELLED] },
});

const bucketKey = (date: Date, granularity: "DAILY" | "MONTHLY"): string =>
  granularity === "MONTHLY"
    ? date.toISOString().slice(0, 7)
    : date.toISOString().slice(0, 10);

const buildChartPoints = (
  dateFrom: Date,
  dateTo: Date,
  granularity: "DAILY" | "MONTHLY",
  payments: Array<{ paidAt: Date; amount: Prisma.Decimal }>,
  expenses: Array<{ expenseDate: Date; amount: Prisma.Decimal }>,
  sales: Array<{ createdAt: Date }>,
  type: "INCOME" | "EXPENSE" | "BOTH",
): FinanceChartPoint[] => {
  const totals = new Map<
    string,
    { income: number; expense: number; salesCount: number }
  >();

  const add = (
    date: Date,
    field: "income" | "expense",
    amount: number,
  ) => {
    const key = bucketKey(date, granularity);
    const current = totals.get(key) ?? {
      income: 0,
      expense: 0,
      salesCount: 0,
    };
    current[field] += amount;
    totals.set(key, current);
  };

  payments.forEach((payment) =>
    add(payment.paidAt, "income", toNumber(payment.amount)),
  );
  expenses.forEach((expense) =>
    add(expense.expenseDate, "expense", toNumber(expense.amount)),
  );
  sales.forEach((sale) => {
    const key = bucketKey(sale.createdAt, granularity);
    const current = totals.get(key) ?? {
      income: 0,
      expense: 0,
      salesCount: 0,
    };
    current.salesCount += 1;
    totals.set(key, current);
  });

  const points: FinanceChartPoint[] = [];
  let cursor =
    granularity === "MONTHLY"
      ? startOfUtcMonth(dateFrom)
      : startOfUtcDay(dateFrom);
  const finalCursor =
    granularity === "MONTHLY"
      ? startOfUtcMonth(dateTo)
      : startOfUtcDay(dateTo);

  while (cursor <= finalCursor) {
    const key = bucketKey(cursor, granularity);
    const values = totals.get(key) ?? {
      income: 0,
      expense: 0,
      salesCount: 0,
    };
    const income = type === "EXPENSE" ? 0 : values.income;
    const expense = type === "INCOME" ? 0 : values.expense;
    points.push({
      date: key,
      income,
      expense,
      netFlow: income - expense,
      salesCount: values.salesCount,
    });

    if (granularity === "MONTHLY") {
      cursor = new Date(
        Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1),
      );
    } else {
      cursor = new Date(
        Date.UTC(
          cursor.getUTCFullYear(),
          cursor.getUTCMonth(),
          cursor.getUTCDate() + 1,
        ),
      );
    }
  }

  return points;
};

export const getFinanceReport = async (
  query: Record<string, unknown>,
): Promise<FinanceReportData> => {
  const filters = financeReportQuerySchema.parse(query);
  const now = new Date();
  const dateFrom =
    filters.dateFrom ?? startOfUtcMonth(now);
  const dateTo =
    filters.dateTo ?? now;
  const rangeStart = startOfUtcDay(dateFrom);
  const rangeEnd = endExclusive(dateTo);

  const saleWhere: Prisma.SaleWhereInput = {
    createdAt: { gte: rangeStart, lt: rangeEnd },
    status: { notIn: [$Enums.SaleStatus.DRAFT, $Enums.SaleStatus.CANCELLED] },
    ...(filters.channel && { channel: filters.channel }),
    ...(filters.soldById && { soldById: filters.soldById }),
  };

  const paymentWhere: Prisma.PaymentWhereInput = {
    paidAt: { gte: rangeStart, lt: rangeEnd },
    sale: saleWhere,
  };

  const refundWhere: Prisma.RefundWhereInput = {
    refundedAt: { gte: rangeStart, lt: rangeEnd },
    sale: saleWhere,
  };
  const refundPayoutWhere: Prisma.RefundPaymentWhereInput = {
    refund: refundWhere,
  };

  const [
    salesAggregate,
    salesCount,
    totalItemsInPeriod,
    incomeAggregate,
    expensesAggregate,
    refundsAggregate,
    refundPayoutAggregate,
    dueAggregate,
    dueCount,
    lowStockVariants,
    payments,
    expenses,
    chartSales,
    paymentMethodRows,
    expenseCategoryRows,
    topSaleItems,
  ] = await Promise.all([
    prisma.sale.aggregate({
      where: saleWhere,
      _sum: { subtotal: true, discount: true, shippingFee: true, total: true },
    }),
    prisma.sale.count({ where: saleWhere }),
    prisma.saleItem.aggregate({
      where: { sale: saleWhere },
      _sum: { quantity: true },
    }),
    prisma.payment.aggregate({
      where: paymentWhere,
      _sum: { amount: true },
    }),
    prisma.expense.aggregate({
      where: { expenseDate: { gte: rangeStart, lt: rangeEnd } },
      _sum: { amount: true },
    }),
    prisma.refund.aggregate({
      where: refundWhere,
      _sum: { amount: true },
    }),
    prisma.refundPayment.aggregate({
      where: refundPayoutWhere,
      _sum: { amount: true },
    }),
    prisma.sale.aggregate({
      where: {
        ...saleWhere,
        dueAmount: { gt: 0 },
      },
      _sum: { dueAmount: true },
    }),
    prisma.sale.count({
      where: {
        ...saleWhere,
        dueAmount: { gt: 0 },
      },
    }),
    prisma.productVariant.count({
      where: { stockQty: { lte: 10 } },
    }),
    prisma.payment.findMany({
      where: paymentWhere,
      select: { paidAt: true, amount: true },
    }),
    prisma.expense.findMany({
      where: { expenseDate: { gte: rangeStart, lt: rangeEnd } },
      select: { expenseDate: true, amount: true },
    }),
    prisma.sale.findMany({
      where: saleWhere,
      select: { createdAt: true },
    }),
    prisma.payment.groupBy({
      where: paymentWhere,
      by: ["method"],
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.expense.groupBy({
      where: { expenseDate: { gte: rangeStart, lt: rangeEnd } },
      by: ["categoryId"],
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.saleItem.findMany({
      where: {
        sale: saleWhere,
        ...(filters.categoryId && {
          variant: {
            productColor: {
              product: { categoryId: filters.categoryId },
            },
          },
        }),
      },
      select: {
        id: true,
        variantId: true,
        quantity: true,
        subtotal: true,
        variant: {
          select: {
            id: true,
            sku: true,
            stockQty: true,
            size: { select: { size: true } },
            productColor: {
              select: {
                colorName: true,
                product: {
                  select: {
                    id: true,
                    name: true,
                    category: { select: { name: true } },
                  },
                },
              },
            },
          },
        },
      },
    }),
  ]);

  const refundItemRows = await prisma.refundItem.findMany({
    where: {
      refund: refundWhere,
    },
    select: {
      saleItemId: true,
      quantity: true,
      amount: true,
    },
  });

  const grossSales = toNumber(salesAggregate._sum.total);
  const refundsTotal = toNumber(refundsAggregate._sum.amount);
  const cashRefundsTotal = toNumber(refundPayoutAggregate._sum.amount);
  const netSales = grossSales - refundsTotal;
  const income = toNumber(incomeAggregate._sum.amount);
  const expensesTotal = toNumber(expensesAggregate._sum.amount);

  const refundBySaleItem = new Map<
    string,
    { quantity: number; amount: number }
  >();
  refundItemRows.forEach((item) => {
    const current = refundBySaleItem.get(item.saleItemId) ?? {
      quantity: 0,
      amount: 0,
    };
    current.quantity += item.quantity;
    current.amount += toNumber(item.amount);
    refundBySaleItem.set(item.saleItemId, current);
  });

  const productMap = new Map<
    string,
    {
      variantId: string;
      productId: string;
      productName: string;
      sku: string;
      size: string;
      color: string;
      category: string | null;
      quantitySold: number;
      refundQuantity: number;
      grossSales: number;
      refundAmount: number;
      currentStock: number;
    }
  >();

  topSaleItems.forEach((item) => {
    const current = productMap.get(item.variantId) ?? {
      variantId: item.variant.id,
      productId: item.variant.productColor.product.id,
      productName: item.variant.productColor.product.name,
      sku: item.variant.sku,
      size: item.variant.size.size,
      color: item.variant.productColor.colorName,
      category: item.variant.productColor.product.category?.name ?? null,
      quantitySold: 0,
      refundQuantity: 0,
      grossSales: 0,
      refundAmount: 0,
      currentStock: item.variant.stockQty,
    };
    const refund = refundBySaleItem.get(item.id) ?? {
      quantity: 0,
      amount: 0,
    };
    current.quantitySold += item.quantity;
    current.refundQuantity += refund.quantity;
    current.grossSales += toNumber(item.subtotal);
    current.refundAmount += refund.amount;
    productMap.set(item.variantId, current);
  });

  const topSellingProducts: TopSellingProduct[] = Array.from(
    productMap.values(),
  )
    .map((product) => ({
      ...product,
      netSales: product.grossSales - product.refundAmount,
    }))
    .sort(
      (a, b) =>
        b.quantitySold - a.quantitySold ||
        b.netSales - a.netSales,
    )
    .slice(0, filters.limit)
    .map((product, index) => ({
      rank: index + 1,
      ...product,
    }));

  const paymentTotal = paymentMethodRows.reduce(
    (total, row) => total + toNumber(row._sum.amount),
    0,
  );
  const salesByPaymentMethod = paymentMethodRows
    .map((row) => {
      const amount = toNumber(row._sum.amount);
      return {
        method: row.method,
        transactionCount: row._count._all,
        amount,
        percentage: paymentTotal > 0 ? (amount / paymentTotal) * 100 : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  const categoryIds = expenseCategoryRows.map((row) => row.categoryId);
  const categories = await prisma.expenseCategory.findMany({
    where: { id: { in: categoryIds } },
    select: { id: true, name: true },
  });
  const categoryNames = new Map(
    categories.map((category) => [category.id, category.name]),
  );
  const expenseCategoryTotal = expenseCategoryRows.reduce(
    (total, row) => total + toNumber(row._sum.amount),
    0,
  );
  const expensesByCategory = expenseCategoryRows
    .map((row) => {
      const amount = toNumber(row._sum.amount);
      return {
        categoryId: row.categoryId,
        categoryName: categoryNames.get(row.categoryId) ?? "Uncategorized",
        expenseCount: row._count._all,
        amount,
        percentage:
          expenseCategoryTotal > 0 ? (amount / expenseCategoryTotal) * 100 : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  const chart = buildChartPoints(
    rangeStart,
    dateTo,
    filters.granularity,
    payments,
    expenses,
    chartSales,
    filters.type,
  );

  return {
    filters: {
      dateFrom: rangeStart.toISOString(),
      dateTo: dateTo.toISOString(),
      type: filters.type,
      granularity: filters.granularity,
      limit: filters.limit,
      ...(filters.channel && { channel: filters.channel }),
      ...(filters.soldById && { soldById: filters.soldById }),
      ...(filters.categoryId && { categoryId: filters.categoryId }),
    },
    summary: {
      grossSales,
      netSales,
      income,
      expenses: expensesTotal,
      netCashFlow: income - expensesTotal - cashRefundsTotal,
      refunds: refundsTotal,
      outstandingDues: toNumber(dueAggregate._sum.dueAmount),
      totalSalesCount: salesCount,
      totalItemsSold: toNumber(totalItemsInPeriod._sum.quantity),
      averageOrderValue: salesCount > 0 ? netSales / salesCount : 0,
      lowStockVariants,
    },
    chart,
    topSellingProducts,
    salesByPaymentMethod,
    expensesByCategory,
    dueSummary: {
      saleCount: dueCount,
      outstandingAmount: toNumber(dueAggregate._sum.dueAmount),
    },
  };
};

export const getFinanceSalesByChannel = async (
  query: Record<string, unknown>,
): Promise<FinanceSalesByChannelData> => {
  const filters = financeDateRangeQuerySchema.parse(query);
  const now = new Date();
  const dateFrom = filters.dateFrom ?? startOfUtcMonth(now);
  const dateTo = filters.dateTo ?? now;
  const rangeStart = startOfUtcDay(dateFrom);
  const rangeEnd = endExclusive(dateTo);

  const channelRows = await prisma.sale.groupBy({
    where: {
      createdAt: { gte: rangeStart, lt: rangeEnd },
      status: {
        notIn: [$Enums.SaleStatus.DRAFT, $Enums.SaleStatus.CANCELLED],
      },
    },
    by: ["channel"],
    _count: { _all: true },
    _sum: { total: true },
  });

  const totalSalesAmount = channelRows.reduce(
    (total, row) => total + toNumber(row._sum.total),
    0,
  );
  const totalSalesCount = channelRows.reduce(
    (total, row) => total + row._count._all,
    0,
  );
  const channels = channelRows
    .map((row) => {
      const amount = toNumber(row._sum.total);
      return {
        channel: row.channel,
        salesCount: row._count._all,
        amount,
        percentage:
          totalSalesAmount > 0 ? (amount / totalSalesAmount) * 100 : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  return {
    filters: {
      dateFrom: rangeStart.toISOString(),
      dateTo: dateTo.toISOString(),
    },
    totalSalesAmount,
    totalSalesCount,
    channels,
  };
};

export const getFinanceSalesDisposition = async (
  query: Record<string, unknown>,
): Promise<FinanceSalesDispositionData> => {
  const filters = financeDateRangeQuerySchema.parse(query);
  const now = new Date();
  const dateFrom = filters.dateFrom ?? startOfUtcMonth(now);
  const dateTo = filters.dateTo ?? now;
  const rangeStart = startOfUtcDay(dateFrom);
  const rangeEnd = endExclusive(dateTo);

  const saleWhere: Prisma.SaleWhereInput = {
    createdAt: { gte: rangeStart, lt: rangeEnd },
    status: { notIn: [$Enums.SaleStatus.DRAFT, $Enums.SaleStatus.CANCELLED] },
  };

  const [
    salesAggregate,
    salesCount,
    soldItemsAggregate,
    refundedItemsAggregate,
    refundsAggregate,
    exchangedItemsAggregate,
    exchangesAggregate,
  ] = await Promise.all([
    prisma.sale.aggregate({
      where: saleWhere,
      _sum: { total: true },
    }),
    prisma.sale.count({ where: saleWhere }),
    prisma.saleItem.aggregate({
      where: { sale: saleWhere },
      _sum: { quantity: true },
    }),
    prisma.refundItem.aggregate({
      where: {
        refund: {
          sale: saleWhere,
          exchangeReturn: { is: null },
        },
      },
      _sum: { quantity: true },
    }),
    prisma.refund.aggregate({
      where: { sale: saleWhere },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.exchangeItem.aggregate({
      where: {
        exchange: {
          sale: saleWhere,
          status: $Enums.ExchangeStatus.COMPLETED,
        },
      },
      _sum: { quantity: true },
    }),
    prisma.exchange.aggregate({
      where: {
        sale: saleWhere,
        status: $Enums.ExchangeStatus.COMPLETED,
      },
      _count: { _all: true },
    }),
  ]);

  const soldUnits = soldItemsAggregate._sum.quantity ?? 0;
  const returnedUnits = refundedItemsAggregate._sum.quantity ?? 0;
  const exchangedUnits = exchangedItemsAggregate._sum.quantity ?? 0;
  const retainedUnits = soldUnits - returnedUnits - exchangedUnits;
  const totalPercentage = (units: number): number =>
    soldUnits > 0 ? (units / soldUnits) * 100 : 0;
  const grossSalesAmount = toNumber(salesAggregate._sum.total);
  const refundAmount = toNumber(refundsAggregate._sum.amount);

  return {
    filters: {
      dateFrom: rangeStart.toISOString(),
      dateTo: dateTo.toISOString(),
      basis: "SALE_DATE",
    },
    summary: {
      salesCount,
      soldUnits,
      retainedUnits,
      returnedUnits,
      exchangedUnits,
      retainedUnitRate: totalPercentage(retainedUnits),
      returnedUnitRate: totalPercentage(returnedUnits),
      exchangedUnitRate: totalPercentage(exchangedUnits),
      grossSalesAmount,
      refundAmount,
      netSalesAfterRefunds: grossSalesAmount - refundAmount,
      refundCount: refundsAggregate._count._all,
      exchangeCount: exchangesAggregate._count._all,
    },
    disposition: [
      {
        type: "RETAINED",
        units: retainedUnits,
        percentage: totalPercentage(retainedUnits),
      },
      {
        type: "RETURNED",
        units: returnedUnits,
        percentage: totalPercentage(returnedUnits),
      },
      {
        type: "EXCHANGED",
        units: exchangedUnits,
        percentage: totalPercentage(exchangedUnits),
      },
    ],
  };
};

export const getFinanceCollectionSummary = async (
  query: Record<string, unknown>,
): Promise<FinanceCollectionSummaryData> => {
  const filters = financeDateRangeQuerySchema.parse(query);
  const { dateFrom, dateTo, rangeStart, rangeEnd } = resolveDateRange(filters);
  const rows = await prisma.payment.groupBy({
    where: { paidAt: { gte: rangeStart, lt: rangeEnd } },
    by: ["method"],
    _count: { _all: true },
    _sum: { amount: true },
  });

  const totals = {
    CASH: { amount: 0, transactionCount: 0 },
    ONLINE: { amount: 0, transactionCount: 0 },
    MIXED: { amount: 0, transactionCount: 0 },
  };
  rows.forEach((row) => {
    const type =
      row.method === $Enums.PaymentMethod.CASH
        ? "CASH"
        : row.method === $Enums.PaymentMethod.MIX
          ? "MIXED"
          : "ONLINE";
    totals[type].amount += toNumber(row._sum.amount);
    totals[type].transactionCount += row._count._all;
  });

  const totalCollected = Object.values(totals).reduce(
    (total, collection) => total + collection.amount,
    0,
  );
  const percentage = (amount: number): number =>
    totalCollected > 0 ? (amount / totalCollected) * 100 : 0;

  return {
    filters: {
      dateFrom: dateFrom.toISOString(),
      dateTo: dateTo.toISOString(),
      basis: "PAYMENT_DATE",
    },
    totalCollected,
    cashCollected: totals.CASH.amount,
    onlineCollected: totals.ONLINE.amount,
    mixedCollected: totals.MIXED.amount,
    collectionTypes: (["CASH", "ONLINE", "MIXED"] as const).map((type) => ({
      type,
      ...totals[type],
      percentage: percentage(totals[type].amount),
    })),
  };
};

export const getFinanceProfitability = async (
  query: Record<string, unknown>,
): Promise<FinanceProfitabilityData> => {
  const filters = financeDateRangeQuerySchema.parse(query);
  const { dateFrom, dateTo, rangeStart, rangeEnd } = resolveDateRange(filters);
  const saleWhere = salesCreatedInRange(rangeStart, rangeEnd);
  const [
    salesAggregate,
    salesCount,
    saleItems,
    refundsAggregate,
    refundItems,
    exchangesAggregate,
    exchangeItems,
    expensesAggregate,
  ] = await Promise.all([
    prisma.sale.aggregate({
      where: saleWhere,
      _sum: { subtotal: true, discount: true },
    }),
    prisma.sale.count({ where: saleWhere }),
    prisma.saleItem.findMany({
      where: { sale: saleWhere },
      select: { quantity: true, unitCostSnapshot: true },
    }),
    prisma.refund.aggregate({
      where: { sale: saleWhere },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.refundItem.findMany({
      where: { refund: { sale: saleWhere } },
      select: {
        quantity: true,
        saleItem: { select: { unitCostSnapshot: true } },
      },
    }),
    prisma.exchange.aggregate({
      where: {
        sale: saleWhere,
        status: $Enums.ExchangeStatus.COMPLETED,
      },
      _count: { _all: true },
    }),
    prisma.exchangeItem.findMany({
      where: {
        exchange: {
          sale: saleWhere,
          status: $Enums.ExchangeStatus.COMPLETED,
          replacementSaleId: null,
        },
      },
      select: {
        quantity: true,
        replacementUnitCostSnapshot: true,
        originalSaleItem: { select: { unitCostSnapshot: true } },
      },
    }),
    prisma.expense.aggregate({
      where: { expenseDate: { gte: rangeStart, lt: rangeEnd } },
      _sum: { amount: true },
    }),
  ]);

  const soldUnits = saleItems.reduce((total, item) => total + item.quantity, 0);
  const unitsWithCost = saleItems.reduce(
    (total, item) =>
      total + (item.unitCostSnapshot === null ? 0 : item.quantity),
    0,
  );
  const unitsMissingCost = soldUnits - unitsWithCost;
  const soldCost = saleItems.reduce(
    (total, item) =>
      total +
      (item.unitCostSnapshot === null
        ? 0
        : toNumber(item.unitCostSnapshot) * item.quantity),
    0,
  );
  const refundedCost = refundItems.reduce(
    (total, item) =>
      total +
      (item.saleItem.unitCostSnapshot === null
        ? 0
        : toNumber(item.saleItem.unitCostSnapshot) * item.quantity),
    0,
  );
  let exchangeCostAdjustment = 0;
  let exchangeUnitsMissingCost = 0;
  exchangeItems.forEach((item) => {
    const originalCost = item.originalSaleItem.unitCostSnapshot;
    const replacementCost = item.replacementUnitCostSnapshot;
    if (originalCost === null || replacementCost === null) {
      exchangeUnitsMissingCost += item.quantity;
      return;
    }
    exchangeCostAdjustment +=
      (toNumber(replacementCost) - toNumber(originalCost)) * item.quantity;
  });

  const costIsComplete =
    unitsMissingCost === 0 && exchangeUnitsMissingCost === 0;
  const costOfGoodsSold = costIsComplete
    ? soldCost - refundedCost + exchangeCostAdjustment
    : null;
  const grossMerchandiseSales =
    toNumber(salesAggregate._sum.subtotal) -
    toNumber(salesAggregate._sum.discount);
  const refunds = toNumber(refundsAggregate._sum.amount);
  const netMerchandiseSales = grossMerchandiseSales - refunds;
  const grossProfit =
    costOfGoodsSold === null ? null : netMerchandiseSales - costOfGoodsSold;
  const expenses = toNumber(expensesAggregate._sum.amount);

  return {
    filters: {
      dateFrom: dateFrom.toISOString(),
      dateTo: dateTo.toISOString(),
      basis: "SALE_DATE",
    },
    summary: {
      salesCount,
      grossMerchandiseSales,
      refunds,
      netMerchandiseSales,
      costOfGoodsSold,
      grossProfit,
      expenses,
      operatingProfit: grossProfit === null ? null : grossProfit - expenses,
      refundCount: refundsAggregate._count._all,
      exchangeCount: exchangesAggregate._count._all,
      costCoverage: {
        soldUnits,
        unitsWithCost,
        unitsMissingCost,
        exchangeUnitsMissingCost,
        percentage: soldUnits > 0 ? (unitsWithCost / soldUnits) * 100 : 100,
      },
    },
  };
};

export const getFinanceCategoryRanking = async (
  query: Record<string, unknown>,
): Promise<FinanceCategoryRankingData> => {
  const filters = financeRankingQuerySchema.parse(query);
  const { dateFrom, dateTo, rangeStart, rangeEnd } = resolveDateRange(filters);
  const saleWhere = salesCreatedInRange(rangeStart, rangeEnd);
  const items = await prisma.saleItem.findMany({
    where: { sale: saleWhere },
    select: {
      saleId: true,
      quantity: true,
      subtotal: true,
      variant: {
        select: {
          productColor: {
            select: {
              product: {
                select: {
                  category: { select: { id: true, name: true } },
                },
              },
            },
          },
        },
      },
    },
  });

  const categories = new Map<
    string,
    {
      categoryId: string | null;
      categoryName: string;
      orderIds: Set<string>;
      unitsSold: number;
      grossItemSales: number;
    }
  >();
  items.forEach((item) => {
    const category = item.variant.productColor.product.category;
    const key = category?.id ?? "__uncategorized__";
    const current = categories.get(key) ?? {
      categoryId: category?.id ?? null,
      categoryName: category?.name ?? "Uncategorized",
      orderIds: new Set<string>(),
      unitsSold: 0,
      grossItemSales: 0,
    };
    current.orderIds.add(item.saleId);
    current.unitsSold += item.quantity;
    current.grossItemSales += toNumber(item.subtotal);
    categories.set(key, current);
  });

  const rankedCategories = Array.from(categories.values())
    .sort(
      (a, b) =>
        b.grossItemSales - a.grossItemSales ||
        b.unitsSold - a.unitsSold,
    )
    .slice(0, filters.limit)
    .map((category, index) => ({
      rank: index + 1,
      categoryId: category.categoryId,
      categoryName: category.categoryName,
      orderCount: category.orderIds.size,
      unitsSold: category.unitsSold,
      grossItemSales: category.grossItemSales,
    }));

  return {
    filters: {
      dateFrom: dateFrom.toISOString(),
      dateTo: dateTo.toISOString(),
    },
    categories: rankedCategories,
  };
};

export const getFinanceStaffRanking = async (
  query: Record<string, unknown>,
): Promise<FinanceStaffRankingData> => {
  const filters = financeRankingQuerySchema.parse(query);
  const { dateFrom, dateTo, rangeStart, rangeEnd } = resolveDateRange(filters);
  const rows = await prisma.sale.groupBy({
    where: salesCreatedInRange(rangeStart, rangeEnd),
    by: ["soldById"],
    _count: { _all: true },
    _sum: { total: true },
  });
  const staffIds = rows.flatMap((row) => (row.soldById ? [row.soldById] : []));
  const staff = await prisma.user.findMany({
    where: { id: { in: staffIds } },
    select: { id: true, name: true },
  });
  const staffById = new Map(staff.map((member) => [member.id, member.name]));

  const rankedStaff = rows
    .map((row) => {
      const salesAmount = toNumber(row._sum.total);
      return {
        staffId: row.soldById,
        staffName: row.soldById
          ? staffById.get(row.soldById) ?? "Unknown staff"
          : "Unassigned",
        salesCount: row._count._all,
        salesAmount,
        averageOrderValue:
          row._count._all > 0 ? salesAmount / row._count._all : 0,
      };
    })
    .sort((a, b) => b.salesAmount - a.salesAmount)
    .slice(0, filters.limit)
    .map((member, index) => ({ rank: index + 1, ...member }));

  return {
    filters: {
      dateFrom: dateFrom.toISOString(),
      dateTo: dateTo.toISOString(),
    },
    staff: rankedStaff,
  };
};

export const getFinanceCustomerRanking = async (
  query: Record<string, unknown>,
): Promise<FinanceCustomerRankingData> => {
  const filters = financeRankingQuerySchema.parse(query);
  const { dateFrom, dateTo, rangeStart, rangeEnd } = resolveDateRange(filters);
  const rows = await prisma.sale.groupBy({
    where: salesCreatedInRange(rangeStart, rangeEnd),
    by: ["customerId"],
    _count: { _all: true },
    _sum: { total: true },
    _max: { createdAt: true },
  });
  const customerIds = rows.flatMap((row) =>
    row.customerId ? [row.customerId] : [],
  );
  const customers = await prisma.customer.findMany({
    where: { id: { in: customerIds } },
    select: { id: true, name: true, phone: true },
  });
  const customerById = new Map(
    customers.map((customer) => [customer.id, customer]),
  );

  const rankedCustomers = rows
    .map((row) => {
      const salesAmount = toNumber(row._sum.total);
      const customer = row.customerId
        ? customerById.get(row.customerId)
        : undefined;
      return {
        customerId: row.customerId,
        customerName: customer?.name ?? "Guest / walk-in",
        phone: customer?.phone ?? null,
        salesCount: row._count._all,
        salesAmount,
        averageOrderValue:
          row._count._all > 0 ? salesAmount / row._count._all : 0,
        lastPurchaseAt: row._max.createdAt?.toISOString() ?? null,
      };
    })
    .sort((a, b) => b.salesAmount - a.salesAmount)
    .slice(0, filters.limit)
    .map((customer, index) => ({ rank: index + 1, ...customer }));

  return {
    filters: {
      dateFrom: dateFrom.toISOString(),
      dateTo: dateTo.toISOString(),
    },
    customers: rankedCustomers,
  };
};

export const getFinanceInventoryHealth = async (
  query: Record<string, unknown>,
): Promise<FinanceInventoryHealthData> => {
  const filters = financeInventoryHealthQuerySchema.parse(query);
  const { dateFrom, dateTo, rangeStart, rangeEnd, dayCount } =
    resolveDateRange(filters);
  const [
    variants,
    salesRows,
    totalVariants,
    outOfStockVariants,
    lowStockVariants,
    inventoryValueRows,
  ] = await Promise.all([
    prisma.productVariant.findMany({
      where: { stockQty: { lte: filters.lowStockThreshold } },
      orderBy: { stockQty: "asc" },
      take: filters.limit,
      select: {
        id: true,
        sku: true,
        stockQty: true,
        costPriceOverride: true,
        productColor: {
          select: {
            colorName: true,
            product: {
              select: {
                name: true,
                costPrice: true,
              },
            },
          },
        },
        size: { select: { size: true } },
      },
    }),
    prisma.saleItem.groupBy({
      where: {
        sale: salesCreatedInRange(rangeStart, rangeEnd),
      },
      by: ["variantId"],
      _sum: { quantity: true },
    }),
    prisma.productVariant.count(),
    prisma.productVariant.count({ where: { stockQty: 0 } }),
    prisma.productVariant.count({
      where: {
        stockQty: { gt: 0, lte: filters.lowStockThreshold },
      },
    }),
    prisma.$queryRaw<Array<{ inventoryValue: Prisma.Decimal }>>(Prisma.sql`
      SELECT COALESCE(
        SUM(pv."stockQty" * COALESCE(pv."costPriceOverride", p."costPrice")),
        0
      ) AS "inventoryValue"
      FROM "ProductVariant" pv
      JOIN "ProductColor" pc ON pc."id" = pv."productColorId"
      JOIN "Product" p ON p."id" = pc."productId"
    `),
  ]);
  const unitsSoldByVariant = new Map(
    salesRows.map((row) => [row.variantId, row._sum.quantity ?? 0]),
  );
  const items = variants.map((variant) => {
    const unitCost = toNumber(
      variant.costPriceOverride ?? variant.productColor.product.costPrice,
    );
    const unitsSold = unitsSoldByVariant.get(variant.id) ?? 0;
    const averageDailySales = unitsSold / dayCount;
    return {
      variantId: variant.id,
      productName: variant.productColor.product.name,
      sku: variant.sku,
      color: variant.productColor.colorName,
      size: variant.size.size,
      stockQty: variant.stockQty,
      unitsSold,
      averageDailySales,
      daysOfStockRemaining:
        averageDailySales > 0 ? variant.stockQty / averageDailySales : null,
      unitCost,
      stockValue: unitCost * variant.stockQty,
      status:
        variant.stockQty === 0
          ? ("OUT_OF_STOCK" as const)
          : ("LOW_STOCK" as const),
    };
  });

  return {
    filters: {
      dateFrom: dateFrom.toISOString(),
      dateTo: dateTo.toISOString(),
      lowStockThreshold: filters.lowStockThreshold,
    },
    summary: {
      totalVariants,
      outOfStockVariants,
      lowStockVariants,
      inventoryValueAtCurrentCost: toNumber(
        inventoryValueRows[0]?.inventoryValue,
      ),
    },
    items,
  };
};

export const getFinanceOrderOperations = async (
  query: Record<string, unknown>,
): Promise<FinanceOrderOperationsData> => {
  const filters = financeDateRangeQuerySchema.parse(query);
  const { dateFrom, dateTo, rangeStart, rangeEnd } = resolveDateRange(filters);
  const [orderRows, shipmentRows] = await Promise.all([
    prisma.order.groupBy({
      where: { createdAt: { gte: rangeStart, lt: rangeEnd } },
      by: ["status"],
      _count: { _all: true },
    }),
    prisma.shipment.groupBy({
      where: { order: { createdAt: { gte: rangeStart, lt: rangeEnd } } },
      by: ["status"],
      _count: { _all: true },
    }),
  ]);
  const totalOrders = orderRows.reduce((total, row) => total + row._count._all, 0);
  const cancelledOrders = orderRows.find(
    (row) => row.status === $Enums.OrderStatus.CANCELLED,
  )?._count._all ?? 0;

  return {
    filters: {
      dateFrom: dateFrom.toISOString(),
      dateTo: dateTo.toISOString(),
    },
    summary: {
      totalOrders,
      cancelledOrders,
      cancellationRate:
        totalOrders > 0 ? (cancelledOrders / totalOrders) * 100 : 0,
    },
    ordersByStatus: orderRows
      .map((row) => ({
        status: row.status,
        count: row._count._all,
        percentage:
          totalOrders > 0 ? (row._count._all / totalOrders) * 100 : 0,
      }))
      .sort((a, b) => b.count - a.count),
    shipmentsByStatus: shipmentRows
      .map((row) => ({ status: row.status, count: row._count._all }))
      .sort((a, b) => b.count - a.count),
  };
};

export const getFinanceExpenseMonitoring = async (
  query: Record<string, unknown>,
): Promise<FinanceExpenseMonitoringData> => {
  const filters = financeExpenseMonitoringQuerySchema.parse(query);
  const { dateFrom, dateTo, rangeStart, rangeEnd } = resolveDateRange(filters);
  const expenseWhere: Prisma.ExpenseWhereInput = {
    expenseDate: { gte: rangeStart, lt: rangeEnd },
  };
  const [
    expenseAggregate,
    expenseRows,
    categoryRows,
    highestExpenses,
    recurringSchedules,
  ] = await Promise.all([
    prisma.expense.aggregate({
      where: expenseWhere,
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.expense.groupBy({
      where: expenseWhere,
      by: ["categoryId"],
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.expenseCategory.findMany({
      select: { id: true, name: true },
    }),
    prisma.expense.findMany({
      where: expenseWhere,
      orderBy: { amount: "desc" },
      take: filters.limit,
      select: {
        id: true,
        amount: true,
        expenseDate: true,
        description: true,
        category: { select: { name: true } },
      },
    }),
    prisma.expenseSchedule.findMany({
      where: {
        isActive: true,
        startDate: { lt: rangeEnd },
        OR: [{ endDate: null }, { endDate: { gte: rangeStart } }],
      },
      orderBy: { startDate: "asc" },
      select: {
        categoryId: true,
        frequency: true,
        interval: true,
        expectedAmount: true,
        startDate: true,
        endDate: true,
        category: { select: { name: true } },
      },
    }),
  ]);
  const categoryNames = new Map(
    categoryRows.map((category) => [category.id, category.name]),
  );

  return {
    filters: {
      dateFrom: dateFrom.toISOString(),
      dateTo: dateTo.toISOString(),
    },
    summary: {
      expenseCount: expenseAggregate._count._all,
      totalExpenses: toNumber(expenseAggregate._sum.amount),
    },
    expensesByCategory: expenseRows
      .map((row) => ({
        categoryId: row.categoryId,
        categoryName: categoryNames.get(row.categoryId) ?? "Uncategorized",
        expenseCount: row._count._all,
        amount: toNumber(row._sum.amount),
      }))
      .sort((a, b) => b.amount - a.amount),
    highestExpenses: highestExpenses.map((expense) => ({
      id: expense.id,
      categoryName: expense.category.name,
      amount: toNumber(expense.amount),
      expenseDate: expense.expenseDate.toISOString(),
      description: expense.description,
    })),
    recurringSchedules: recurringSchedules.map((schedule) => ({
      categoryId: schedule.categoryId,
      categoryName: schedule.category.name,
      frequency: schedule.frequency,
      interval: schedule.interval,
      expectedAmountPerOccurrence:
        schedule.expectedAmount === null
          ? null
          : toNumber(schedule.expectedAmount),
      startDate: schedule.startDate.toISOString(),
      endDate: schedule.endDate?.toISOString() ?? null,
    })),
  };
};
