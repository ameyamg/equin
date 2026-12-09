import type {
  MailFact,
  MailMoney,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import type { DateFormatter } from "@plugins/fields/plugins/date/plugins/format/core";

// A fact written out whole for the sorting check (design §5): every field
// the model extracted, so the user can judge it "exactly right" against the
// mail beside it — not the row's short chip (task 7).

function money(m: MailMoney): string {
  return `${m.amount.toFixed(2)} ${m.currency}`;
}

const DELIVERY_STEPS = ["Ordered", "Shipped", "Out for delivery", "Delivered"];

/** `fact` as one line, its times written by `fmt` in `zone` (the user's own). */
export function factText(
  fact: MailFact,
  fmt: DateFormatter,
  zone: string,
): string {
  const t = (iso: string | undefined) =>
    iso === undefined
      ? null
      : fmt.dateTime(new Date(iso), {
          weekday: "short",
          year: "always",
          timeZone: zone,
          zoneName: true,
        });
  const parts: (string | null | undefined | false)[] = (() => {
    switch (fact.kind) {
      case "code":
        return [
          `Code ${fact.code}`,
          fact.expiresAt && `expires ${t(fact.expiresAt)}`,
        ];
      case "bill":
        return [
          `Bill: ${fact.title}`,
          money(fact.amount),
          fact.dueAt && `due ${t(fact.dueAt)}`,
          fact.autopay ? "direct debit" : null,
        ];
      case "renewal":
        return [
          `Renewal: ${fact.title}`,
          fact.amount && money(fact.amount),
          `renews ${t(fact.renewsAt)}`,
        ];
      case "deadline":
        return [`Deadline: ${fact.title}`, `due ${t(fact.dueAt)}`];
      case "event":
      case "booking":
        return [
          `${fact.kind === "event" ? "Event" : "Booking"}: ${fact.title}`,
          `${fact.allDay ? "all day " : ""}${t(fact.startsAt)}`,
          fact.endsAt && `until ${t(fact.endsAt)}`,
          fact.place && `at ${fact.place}`,
          fact.kind === "booking" && fact.balanceDue
            ? `balance ${money(fact.balanceDue.amount)} due ${t(fact.balanceDue.dueAt)}`
            : null,
          fact.kind === "booking" ? (fact.note ?? null) : null,
        ];
      case "offer":
        return [
          `Offer: ${fact.title}`,
          fact.startsAt && t(fact.startsAt),
          fact.place && `at ${fact.place}`,
          fact.price ?? null,
          fact.deadline && `book by ${fact.deadline}`,
        ];
      case "delivery":
        return [
          `Delivery: ${fact.item}`,
          DELIVERY_STEPS[fact.step - 1] ?? null,
          fact.carrier ?? null,
          fact.eta && `ETA ${t(fact.eta)}`,
          fact.paid && `paid ${money(fact.paid)}`,
        ];
      case "receipt":
        return [`Receipt: ${money(fact.amount)}`, fact.text ?? null];
      case "pr":
        return [
          `${fact.isIssue ? "Issue" : "PR"} ${fact.repo}#${fact.number}: ${fact.title}`,
          fact.state,
          fact.waitingOnYou ? "waiting on you" : null,
        ];
      case "alert":
        return [`Alert: ${fact.title}`, fact.text];
    }
  })();
  return parts
    .filter((p): p is string => typeof p === "string" && p !== "")
    .join(" · ");
}
