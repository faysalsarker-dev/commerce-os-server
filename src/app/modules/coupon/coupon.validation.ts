import { z } from "zod";
import { DiscountType, SaleChannel } from "../../generated/prisma/enums";

const MAX_DECIMAL_10_2 = 99_999_999.99;
const MAX_INT = 2_147_483_647;

const numericInput = z.preprocess(
  (value) => {
    if (typeof value === "string" && value.trim() !== "") {
      return Number(value);
    }
    return value;
  },
  z.number().finite("Must be a finite number"),
);

const nonNegativeDecimalInput = numericInput.pipe(
  z
    .number()
    .min(0, "Amount cannot be negative")
    .max(MAX_DECIMAL_10_2, "Amount exceeds the maximum supported value")
    .refine(
      (value) => Number(value.toFixed(2)) === value,
      "Amount cannot have more than 2 decimal places",
    ),
);

const positiveDecimalInput = numericInput.pipe(
  z
    .number()
    .positive("Value must be greater than 0")
    .max(MAX_DECIMAL_10_2, "Amount exceeds the maximum supported value")
    .refine(
      (value) => Number(value.toFixed(2)) === value,
      "Amount cannot have more than 2 decimal places",
    ),
);

const positiveLimitInput = numericInput.pipe(
  z
    .number()
    .int("Limit must be an integer")
    .min(1, "Limit must be greater than 0")
    .max(MAX_INT, "Limit exceeds the maximum supported value"),
);

const dateInput = z
  .union([z.date(), z.string().min(1, "Date cannot be empty")])
  .pipe(z.coerce.date());

type CouponState = {
  discountType: DiscountType;
  discountValue: number;
  startDate: Date;
  endDate: Date | null;
};

const getCouponStateIssue = (state: CouponState) => {
  if (
    state.discountType === DiscountType.PERCENTAGE &&
    state.discountValue > 100
  ) {
    return {
      path: "discountValue",
      message: "Percentage discount cannot exceed 100%",
    };
  }

  if (state.endDate && state.endDate < state.startDate) {
    return {
      path: "endDate",
      message: "End date must be on or after start date",
    };
  }

  return null;
};

export const createCouponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, "Coupon code is required")
      .transform((val) => val.toUpperCase()),
    title: z.string().trim().optional().nullable(),
    description: z.string().trim().optional().nullable(),
    discountType: z.nativeEnum(DiscountType),
    discountValue: positiveDecimalInput,
    minOrderAmount: nonNegativeDecimalInput.optional().nullable(),
    maxDiscountAmount: nonNegativeDecimalInput.optional().nullable(),
    startDate: dateInput.optional(),
    endDate: dateInput.optional().nullable(),
    usageLimit: positiveLimitInput.optional().nullable(),
    perCustomerLimit: positiveLimitInput.optional().nullable(),
    isActive: z.boolean().optional(),
    channel: z.nativeEnum(SaleChannel).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    const issue = getCouponStateIssue({
      discountType: data.discountType,
      discountValue: data.discountValue,
      startDate: data.startDate ?? new Date(),
      endDate: data.endDate ?? null,
    });

    if (issue) {
      ctx.addIssue({
        code: "custom",
        path: [issue.path],
        message: issue.message,
      });
    }
  });

export const updateCouponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, "Coupon code cannot be empty")
      .transform((val) => val.toUpperCase())
      .optional(),
    title: z.string().trim().optional().nullable(),
    description: z.string().trim().optional().nullable(),
    discountType: z.nativeEnum(DiscountType).optional(),
    discountValue: positiveDecimalInput.optional(),
    minOrderAmount: nonNegativeDecimalInput.optional().nullable(),
    maxDiscountAmount: nonNegativeDecimalInput.optional().nullable(),
    startDate: dateInput.optional(),
    endDate: dateInput.optional().nullable(),
    usageLimit: positiveLimitInput.optional().nullable(),
    perCustomerLimit: positiveLimitInput.optional().nullable(),
    isActive: z.boolean().optional(),
    channel: z.nativeEnum(SaleChannel).optional().nullable(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided to update coupon",
  });

export const validateCouponSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, "Coupon code is required")
    .transform((val) => val.toUpperCase()),
  orderAmount: positiveDecimalInput,
  customerId: z.string().optional().nullable(),
  channel: z.nativeEnum(SaleChannel).optional().nullable(),
});

export const validateCouponState = (state: CouponState) =>
  getCouponStateIssue(state);
