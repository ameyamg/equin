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
  micros: z.number().int(),
  currency: z.enum(CURRENCIES),
});
export type Money = z.infer<typeof MoneySchema>;

const MICROS_PER_UNIT = 1_000_000;

/** `amount` units of `currency` (`money(21.99, "EUR")`), rounded to the micro. */
export function money(amount: number, currency: Currency): Money {
  return { micros: Math.round(amount * MICROS_PER_UNIT), currency };
}
