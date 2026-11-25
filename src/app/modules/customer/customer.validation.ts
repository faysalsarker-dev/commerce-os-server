import { z } from "zod";

const emptyToUndefined = (val: unknown) => (val === "" ? undefined : val);

export const createCustomerSchema = z.object({
  name: z.string().min(1, "Customer name is required"),
  phone: z.preprocess(emptyToUndefined, z.string().optional()),
  email: z.preprocess(
    emptyToUndefined,
    z.string().email("Enter a valid email address").optional(),
  ),
  isMember: z.boolean().optional(),
});

export const updateCustomerSchema = z.object({
  name: z.preprocess(emptyToUndefined, z.string().optional()),
  phone: z.preprocess(emptyToUndefined, z.string().optional()),
  email: z.preprocess(
    emptyToUndefined,
    z.string().email("Enter a valid email address").optional(),
  ),
  isMember: z.boolean().optional(),
}).refine(
  (data) =>
    data.name !== undefined ||
    data.phone !== undefined ||
    data.email !== undefined ||
    data.isMember !== undefined,
  {
    message: "At least one customer field must be provided",
  },
);

export const customerRegisterSchema = z
  .object({
    name: z.string().trim().min(1, "Customer name is required"),
    phone: z.preprocess(emptyToUndefined, z.string().optional()),
    email: z.preprocess(
      emptyToUndefined,
      z.string().email("Enter a valid email address").optional(),
    ),
    password: z.string().min(6, "Password must be at least 6 characters"),
  })
  .refine((data) => data.phone !== undefined || data.email !== undefined, {
    message: "A phone number or email address is required",
  });

export const customerPaymentSchema = z.object({
  saleId: z.string().min(1, "Sale ID is required"),
  amount: z.coerce
    .number()
    .finite()
    .positive("Payment amount must be greater than 0")
    .refine(
      (amount) => Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-8,
      "Payment amount can have at most 2 decimal places",
    ),
  method: z.enum([
    "CASH",
    "BKASH",
    "NAGAD",
    "ROCKET",
    "CARD",
    "BANK_TRANSFER",
  ]),
  reference: z.preprocess(emptyToUndefined, z.string().optional()),
  notes: z.preprocess(emptyToUndefined, z.string().optional()),
});

export const customerForgotPasswordSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, "Email or phone number is required")
    .refine(
      (identifier) =>
        identifier.includes("@")
          ? z.string().email().safeParse(identifier).success
          : identifier.length >= 6,
      "Enter a valid email address or phone number",
    ),
});

export const customerResetPasswordSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, "Email or phone number is required"),
  otp: z.string().regex(/^\d{6}$/, "Enter the 6-digit reset code"),
  newPassword: z.coerce
    .string()
    .min(6, "New password must be at least 6 characters"),
});
