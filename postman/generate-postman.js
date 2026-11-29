const fs = require("fs");
const path = require("path");

const baseUrl = "{{baseUrl}}";
const json = (value) => ({
  mode: "raw",
  raw: JSON.stringify(value, null, 2),
  options: { raw: { language: "json" } },
});

const req = (name, method, url, body, params) => {
  const request = {
    name,
    request: {
      method,
      header: body ? [{ key: "Content-Type", value: "application/json" }] : [],
      url: {
        raw: url,
        host: ["{{baseUrl}}"],
        path: url.replace("{{baseUrl}}", "").replace(/^\//, "").split("/").filter(Boolean),
      },
    },
  };
  if (body) request.request.body = json(body);
  if (params) {
    request.request.url.query = params.map((item) => ({
      key: item.key,
      value: item.value,
      description: item.description || "",
    }));
  }
  return request;
};

const folders = [
  {
    name: "Server",
    items: [req("Server Status", "GET", "{{baseUrl}}/")],
  },
  {
    name: "Auth",
    items: [
      req("Register Staff", "POST", "{{baseUrl}}/api/v1/auth/register", { name: "Test Admin", email: "admin@example.com", password: "123456", phone: "01700000000", role: "ADMIN" }),
      req("Login", "POST", "{{baseUrl}}/api/v1/auth/login", { email: "admin@example.com", password: "123456", remember: true }),
      req("Logout", "POST", "{{baseUrl}}/api/v1/auth/logout"),
      req("Refresh Token", "POST", "{{baseUrl}}/api/v1/auth/refresh-token"),
      req("Forgot Password", "POST", "{{baseUrl}}/api/v1/auth/forgot-password", { email: "admin@example.com" }),
      req("Reset Password", "PATCH", "{{baseUrl}}/api/v1/auth/reset-password", { token: "RESET_TOKEN", newPassword: "123456" }),
      req("Get Profile", "GET", "{{baseUrl}}/api/v1/auth/profile"),
      req("Get Me", "GET", "{{baseUrl}}/api/v1/auth/me"),
      req("Update Profile", "PATCH", "{{baseUrl}}/api/v1/auth/profile", { name: "Updated Name", phone: "01700000000", image: "https://example.com/avatar.jpg" }),
      req("Update Password", "PATCH", "{{baseUrl}}/api/v1/auth/password", { currentPassword: "123456", newPassword: "654321" }),
    ],
  },
  {
    name: "Users",
    items: [
      req("Create User", "POST", "{{baseUrl}}/api/v1/user", { name: "Staff Name", email: "staff@example.com", phone: "01700000000", password: "123456", role: "OFFLINE_SALESMAN", baseSalary: 30000 }),
      req("Get Users", "GET", "{{baseUrl}}/api/v1/user"),
      req("Get User", "GET", "{{baseUrl}}/api/v1/user/:id"),
      req("Update User", "PATCH", "{{baseUrl}}/api/v1/user/:id", { name: "Updated Staff", role: "ONLINE_SALESMAN", isActive: true }),
      req("Delete User", "DELETE", "{{baseUrl}}/api/v1/user/:id"),
      req("Get Logged-in User Profile", "GET", "{{baseUrl}}/api/v1/user/profile"),
      req("Create Salary Record", "POST", "{{baseUrl}}/api/v1/user/salary", { userId: "user-id", month: 11, year: 2026, baseSalary: 30000, bonus: 0, deduction: 0, status: "PENDING" }),
      req("Get Salary Records", "GET", "{{baseUrl}}/api/v1/user/salary", null, [{ key: "month", value: "11" }, { key: "year", value: "2026" }, { key: "page", value: "1" }, { key: "limit", value: "20" }]),
      req("Get Salary Record", "GET", "{{baseUrl}}/api/v1/user/salary/:id"),
      req("Update Salary Record", "PATCH", "{{baseUrl}}/api/v1/user/salary/:id", { bonus: 1000, deduction: 0, status: "PAID" }),
      req("Delete Salary Record", "DELETE", "{{baseUrl}}/api/v1/user/salary/:id"),
      req("Get User Salary History", "GET", "{{baseUrl}}/api/v1/user/:userId/salary"),
      req("Increase Employee Salary", "POST", "{{baseUrl}}/api/v1/user/salary/increase", { userId: "user-id", amount: 2000 }),
    ],
  },
  {
    name: "Categories",
    items: [
      req("Create Category", "POST", "{{baseUrl}}/api/v1/category", { name: "Electronics", description: "Electronic products", image: "https://example.com/category.jpg", isActive: true, displayOrder: 1 }),
      req("Get Categories", "GET", "{{baseUrl}}/api/v1/category", null, [{ key: "page", value: "1" }, { key: "limit", value: "20" }, { key: "searchTerm", value: "" }]),
      req("Get Categories for Select", "GET", "{{baseUrl}}/api/v1/category/select"),
      req("Get Category", "GET", "{{baseUrl}}/api/v1/category/:id"),
      req("Update Category", "PATCH", "{{baseUrl}}/api/v1/category/:id", { name: "Updated Category", isActive: true }),
      req("Delete Category", "DELETE", "{{baseUrl}}/api/v1/category/:id"),
    ],
  },
  {
    name: "Sizes",
    items: [
      req("Create Size", "POST", "{{baseUrl}}/api/v1/size", { size: "XL" }),
      req("Get Sizes", "GET", "{{baseUrl}}/api/v1/size", null, [{ key: "page", value: "1" }, { key: "limit", value: "20" }, { key: "searchTerm", value: "" }]),
      req("Get Size", "GET", "{{baseUrl}}/api/v1/size/:id"),
      req("Update Size", "PATCH", "{{baseUrl}}/api/v1/size/:id", { size: "XXL" }),
      req("Delete Size", "DELETE", "{{baseUrl}}/api/v1/size/:id"),
    ],
  },
  {
    name: "Products",
    items: [
      req("Create Product", "POST", "{{baseUrl}}/api/v1/product", { name: "Test Product", description: "Product description", categoryId: "category-id", costPrice: 500, sellingPrice: 700 }),
      req("Get Products", "GET", "{{baseUrl}}/api/v1/product", null, [{ key: "page", value: "1" }, { key: "limit", value: "20" }, { key: "searchTerm", value: "" }]),
      req("Get Product", "GET", "{{baseUrl}}/api/v1/product/:id"),
      req("Update Product", "PATCH", "{{baseUrl}}/api/v1/product/:id", { sellingPrice: 750 }),
      req("Delete Product", "DELETE", "{{baseUrl}}/api/v1/product/:id"),
      req("Add Product Color", "POST", "{{baseUrl}}/api/v1/product/color", { productId: "product-id", colorName: "Red", colorHex: "#FF0000", images: ["https://example.com/red.jpg"] }),
      req("Update Product Color", "PATCH", "{{baseUrl}}/api/v1/product/color/:id", { colorName: "Blue", colorHex: "#0000FF" }),
      req("Delete Product Color", "DELETE", "{{baseUrl}}/api/v1/product/color/:id"),
      req("Add Product Variant", "POST", "{{baseUrl}}/api/v1/product/variant", { productId: "product-id", colorId: "color-id", size: "XL", sku: "TEST-RD-XL", stockQty: 20, costPriceOverride: 500, sellingPriceOverride: 700 }),
      req("Update Product Variant", "PATCH", "{{baseUrl}}/api/v1/product/variant/:id", { stockQty: 25, sku: "TEST-RD-XL-2" }),
      req("Delete Product Variant", "DELETE", "{{baseUrl}}/api/v1/product/variant/:id"),
    ],
  },
  {
    name: "Sales",
    items: [
      req("Scan Product", "POST", "{{baseUrl}}/api/v1/sales/scan", { code: "TEST-RD-XL" }),
      req("Checkout Sale", "POST", "{{baseUrl}}/api/v1/sales/checkout", { items: [{ variantId: "variant-id", quantity: 1, discount: 0 }], discount: 0, shippingFee: 0, paymentMethod: "CASH", payments: [{ method: "CASH", amount: 700 }], isFullPayment: true, customerName: "Walk-in Customer", channel: "OFFLINE", status: "COMPLETED" }),
      req("Get Sales History", "GET", "{{baseUrl}}/api/v1/sales/history", null, [{ key: "page", value: "1" }, { key: "limit", value: "20" }, { key: "channel", value: "OFFLINE" }, { key: "status", value: "COMPLETED" }]),
      req("Get Sale by Invoice", "GET", "{{baseUrl}}/api/v1/sales/invoice/:invoiceNo"),
    ],
  },
  {
    name: "Customers",
    items: [
      req("Create Customer", "POST", "{{baseUrl}}/api/v1/customer", { name: "Customer Name", phone: "01800000000", email: "customer@example.com", isMember: true }),
      req("Get Customers", "GET", "{{baseUrl}}/api/v1/customer", null, [{ key: "page", value: "1" }, { key: "limit", value: "20" }, { key: "searchTerm", value: "" }]),
      req("Get Customer by Phone", "GET", "{{baseUrl}}/api/v1/customer/phone/:phone"),
      req("Get Customer", "GET", "{{baseUrl}}/api/v1/customer/:id"),
      req("Update Customer", "PATCH", "{{baseUrl}}/api/v1/customer/:id", { name: "Updated Customer", phone: "01800000001" }),
      req("Record Customer Payment", "POST", "{{baseUrl}}/api/v1/customer/:id/payments", { saleId: "sale-id", amount: 250, method: "CASH", reference: "RECEIPT-123", notes: "Due payment" }),
      req("Delete Customer", "DELETE", "{{baseUrl}}/api/v1/customer/:id"),
      req("Register Customer", "POST", "{{baseUrl}}/api/v1/customer/register", { name: "Online Customer", phone: "01800000000", email: "customer@example.com", password: "123456" }),
      req("Login Customer", "POST", "{{baseUrl}}/api/v1/customer/login", { identifier: "customer@example.com", password: "123456" }),
      req("Send Customer OTP", "POST", "{{baseUrl}}/api/v1/customer/send-otp", { identifier: "customer@example.com" }),
      req("Verify Customer OTP", "POST", "{{baseUrl}}/api/v1/customer/verify-otp", { identifier: "customer@example.com", otp: "123456" }),
      req("Customer Forgot Password", "POST", "{{baseUrl}}/api/v1/customer/forgot-password", { identifier: "customer@example.com" }),
      req("Customer Reset Password", "PATCH", "{{baseUrl}}/api/v1/customer/reset-password", { identifier: "customer@example.com", otp: "123456", newPassword: "654321" }),
      req("Get Customer Me", "GET", "{{baseUrl}}/api/v1/customer/me"),
    ],
  },
  {
    name: "Refunds",
    items: [
      req("Create Refund", "POST", "{{baseUrl}}/api/v1/refund", { saleId: "sale-id", items: [{ saleItemId: "sale-item-id", quantity: 1, amount: 700 }], method: "CASH", payments: [{ method: "CASH", amount: 700 }], reason: "Customer return" }),
      req("Create Exchange", "POST", "{{baseUrl}}/api/v1/refund/exchange", { saleId: "sale-id", reason: "Size exchange", items: [{ saleItemId: "sale-item-id", replacementVariantId: "replacement-variant-id", quantity: 1 }] }),
      req("Get Refunds", "GET", "{{baseUrl}}/api/v1/refund", null, [{ key: "page", value: "1" }, { key: "limit", value: "20" }]),
      req("Get Refund", "GET", "{{baseUrl}}/api/v1/refund/:id"),
      req("Get Refunds by Sale", "GET", "{{baseUrl}}/api/v1/refund/sale/:saleId"),
      req("Get Exchanges by Sale", "GET", "{{baseUrl}}/api/v1/refund/sale/:saleId/exchanges"),
    ],
  },
  {
    name: "Expense Categories",
    items: [
      req("Create Expense Category", "POST", "{{baseUrl}}/api/v1/expense-category", { name: "Marketing", description: "Marketing expenses", isActive: true, schedule: { frequency: "MONTHLY", amount: 5000, nextRunDate: "2026-12-01" } }),
      req("Get Expense Categories", "GET", "{{baseUrl}}/api/v1/expense-category", null, [{ key: "page", value: "1" }, { key: "limit", value: "20" }]),
      req("Get Expense Category", "GET", "{{baseUrl}}/api/v1/expense-category/:id"),
      req("Update Expense Category", "PATCH", "{{baseUrl}}/api/v1/expense-category/:id", { name: "Updated Marketing", schedule: null }),
      req("Delete Expense Category", "DELETE", "{{baseUrl}}/api/v1/expense-category/:id"),
    ],
  },
  {
    name: "Expenses",
    items: [
      req("Create Expense", "POST", "{{baseUrl}}/api/v1/expense", { categoryId: "category-id", amount: 5000, expenseDate: "2026-11-28", description: "November campaign", note: "Optional note", campaignId: null }),
      req("Get Expenses", "GET", "{{baseUrl}}/api/v1/expense", null, [{ key: "page", value: "1" }, { key: "limit", value: "20" }, { key: "categoryId", value: "" }]),
      req("Get Expense", "GET", "{{baseUrl}}/api/v1/expense/:id"),
      req("Update Expense", "PATCH", "{{baseUrl}}/api/v1/expense/:id", { amount: 5500, note: "Updated note" }),
      req("Delete Expense", "DELETE", "{{baseUrl}}/api/v1/expense/:id"),
    ],
  },
  {
    name: "Coupons",
    items: [
      req("Create Coupon", "POST", "{{baseUrl}}/api/v1/coupon", { code: "SAVE10", title: "10% discount", discountType: "PERCENTAGE", discountValue: 10, minOrderAmount: 500, maxDiscountAmount: 1000, usageLimit: 100, perCustomerLimit: 2, isActive: true, channel: "OFFLINE" }),
      req("Get Coupons", "GET", "{{baseUrl}}/api/v1/coupon", null, [{ key: "page", value: "1" }, { key: "limit", value: "20" }]),
      req("Validate Coupon", "POST", "{{baseUrl}}/api/v1/coupon/validate", { code: "SAVE10", orderAmount: 1500, customerId: "customer-id", channel: "OFFLINE" }),
      req("Get Coupon", "GET", "{{baseUrl}}/api/v1/coupon/:id"),
      req("Update Coupon", "PATCH", "{{baseUrl}}/api/v1/coupon/:id", { discountValue: 15, isActive: true }),
      req("Delete Coupon", "DELETE", "{{baseUrl}}/api/v1/coupon/:id"),
    ],
  },
  {
    name: "Campaigns",
    items: [
      req("Create Campaign", "POST", "{{baseUrl}}/api/v1/campaigns", { name: "November Sale", platform: "FACEBOOK", trackingCode: "NOV-SALE", startDate: "2026-11-01", endDate: "2026-11-30", isActive: true, isCampEnd: false }),
      req("Get Campaigns", "GET", "{{baseUrl}}/api/v1/campaigns", null, [{ key: "page", value: "1" }, { key: "limit", value: "20" }, { key: "platform", value: "FACEBOOK" }, { key: "isActive", value: "true" }]),
      req("Get Campaign", "GET", "{{baseUrl}}/api/v1/campaigns/:id"),
      req("Update Campaign", "PATCH", "{{baseUrl}}/api/v1/campaigns/:id", { isActive: false, isCampEnd: true }),
      req("Delete Campaign", "DELETE", "{{baseUrl}}/api/v1/campaigns/:id"),
    ],
  },
  {
    name: "Orders",
    items: [
      req("Create Order", "POST", "{{baseUrl}}/api/v1/orders", { customerId: "customer-id", saleId: "sale-id" }),
      req("Get Orders", "GET", "{{baseUrl}}/api/v1/orders", null, [{ key: "page", value: "1" }, { key: "limit", value: "20" }, { key: "status", value: "PENDING" }, { key: "channel", value: "ONLINE" }]),
      req("Get Order", "GET", "{{baseUrl}}/api/v1/orders/:id"),
      req("Update Order Status", "PATCH", "{{baseUrl}}/api/v1/orders/:id", { status: "CONFIRMED" }),
      req("Delete Order", "DELETE", "{{baseUrl}}/api/v1/orders/:id"),
    ],
  },
  {
    name: "Courier Accounts",
    items: [
      req("Test Courier Credentials", "POST", "{{baseUrl}}/api/v1/courier-accounts/test", { provider: "PATHAO", credentials: { clientId: "client-id", clientSecret: "client-secret", username: "merchant@example.com", password: "password", baseUrl: "https://api.pathao.com" } }),
      req("Create Pathao Courier Account", "POST", "{{baseUrl}}/api/v1/courier-accounts", { provider: "PATHAO", name: "Main Pathao", isActive: true, credentials: { clientId: "client-id", clientSecret: "client-secret", username: "merchant@example.com", password: "password", baseUrl: "https://api.pathao.com" } }),
      req("Create Steadfast Courier Account", "POST", "{{baseUrl}}/api/v1/courier-accounts", { provider: "STEADFAST", name: "Main Steadfast", isActive: true, credentials: { apiKey: "api-key", baseUrl: "https://portal.packzy.com" } }),
      req("Get Courier Accounts", "GET", "{{baseUrl}}/api/v1/courier-accounts", null, [{ key: "page", value: "1" }, { key: "limit", value: "20" }, { key: "provider", value: "PATHAO" }]),
      req("Get Courier Account", "GET", "{{baseUrl}}/api/v1/courier-accounts/:id"),
      req("Update Courier Account", "PATCH", "{{baseUrl}}/api/v1/courier-accounts/:id", { name: "Updated Courier Account", isActive: true }),
      req("Delete Courier Account", "DELETE", "{{baseUrl}}/api/v1/courier-accounts/:id"),
      req("Get Courier Customer History", "POST", "{{baseUrl}}/api/v1/courier-accounts/customer-history", { phone: "01700000000" }),
      req("Dispatch Pathao Shipment", "POST", "{{baseUrl}}/api/v1/courier-accounts/shipments", { orderId: "order-id", provider: "PATHAO", recipientCity: 1, recipientZone: 1, recipientArea: 1, itemWeight: 0.5, deliveryType: 48, itemType: 2 }),
      req("Dispatch Steadfast Shipment", "POST", "{{baseUrl}}/api/v1/courier-accounts/shipments", { orderId: "order-id", provider: "STEADFAST", note: "Handle with care", codAmount: 0 }),
      req("Get Courier Shipment", "GET", "{{baseUrl}}/api/v1/courier-accounts/shipments/:shipmentId"),
      req("Get Courier Webhook Logs", "GET", "{{baseUrl}}/api/v1/courier-accounts/:id/webhook-logs"),
      req("Regenerate Webhook Secret", "POST", "{{baseUrl}}/api/v1/courier-accounts/:id/regenerate-webhook-secret"),
      req("Courier Webhook Pathao", "POST", "{{baseUrl}}/api/v1/webhooks/courier/pathao/:accountId", { consignment_id: "consignment-id", status: "DELIVERED", is_returned: false }),
      req("Courier Webhook Steadfast", "POST", "{{baseUrl}}/api/v1/webhooks/courier/steadfast/:accountId", { consignment_id: "consignment-id", status: "delivered" }),
    ],
  },
  {
    name: "Finance",
    items: [
      req("Finance Report", "GET", "{{baseUrl}}/api/v1/finance", null, [{ key: "dateFrom", value: "2026-11-01" }, { key: "dateTo", value: "2026-11-30" }, { key: "type", value: "BOTH" }, { key: "granularity", value: "DAILY" }]),
      req("Sales by Channel", "GET", "{{baseUrl}}/api/v1/finance/sales-by-channel", null, [{ key: "dateFrom", value: "2026-11-01" }, { key: "dateTo", value: "2026-11-30" }]),
      req("Sales Disposition", "GET", "{{baseUrl}}/api/v1/finance/sales-disposition", null, [{ key: "dateFrom", value: "2026-11-01" }, { key: "dateTo", value: "2026-11-30" }]),
      req("Collection Summary", "GET", "{{baseUrl}}/api/v1/finance/collection-summary", null, [{ key: "dateFrom", value: "2026-11-01" }, { key: "dateTo", value: "2026-11-30" }]),
      req("Profitability", "GET", "{{baseUrl}}/api/v1/finance/profitability", null, [{ key: "dateFrom", value: "2026-11-01" }, { key: "dateTo", value: "2026-11-30" }]),
      req("Category Ranking", "GET", "{{baseUrl}}/api/v1/finance/rankings/categories", null, [{ key: "dateFrom", value: "2026-11-01" }, { key: "dateTo", value: "2026-11-30" }, { key: "limit", value: "10" }]),
      req("Staff Ranking", "GET", "{{baseUrl}}/api/v1/finance/rankings/staff", null, [{ key: "dateFrom", value: "2026-11-01" }, { key: "dateTo", value: "2026-11-30" }, { key: "limit", value: "10" }]),
      req("Customer Ranking", "GET", "{{baseUrl}}/api/v1/finance/rankings/customers", null, [{ key: "dateFrom", value: "2026-11-01" }, { key: "dateTo", value: "2026-11-30" }, { key: "limit", value: "10" }]),
      req("Inventory Health", "GET", "{{baseUrl}}/api/v1/finance/inventory-health", null, [{ key: "dateFrom", value: "2026-11-01" }, { key: "dateTo", value: "2026-11-30" }, { key: "limit", value: "20" }, { key: "lowStockThreshold", value: "10" }]),
      req("Order Operations", "GET", "{{baseUrl}}/api/v1/finance/order-operations", null, [{ key: "dateFrom", value: "2026-11-01" }, { key: "dateTo", value: "2026-11-30" }]),
      req("Expense Monitoring", "GET", "{{baseUrl}}/api/v1/finance/expense-monitoring", null, [{ key: "dateFrom", value: "2026-11-01" }, { key: "dateTo", value: "2026-11-30" }, { key: "limit", value: "10" }]),
    ],
  },
];

const collection = {
  info: {
    name: "Commerce OS API",
    description: "Full Postman collection for all Commerce OS API modules.",
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  },
  variable: [{ key: "baseUrl", value: "http://localhost:5000", type: "string" }],
  item: folders.map((folder) => ({
    name: folder.name,
    item: folder.items,
  })),
};

const environment = {
  name: "Commerce OS Local",
  values: [
    { key: "baseUrl", value: "http://localhost:5000", enabled: true },
  ],
  _postman_variable_scope: "environment",
};

fs.mkdirSync(__dirname, { recursive: true });
fs.writeFileSync(path.join(__dirname, "Commerce-OS.postman_collection.json"), JSON.stringify(collection, null, 2));
fs.writeFileSync(path.join(__dirname, "Commerce-OS.postman_environment.json"), JSON.stringify(environment, null, 2));
console.log(`Created ${collection.item.length} folders`);
