import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmationText, eventCancelledText, eventRescheduledText, messageText, orderConfirmationText } from "../src/utils/confirmation-message.js";
import { dualDateText, dualTimeText, ethiopianClockText, ethiopianDateText, gregorianToJDN, jdnToEthiopian, jdnToGregorian, localParts } from "../src/utils/ethiopian-calendar.js";

/** The Ethiopian calendar and clock, and the confirmation SMS text (Ethiopian first, then Gregorian 12-hour). */
const PAYLOAD = {
  first_name: "Hana",
  organization_name: "Selam Events",
  event_name: "Banking Forum",
  starts_at: "2027-03-12T06:00:00.000Z",
  timezone: "Africa/Addis_Ababa",
  code: "K7M2Q9XP",
};

test("the Ethiopian calendar matches known dates, including Pagume 6 of a leap year", () => {
  assert.equal(ethiopianDateText({ year: 2026, month: 9, day: 11 }), "Meskerem 1, 2019", "Ethiopian new year 2019");
  assert.equal(ethiopianDateText({ year: 2027, month: 3, day: 12 }), "Megabit 3, 2019");
  assert.equal(ethiopianDateText({ year: 2027, month: 9, day: 11 }), "Pagume 6, 2019", "2019 is a leap year: Pagume has 6 days");
  assert.equal(ethiopianDateText({ year: 2027, month: 9, day: 12 }), "Meskerem 1, 2020");
  for (const [year, month, day] of [[2026, 11, 25], [2028, 2, 29], [2030, 1, 7]] as const) {
    const jdn = gregorianToJDN(year, month, day);
    assert.deepEqual(jdnToGregorian(jdn), { year, month, day }, "Gregorian round trip");
    assert.ok(jdnToEthiopian(jdn).month >= 1 && jdnToEthiopian(jdn).month <= 13);
  }
});

test("the Ethiopian clock counts from 6 AM and 6 PM, with the part of the day", () => {
  assert.equal(ethiopianClockText(9, 0), "3:00 in the morning");
  assert.equal(ethiopianClockText(6, 0), "12:00 in the morning");
  assert.equal(ethiopianClockText(12, 0), "6:00 in the afternoon", "noon");
  assert.equal(ethiopianClockText(14, 0), "8:00 in the afternoon");
  assert.equal(ethiopianClockText(18, 0), "12:00 in the evening");
  assert.equal(ethiopianClockText(19, 30), "1:30 in the evening");
  assert.equal(ethiopianClockText(0, 0), "6:00 at night", "midnight");
  assert.equal(ethiopianClockText(1, 5), "7:05 at night");
});

test("the confirmation reads Ethiopian date and clock first, then Gregorian with a 12-hour time", () => {
  assert.equal(
    confirmationText(PAYLOAD),
    "Selam Events: You're registered for Banking Forum, Megabit 3, 2019 at 3:00 in the morning (Mar 12, 2027, 9:00 AM). Your code: K7M2Q9XP",
  );
  assert.doesNotMatch(confirmationText(PAYLOAD), /\b(1[3-9]|2[0-3]):\d\d\b/, "never a 24-hour time");
});

test("the event's own time zone decides the date and time, even across midnight", () => {
  assert.match(confirmationText({ ...PAYLOAD, timezone: "Europe/London" }), /Megabit 3, 2019 at 12:00 in the morning \(Mar 12, 2027, 6:00 AM\)/);
  assert.match(
    confirmationText({ ...PAYLOAD, starts_at: "2027-03-11T22:30:00.000Z" }),
    /Megabit 3, 2019 at 7:30 at night \(Mar 12, 2027, 1:30 AM\)/,
    "22:30 UTC is already the 12th in Addis Ababa",
  );
});

test("a long event name is shortened with plain dots; without a start time the date is left out", () => {
  const long = confirmationText({ ...PAYLOAD, event_name: "A".repeat(100) });
  assert.match(long, new RegExp(`for ${"A".repeat(57)}\\.\\.\\., Megabit`));
  assert.ok(!long.includes("…"), "no ellipsis character: it would switch the SMS to a costlier encoding");
  assert.equal(confirmationText({ ...PAYLOAD, starts_at: null }), "Selam Events: You're registered for Banking Forum. Your code: K7M2Q9XP");
});

// --- Phase 7 step 2 ------------------------------------------------------------------------------------

test("the order confirmation reads like bookings' receipt SMS: a line each, both calendars and clocks", () => {
  const order = {
    organization_name: "Selam Events",
    event_name: "Banking Forum",
    starts_at: "2027-03-12T06:00:00.000Z",
    timezone: "Africa/Addis_Ababa",
    ticket_count: 3,
    codes: ["K7M2Q9XP", "M2Q9XPK7", "Q9XPK7M2"],
    part: 1,
    parts: 1,
    reference: "ABCDE23456",
  };
  assert.equal(
    orderConfirmationText(order, "https://events.example/r/ABCDE23456?k=1"),
    [
      "Dear Customer,",
      "welcome to Selam Events! Your 3 tickets for Banking Forum on Fri, Mar 12, 2027 / ዓርብ, መጋቢት 3, 2019 ዓ.ም., at 09:00 AM (Morning) / 03:00 ጧት are confirmed.",
      "Order: ABCDE23456.",
      "Codes: K7M2Q9XP, M2Q9XPK7, Q9XPK7M2.",
      "Receipt: https://events.example/r/ABCDE23456?k=1",
      "Please arrive on time.",
    ].join("\n"),
  );
  // One ticket, no start time, queued before references: nothing is invented.
  assert.equal(
    orderConfirmationText({ organization_name: order.organization_name, event_name: order.event_name, timezone: order.timezone, ticket_count: 1, codes: ["K7M2Q9XP"], starts_at: null, part: 1, parts: 1 }),
    "Dear Customer,\nwelcome to Selam Events! Your ticket for Banking Forum is confirmed.\nCode: K7M2Q9XP.\nPlease arrive on time.",
  );
  const first = orderConfirmationText({ ...order, ticket_count: 12, part: 1, parts: 2 });
  assert.match(first, /^Dear Customer \(1\/2\),\nwelcome to Selam Events! Your 12 tickets/);
  assert.doesNotMatch(first, /Please arrive/, "the note closes the last message only");
  assert.equal(messageText("ORDER_CONFIRMATION", order), orderConfirmationText(order));
  assert.equal(messageText("REGISTRATION_CONFIRMATION", PAYLOAD), confirmationText(PAYLOAD));
});

test("the two clocks keep bookings' parts of the day, and the event's time zone decides the day", () => {
  assert.equal(dualTimeText(14, 30), "02:30 PM (Afternoon) / 08:30 ከሰዓት");
  assert.equal(dualTimeText(17, 0), "05:00 PM (Evening) / 11:00 ከሰዓት");
  assert.equal(dualTimeText(19, 15), "07:15 PM (Evening) / 01:15 ማታ");
  assert.equal(dualTimeText(0, 0), "12:00 AM (Night) / 06:00 ሌሊት");
  assert.equal(dualTimeText(6, 0), "06:00 AM (Morning) / 12:00 ጧት");
  assert.equal(dualDateText(localParts(new Date("2026-11-28T22:30:00.000Z"), "Africa/Addis_Ababa")), "Sun, Nov 29, 2026 / እሑድ, ኅዳር 20, 2019 ዓ.ም.");
});

test("Phase 9: the cancellation SMS names the refund due, or asks not to pay when nothing is due", () => {
  const base = { organization_name: "Selam Events", event_name: "Jazz Night", starts_at: "2027-03-12T06:00:00.000Z", timezone: "Africa/Addis_Ababa", currency: "ETB" };
  const refunded = eventCancelledText({ ...base, refund_amount: "1000.00" });
  assert.match(refunded, /^Selam Events: Jazz Night, .*\(Mar 12, 2027, 9:00 AM\), is cancelled\. A refund of 1000\.00 ETB is due to you; the organizer will send it\.$/);
  assert.match(eventCancelledText({ ...base, refund_amount: "0.00" }), /is cancelled\. Please don't pay for it\.$/);
  assert.equal(messageText("EVENT_CANCELLED", { ...base, refund_amount: "0.00" }), eventCancelledText({ ...base, refund_amount: "0.00" }));
});

test("Phase 9: the reschedule SMS gives the new start (Ethiopian first, 12-hour Gregorian), and the door time only when it differs", () => {
  const base = { organization_name: "Selam Events", event_name: "Jazz Night", starts_at: "2027-03-14T15:00:00.000Z", timezone: "Africa/Addis_Ababa" };
  const plain = eventRescheduledText({ ...base, doors_open_at: null });
  assert.match(plain, /^Selam Events: Jazz Night has moved to .*\(Mar 14, 2027, 6:00 PM\)\. Your tickets stay valid\. Can't attend\? Ask the organizer to return unused tickets\.$/);
  assert.doesNotMatch(plain, /Doors/);
  assert.match(eventRescheduledText({ ...base, doors_open_at: "2027-03-14T14:00:00.000Z" }), /Doors open .*\(5:00 PM\)\./, "the same day: only the clock");
  assert.match(eventRescheduledText({ ...base, doors_open_at: "2027-03-13T14:00:00.000Z" }), /Doors open .*\(Mar 13, 2027, 5:00 PM\)\./, "another day: the whole date");
  assert.doesNotMatch(plain, /1[3-9]:\d\d|2[0-3]:\d\d/, "never a 24-hour clock");
});
