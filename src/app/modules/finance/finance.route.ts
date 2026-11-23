import { Router } from "express";
import { checkAuth } from "../../middleware/authenticate";
import { $Enums } from "../../generated/prisma/client";
import * as FinanceController from "./finance.controller";

const router = Router();

router.use(checkAuth([
  $Enums.Role.SUPER_ADMIN,
  $Enums.Role.ADMIN,
  $Enums.Role.MANAGER,
]));
router.get("/collection-summary", FinanceController.getFinanceCollectionSummary);
router.get("/profitability", FinanceController.getFinanceProfitability);
router.get("/rankings/categories", FinanceController.getFinanceCategoryRanking);
router.get("/rankings/staff", FinanceController.getFinanceStaffRanking);
router.get("/rankings/customers", FinanceController.getFinanceCustomerRanking);
router.get("/inventory-health", FinanceController.getFinanceInventoryHealth);
router.get("/order-operations", FinanceController.getFinanceOrderOperations);
router.get("/expense-monitoring", FinanceController.getFinanceExpenseMonitoring);
router.get("/sales-by-channel", FinanceController.getFinanceSalesByChannel);
router.get("/sales-disposition", FinanceController.getFinanceSalesDisposition);
router.get("/", FinanceController.getFinanceReport);

export default router;
