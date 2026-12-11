import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";

/**
 * "Add to calendar" / "Add a reminder" in one click (the calendar scope
 * granted): the card's fact — read by the server from the message's sort,
 * never sent by the page — created as an event on the user's primary Google
 * calendar, with the email as its source (`origin` + the thread's route: the
 * address the user browses equin at, which only the page knows) and the
 * email's Gmail link in its description. Answers the event, for Open and
 * Undo.
 */
export const addMailFactToCalendar = defineEndpoint({
  route: "POST /api/mail/facts/calendar",
  body: z.object({
    threadId: z.string().min(1),
    /** The message the card's fact was read from. */
    messageId: z.string().min(1),
    /** The page's origin (`http://<worktree>.localhost:<port>`). */
    origin: z.string().url(),
  }),
  response: z.object({
    eventId: z.string(),
    /** The event in Google Calendar on the web. */
    htmlLink: z.string().url(),
  }),
});

/** Undo of {@link addMailFactToCalendar}: the event deleted again. */
export const removeMailFactFromCalendar = defineEndpoint({
  route: "POST /api/mail/facts/calendar/remove",
  body: z.object({ eventId: z.string().min(1) }),
});
