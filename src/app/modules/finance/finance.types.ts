import { $Enums } from "../../generated/prisma/client";

export interface FinanceChartPoint {
  date: string;
  income: number;
  expense: number;
  netFlow: number;
  salesCount: number;
}

export interface TopSellingProduct {
  rank: number;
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
  netSales: number;
  currentStock: number;
}

export interface FinanceReportData {
  filters: {
    dateFrom: string;
    dateTo: string;
    type: "INCOME" | "EXPENSE" | "BOTH";
    granularity: "DAILY" | "MONTHLY";
    limit: number;
    channel?: $Enums.SaleChannel;
    soldById?: string;
    categoryId?: string;
  };
  summary: {
    grossSales: number;
    netSales: number;
    income: number;
    expenses: number;
    netCashFlow: number;
    refunds: number;
    outstandingDues: number;
    totalSalesCount: number;
    totalItemsSold: number;
    averageOrderValue: number;
    lowStockVariants: number;
  };
  chart: FinanceChartPoint[];
  topSellingProducts: TopSellingProduct[];
  salesByPaymentMethod: Array<{
    method: $Enums.PaymentMethod;
    transactionCount: number;
    amount: number;
    percentage: number;
  }>;
  expensesByCategory: Array<{
    categoryId: string;
    categoryName: string;
    expenseCount: number;
    amount: number;
    percentage: number;
  }>;
  dueSummary: {
    saleCount: number;
    outstandingAmount: number;
  };
}

export interface FinanceSalesByChannelData {
  filters: {
    dateFrom: string;
    dateTo: string;
  };
  totalSalesAmount: number;
  totalSalesCount: number;
  channels: Array<{
    channel: $Enums.SaleChannel;
    salesCount: number;
    amount: number;
    percentage: number;
  }>;
}

export interface FinanceSalesDispositionData {
  filters: {
    dateFrom: string;
    dateTo: string;
    basis: "SALE_DATE";
  };
  summary: {
    salesCount: number;
    soldUnits: number;
    retainedUnits: number;
    returnedUnits: number;
    exchangedUnits: number;
    retainedUnitRate: number;
    returnedUnitRate: number;
    exchangedUnitRate: number;
    grossSalesAmount: number;
    refundAmount: number;
    netSalesAfterRefunds: number;
    refundCount: number;
    exchangeCount: number;
  };
  disposition: Array<{
    type: "RETAINED" | "RETURNED" | "EXCHANGED";
    units: number;
    percentage: number;
  }>;
}

export interface FinanceCollectionSummaryData {
  filters: {
    dateFrom: string;
    dateTo: string;
    basis: "PAYMENT_DATE";
  };
  totalCollected: number;
  cashCollected: number;
  onlineCollected: number;
  mixedCollected: number;
  collectionTypes: Array<{
    type: "CASH" | "ONLINE" | "MIXED";
    amount: number;
    transactionCount: number;
    percentage: number;
  }>;
}

export interface FinanceProfitabilityData {
  filters: {
    dateFrom: string;
    dateTo: string;
    basis: "SALE_DATE";
  };
  summary: {
    salesCount: number;
    grossMerchandiseSales: number;
    refunds: number;
    netMerchandiseSales: number;
    costOfGoodsSold: number | null;
    grossProfit: number | null;
    expenses: number;
    operatingProfit: number | null;
    refundCount: number;
    exchangeCount: number;
    costCoverage: {
      soldUnits: number;
      unitsWithCost: number;
      unitsMissingCost: number;
      exchangeUnitsMissingCost: number;
      percentage: number;
    };
  };
}

export interface FinanceCategoryRankingData {
  filters: {
    dateFrom: string;
    dateTo: string;
  };
  categories: Array<{
    rank: number;
    categoryId: string | null;
    categoryName: string;
    orderCount: number;
    unitsSold: number;
    grossItemSales: number;
  }>;
}

export interface FinanceStaffRankingData {
  filters: {
    dateFrom: string;
    dateTo: string;
  };
  staff: Array<{
    rank: number;
    staffId: string | null;
    staffName: string;
    salesCount: number;
    salesAmount: number;
    averageOrderValue: number;
  }>;
}

export interface FinanceCustomerRankingData {
  filters: {
    dateFrom: string;
    dateTo: string;
  };
  customers: Array<{
    rank: number;
    customerId: string | null;
    customerName: string;
    phone: string | null;
    salesCount: number;
    salesAmount: number;
    averageOrderValue: number;
    lastPurchaseAt: string | null;
  }>;
}

export interface FinanceInventoryHealthData {
  filters: {
    dateFrom: string;
    dateTo: string;
    lowStockThreshold: number;
  };
  summary: {
    totalVariants: number;
    outOfStockVariants: number;
    lowStockVariants: number;
    inventoryValueAtCurrentCost: number;
  };
  items: Array<{
    variantId: string;
    productName: string;
    sku: string;
    color: string;
    size: string;
    stockQty: number;
    unitsSold: number;
    averageDailySales: number;
    daysOfStockRemaining: number | null;
    unitCost: number;
    stockValue: number;
    status: "OUT_OF_STOCK" | "LOW_STOCK";
  }>;
}

export interface FinanceOrderOperationsData {
  filters: {
    dateFrom: string;
    dateTo: string;
  };
  summary: {
    totalOrders: number;
    cancelledOrders: number;
    cancellationRate: number;
  };
  ordersByStatus: Array<{
    status: $Enums.OrderStatus;
    count: number;
    percentage: number;
  }>;
  shipmentsByStatus: Array<{
    status: $Enums.ShipmentStatus;
    count: number;
  }>;
}

export interface FinanceExpenseMonitoringData {
  filters: {
    dateFrom: string;
    dateTo: string;
  };
  summary: {
    expenseCount: number;
    totalExpenses: number;
  };
  expensesByCategory: Array<{
    categoryId: string;
    categoryName: string;
    expenseCount: number;
    amount: number;
  }>;
  highestExpenses: Array<{
    id: string;
    categoryName: string;
    amount: number;
    expenseDate: string;
    description: string | null;
  }>;
  recurringSchedules: Array<{
    categoryId: string;
    categoryName: string;
    frequency: $Enums.ExpenseFrequency;
    interval: number;
    expectedAmountPerOccurrence: number | null;
    startDate: string;
    endDate: string | null;
  }>;
}
