import { z } from "zod";

/** The currencies a meter can be priced in. Never converted into one another. */
export const CURRENCIES = ["EUR", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];

/**
 * An amount of money: integer micros (a millionth of the unit — Claude's
 * per-token prices are fractions of a cent) in one currency. Totals are kept
 * per currency (`€31.10 + $428.50`), never converted.
 */
export const MoneySchema = z.object({
  micros: z.number().int().nonnegative(),
  currency: z.enum(CURRENCIES),
});
export type Money = z.infer<typeof MoneySchema>;

const MICROS_PER_UNIT = 1_000_000;

/** `amount` units of `currency` (`money(21.99, "EUR")`), rounded to the micro. */
export function money(amount: number, currency: Currency): Money {
  return { micros: Math.round(amount * MICROS_PER_UNIT), currency };
}

/** `m` as the page writes it: `€21.99`, `$0.0042` (sub-cent amounts keep their digits). */
export function formatMoney(m: Money): string {
  const amount = m.micros / MICROS_PER_UNIT;
  const subCent = amount !== 0 && Math.abs(amount) < 0.01;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: m.currency,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: subCent ? 6 : 2,
  }).format(amount);
}

/**
 * One total per currency, in {@link CURRENCIES} order — never converted
 * (`€31.10 + $428.50`). Currencies with nothing summed are left out.
 */
export function totalsByCurrency(amounts: readonly Money[]): Money[] {
  return CURRENCIES.flatMap((currency) => {
    const of = amounts.filter((a) => a.currency === currency);
    return of.length === 0
      ? []
      : [{ currency, micros: of.reduce((s, a) => s + a.micros, 0) }];
  });
}
