import { z } from "zod";

const emptyToUndefined = (val: unknown) => (val === "" ? undefined : val);
const paymentMethodSchema = z.enum([
  "CASH",
  "BKASH",
  "NAGAD",
  "ROCKET",
  "CARD",
  "BANK_TRANSFER",
]);

export const createRefundSchema = z.object({
  saleId: z.string().min(1, "Sale ID is required"),
  idempotencyKey: z.string().trim().min(1).max(128),
  items: z
    .array(
      z.object({
        saleItemId: z.string().min(1, "Sale item ID is required"),
        quantity: z.coerce.number().int().positive("Quantity must be greater than 0"),
        amount: z.coerce.number().min(0).optional(),
      }),
    )
    .min(1, "At least one item is required for refund"),
  method: z
    .enum([
      "CASH",
      "BKASH",
      "NAGAD",
      "ROCKET",
      "CARD",
      "BANK_TRANSFER",
      "BANK",
      "OTHER",
      "MIX",
    ])
    .default("CASH"),
  payments: z
    .array(
      z.object({
        method: paymentMethodSchema,
        amount: z.coerce.number().positive("Refund payment amount must be greater than 0"),
        reference: z.preprocess(emptyToUndefined, z.string().optional()),
      }),
    )
    .optional(),
  reason: z.preprocess(emptyToUndefined, z.string().optional()),
  processedById: z.preprocess(emptyToUndefined, z.string().optional()),
});

export const createExchangeSchema = z.object({
  saleId: z.string().min(1, "Sale ID is required"),
  reason: z.preprocess(emptyToUndefined, z.string().max(500).optional()),
  processedById: z.preprocess(emptyToUndefined, z.string().optional()),
  items: z
    .array(
      z.object({
        saleItemId: z.string().min(1),
        replacementVariantId: z.string().min(1),
        quantity: z.coerce.number().int().positive(),
      }),
    )
    .min(1)
    .refine(
      (items) =>
        new Set(items.map((item) => item.saleItemId)).size === items.length,
      "Each original sale item can only appear once per exchange.",
    ),
  payments: z
    .array(
      z.object({
        method: paymentMethodSchema,
        amount: z.coerce
          .number()
          .positive()
          .refine(
            (amount) => Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-8,
            "Payment amount can have at most 2 decimal places",
          ),
        reference: z.preprocess(emptyToUndefined, z.string().optional()),
      }),
    )
    .min(1)
    .optional(),
  paymentMethod: paymentMethodSchema.optional(),
  isFullPayment: z.boolean(),
  dueDate: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .refine((value) => !Number.isNaN(Date.parse(value)), "Due date must be valid")
      .optional(),
  ),
  refundMethod: paymentMethodSchema.default("CASH"),
  refundReference: z.preprocess(emptyToUndefined, z.string().optional()),
}).superRefine((payload, context) => {
  if (payload.isFullPayment && !payload.payments && !payload.paymentMethod) {
    context.addIssue({
      code: "custom",
      path: ["paymentMethod"],
      message: "Choose a payment method for a fully paid replacement sale.",
    });
  }
});

export type CreateExchangePayload = z.infer<typeof createExchangeSchema>;

export const getRefundsQuerySchema = z.object({
  saleId: z.preprocess(emptyToUndefined, z.string().optional()),
  processedById: z.preprocess(emptyToUndefined, z.string().optional()),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(10),
  searchTerm: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  sortBy: z.enum(["createdAt", "refundedAt", "amount"]).default("refundedAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});
