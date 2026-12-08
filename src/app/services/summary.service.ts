export interface SummaryComparison {
  current: number;
  previous: number;
  change: number;
  changePercentage: number | null;
  trend: "up" | "down" | "unchanged";
}

export interface SummaryPeriodValues {
  current: number;
  previous: number;
}

export interface SummaryDateRange {
  start: Date;
  end: Date;
}

export type SummaryMetric = number | SummaryPeriodValues;
export type SummaryMetrics = Record<string, SummaryMetric>;
export type SummaryResult = Record<string, number | SummaryComparison>;
export type SummaryOutput<T extends SummaryMetrics> = {
  [K in keyof T]: T[K] extends number ? number : SummaryComparison;
};

const compareValues = (
  name: string,
  { current, previous }: SummaryPeriodValues,
): SummaryComparison => {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) {
    throw new RangeError(`Summary values for "${name}" must be finite numbers.`);
  }

  const change = current - previous;

  return {
    current,
    previous,
    change,
    changePercentage:
      previous === 0
        ? current === 0
          ? 0
          : null
        : (change / Math.abs(previous)) * 100,
    trend: change > 0 ? "up" : change < 0 ? "down" : "unchanged",
  };
};

export function createSummary<T extends SummaryMetrics>(
  metrics: T,
): SummaryOutput<T>;
export function createSummary(metrics: SummaryMetrics): SummaryResult {
  return Object.fromEntries(
    Object.entries(metrics).map(([name, value]) => {
      if (typeof value === "number") {
        if (!Number.isFinite(value)) {
          throw new RangeError(`Summary value for "${name}" must be finite.`);
        }

        return [name, value];
      }

      return [name, compareValues(name, value)];
    }),
  );
}

export const getMonthToDateComparisonRanges = (
  asOf: Date = new Date(),
): { current: SummaryDateRange; previous: SummaryDateRange } => {
  if (!Number.isFinite(asOf.getTime())) {
    throw new RangeError("Summary comparison date must be valid.");
  }

  const year = asOf.getUTCFullYear();
  const month = asOf.getUTCMonth();
  const previousMonthLastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const previousMonthDay = Math.min(asOf.getUTCDate(), previousMonthLastDay);
  const previousMonthStart = new Date(Date.UTC(year, month - 1, 1));
  const currentMonthStart = new Date(Date.UTC(year, month, 1));
  const previousMonthEnd = new Date(
    Date.UTC(
      year,
      month - 1,
      previousMonthDay,
      asOf.getUTCHours(),
      asOf.getUTCMinutes(),
      asOf.getUTCSeconds(),
      asOf.getUTCMilliseconds(),
    ),
  );

  return {
    current: { start: currentMonthStart, end: asOf },
    previous: { start: previousMonthStart, end: previousMonthEnd },
  };
};
