import { Router } from "express";
import { validate } from "../../middleware/validate";
import * as SalesController from "./sales.controller";
import {
  collectSalePaymentSchema,
  checkoutSaleSchema,
  rehydrateCartSchema,
  scanProductSchema,
} from "./sales.validation";
import { checkAuth } from "../../middleware/authenticate";

const router = Router();
router.use(checkAuth())
router.post("/scan", validate(scanProductSchema), SalesController.scanProduct);
router.post("/rehydrate", validate(rehydrateCartSchema), SalesController.rehydrateCart);
router.post("/checkout", validate(checkoutSaleSchema), SalesController.checkoutSale);
router.post(
  "/invoice/:invoiceNo/payments",
  validate(collectSalePaymentSchema),
  SalesController.collectSalePayment,
);
router.get("/history", SalesController.getSalesHistory);
router.get("/invoice/:invoiceNo", SalesController.getSaleByInvoiceNumber);

export default router;
