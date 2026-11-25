import { Router } from "express";
import { validate } from "../../middleware/validate";
import * as CustomerController from "./customer.controller";
import {
  createCustomerSchema,
  customerRegisterSchema,
  customerForgotPasswordSchema,
  customerPaymentSchema,
  customerResetPasswordSchema,
  updateCustomerSchema,
} from "./customer.validation";
import { checkAuth } from "../../middleware/authenticate";
import { sensitiveRateLimiter } from "../../middleware/rateLimiter";

const router = Router();

router.post("/", validate(createCustomerSchema), CustomerController.createCustomer);
router.get("/", CustomerController.getCustomers);
router.get("/phone/:phone", CustomerController.getCustomerByPhone);
router.patch(
  "/reset-password",
  sensitiveRateLimiter,
  validate(customerResetPasswordSchema),
  CustomerController.resetPassword,
);
router.post(
  "/:id/payments",
  checkAuth(),
  validate(customerPaymentSchema),
  CustomerController.recordCustomerPayment,
);
router.get("/:id", CustomerController.getCustomer);
router.patch("/:id", validate(updateCustomerSchema), CustomerController.updateCustomer);
router.delete("/:id", CustomerController.deleteCustomer);

router.post(
  "/register",
  validate(customerRegisterSchema),
  CustomerController.registerCustomer,
);
router.post("/login", CustomerController.loginCustomer);
router.post("/send-otp", CustomerController.sendOtp);
router.post("/verify-otp", CustomerController.verifyOtp);
router.post(
  "/forgot-password",
  sensitiveRateLimiter,
  validate(customerForgotPasswordSchema),
  CustomerController.forgotPassword,
);
router.get("/me", checkAuth(), CustomerController.getCustomerMe);

export default router;
