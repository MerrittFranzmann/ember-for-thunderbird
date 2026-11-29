import { describe, expect, it } from "vitest";
import { findTimes, quickAdd } from "../src/lib/time-phrases";

const MON = new Date(2026, 10, 16, 11, 42); // Monday, November 16, 2026, 11:42 AM
const t = (d: number, h: number, m = 0, mo = 10) => new Date(2026, mo, d, h, m).getTime();
const one = (text: string, ref = MON) => findTimes(text, ref).map(({ text, start, end }) => ({ text, start, end }));

describe("times in an email", () => {
  it("reads a weekday with a range, guessing afternoons for small hours", () => {
    expect(one("I'm free Thursday from 1 to 3, or Friday morning works too.")).toEqual([
      { text: "Thursday from 1 to 3", start: t(19, 13), end: t(19, 15) },
      { text: "Friday morning", start: t(20, 9), end: t(20, 12) },
    ]);
  });
  it("reads am/pm, minutes, noon and ranges crossing noon", () => {
    expect(one("Can we do Nov 19 at 2:30pm?")).toEqual([{ text: "Nov 19 at 2:30pm", start: t(19, 14, 30), end: t(19, 15, 30) }]);
    expect(one("tomorrow at noon")).toEqual([{ text: "tomorrow at noon", start: t(17, 12), end: t(17, 13) }]);
    expect(one("Wednesday 11-1pm")).toEqual([{ text: "Wednesday 11-1pm", start: t(18, 11), end: t(18, 13) }]);
    expect(one("on 12/3 10–11:30am")).toEqual([{ text: "12/3 10–11:30am", start: t(3, 10, 0, 11), end: t(3, 11, 30, 11) }]);
    expect(one("Tue, Nov 24 9:00 AM - 10:00 AM")).toEqual([{ text: "Tue, Nov 24 9:00 AM - 10:00 AM", start: t(24, 9), end: t(24, 10) }]);
  });
  it("reads a time written before the day", () => {
    expect(one("Let's meet at 3pm on Friday.")).toEqual([{ text: "at 3pm on Friday", start: t(20, 15), end: t(20, 16) }]);
  });
  it("means the next one: a weekday today is next week's, 'next' skips this week", () => {
    expect(one("Monday at 10am")[0].start).toBe(t(23, 10));
    expect(one("next Wednesday at 10am")[0].start).toBe(t(25, 10));
    expect(one("this Wednesday at 10am")[0].start).toBe(t(18, 10));
    // A date already past this year is next year's.
    expect(one("Jan 5 at 9am")[0].start).toBe(new Date(2027, 0, 5, 9).getTime());
  });
  it("ignores numbers that aren't times, and days without a time unless asked", () => {
    expect(one("Friday 3 people are out")).toEqual([]);
    expect(one("Thanks for Monday")).toEqual([]);
    expect(findTimes("Thanks for Monday", MON, { days: true })).toMatchObject([{ text: "Monday", allDay: true, start: t(23, 0), timed: false }]);
    expect(one("Mayday at sea; sunday-ish")).toEqual([]);
  });
});

describe("times: at a range, tonight, New Year, clock changes", () => {
  it("reads a range after at", () => {
    expect(one("Saturday at 8-10pm")).toEqual([{ text: "Saturday at 8-10pm", start: t(21, 20), end: t(21, 22) }]);
    expect(one("Friday at 9:30-10:30pm")).toEqual([{ text: "Friday at 9:30-10:30pm", start: t(20, 21, 30), end: t(20, 22, 30) }]);
  });
  it("keeps a time given after tonight", () => {
    expect(one("Dinner tonight at 8pm?")).toEqual([{ text: "tonight at 8pm", start: t(16, 20), end: t(16, 21) }]);
    expect(one("Dinner tonight at 8?")).toEqual([{ text: "tonight at 8", start: t(16, 20), end: t(16, 21) }]);
    expect(one("See you tonight!")).toEqual([{ text: "tonight", start: t(16, 19), end: t(16, 21) }]);
  });
  it("reads a late-December date in an early-January email as last month's", () => {
    const jan3 = new Date(2027, 0, 3, 9);
    expect(findTimes("We met Dec 30 at 2pm", jan3)[0].start).toBe(new Date(2026, 11, 30, 14).getTime());
    expect(findTimes("Party Dec 30 at 2pm", new Date(2026, 10, 16))[0].start).toBe(new Date(2026, 11, 30, 14).getTime());
  });
  it("ends a run of days at the next midnight, even on the day the clocks change", () => {
    const [run] = findTimes("Away Oct 30 - Nov 1", new Date(2026, 9, 20), { days: true });
    expect(run.end).toBe(new Date(2026, 10, 2).getTime());
  });
});

describe("quick add", () => {
  it("takes the time and place out of the title", () => {
    expect(quickAdd("Lunch with Priya Thu 1pm at Cafe Rio", MON)).toEqual({ title: "Lunch with Priya", location: "Cafe Rio", start: t(19, 13), end: t(19, 14), allDay: false });
    expect(quickAdd("Dentist tomorrow 9-10am", MON)).toMatchObject({ title: "Dentist", start: t(17, 9), end: t(17, 10) });
  });
  it("puts a time alone today, or tomorrow once passed; a day alone is all day", () => {
    expect(quickAdd("Call Dana at 3pm", MON)).toMatchObject({ title: "Call Dana", start: t(16, 15) });
    expect(quickAdd("Standup 9am", MON)).toMatchObject({ title: "Standup", start: t(17, 9) });
    expect(quickAdd("Mom's birthday Friday", MON)).toMatchObject({ title: "Mom's birthday", allDay: true, start: t(20, 0) });
    expect(quickAdd("Think", MON)).toMatchObject({ title: "Think", start: t(16, 12), end: t(16, 13), allDay: false });
  });
  it("reads a time range before the day, with am/pm only on its end", () => {
    expect(quickAdd("Review 2-3pm Friday", MON)).toMatchObject({ title: "Review", start: t(20, 14), end: t(20, 15), allDay: false });
    expect(quickAdd("Coffee 9:30-10am", MON)).toMatchObject({ title: "Coffee", start: t(17, 9, 30), end: t(17, 10) });
    expect(quickAdd("Sync 3pm tomorrow", MON)).toMatchObject({ title: "Sync", start: t(17, 15), end: t(17, 16) });
  });
  it("reads a run of days as one all-day event", () => {
    expect(quickAdd("Team offsite Dec 10-12", MON)).toMatchObject({ title: "Team offsite", allDay: true, start: t(10, 0, 0, 11), end: t(13, 0, 0, 11) });
    expect(quickAdd("Trip Nov 30 to Dec 2", MON)).toMatchObject({ title: "Trip", allDay: true, start: t(30, 0), end: t(3, 0, 0, 11) });
    expect(quickAdd("Workshop Dec 10 2-4pm", MON)).toMatchObject({ title: "Workshop", allDay: false, start: t(10, 14, 0, 11), end: t(10, 16, 0, 11) });
  });
  it("reads how long it lasts", () => {
    expect(quickAdd("Call mom tomorrow at noon for 30 minutes", MON)).toMatchObject({ title: "Call mom", start: t(17, 12), end: t(17, 12, 30) });
    expect(quickAdd("Deep work Thu 9am for 2 hours", MON)).toMatchObject({ title: "Deep work", start: t(19, 9), end: t(19, 11) });
    expect(quickAdd("Chat with Ada at 4pm for half an hour", MON)).toMatchObject({ title: "Chat with Ada", start: t(16, 16), end: t(16, 16, 30) });
    expect(quickAdd("Plan for the launch Friday 10am", MON)).toMatchObject({ title: "Plan for the launch" });
  });
});
