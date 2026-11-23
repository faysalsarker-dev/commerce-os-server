import { z } from "zod";
import { $Enums } from "../../generated/prisma/client";

const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

export const financeReportQuerySchema = z
  .object({
    dateFrom: z.preprocess(emptyToUndefined, z.coerce.date()).optional(),
    dateTo: z.preprocess(emptyToUndefined, z.coerce.date()).optional(),
    type: z.enum(["INCOME", "EXPENSE", "BOTH"]).default("BOTH"),
    granularity: z.enum(["DAILY", "MONTHLY"]).default("DAILY"),
    limit: z.coerce.number().int().min(5).max(50).default(10),
    channel: z.nativeEnum($Enums.SaleChannel).optional(),
    soldById: z.string().trim().min(1).optional(),
    categoryId: z.string().trim().min(1).optional(),
  })
  .refine(
    ({ dateFrom, dateTo }) => !dateFrom || !dateTo || dateFrom <= dateTo,
    { message: "dateFrom must be on or before dateTo", path: ["dateFrom"] },
  );

const financeDateRangeObject = z.object({
  dateFrom: z.preprocess(emptyToUndefined, z.coerce.date()).optional(),
  dateTo: z.preprocess(emptyToUndefined, z.coerce.date()).optional(),
});

const dateRangeIsValid = ({
  dateFrom,
  dateTo,
}: {
  dateFrom?: Date;
  dateTo?: Date;
}) => !dateFrom || !dateTo || dateFrom <= dateTo;

const dateRangeError = () => ({
  message: "dateFrom must be on or before dateTo",
  path: ["dateFrom"],
});

export const financeDateRangeQuerySchema = financeDateRangeObject.refine(
  dateRangeIsValid,
  dateRangeError(),
);

export const financeRankingQuerySchema = financeDateRangeObject
  .extend({
    limit: z.coerce.number().int().min(1).max(100).default(10),
  })
  .refine(dateRangeIsValid, dateRangeError());

export const financeInventoryHealthQuerySchema = financeDateRangeObject
  .extend({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    lowStockThreshold: z.coerce.number().int().min(0).max(10000).default(10),
  })
  .refine(dateRangeIsValid, dateRangeError());

export const financeExpenseMonitoringQuerySchema = financeDateRangeObject
  .extend({
    limit: z.coerce.number().int().min(1).max(100).default(10),
  })
  .refine(dateRangeIsValid, dateRangeError());
