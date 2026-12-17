import { describe, expect, it } from "vitest";
import { compact } from "../src/core/compact.js";
import {
	addDays,
	InputError,
	isValidIsoDate,
	isValidTimeZone,
	localToday,
	resolveRange,
	todayIn,
} from "../src/core/dates.js";

describe("AC-19: today in a given time zone", () => {
	const lateOnDay1Utc = new Date("2026-12-01T23:30:00Z");

	it("23:30 UTC on day 1 is day 2 in Asia/Bangkok", () => {
		expect(todayIn("Asia/Bangkok", lateOnDay1Utc)).toBe("2026-12-02");
	});

	it("is still day 1 in UTC and in time zones behind UTC", () => {
		expect(todayIn("UTC", lateOnDay1Utc)).toBe("2026-12-01");
		expect(todayIn("America/New_York", lateOnDay1Utc)).toBe("2026-12-01");
	});

	it("accepts IANA names and rejects anything else", () => {
		expect(isValidTimeZone("Asia/Bangkok")).toBe(true);
		expect(isValidTimeZone("UTC")).toBe(true);
		expect(isValidTimeZone("Mars/Olympus")).toBe(false);
		expect(isValidTimeZone("")).toBe(false);
	});
});

describe("dates", () => {
	it("validates real calendar dates only", () => {
		expect(isValidIsoDate("2026-02-28")).toBe(true);
		expect(isValidIsoDate("2024-02-29")).toBe(true);
		expect(isValidIsoDate("2026-02-30")).toBe(false);
		expect(isValidIsoDate("2026-2-3")).toBe(false);
		expect(isValidIsoDate("2026-02-03/../x")).toBe(false);
	});

	it("adds days across month and year boundaries", () => {
		expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
		expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
	});

	it("formats today in local time", () => {
		expect(localToday(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
	});

	const today = "2026-12-16";
	it.each([
		[{}, { start: "2026-12-10", end: "2026-12-16" }],
		[{ start_date: "2026-12-01" }, { start: "2026-12-01", end: "2026-12-16" }],
		[{ end_date: "2026-11-30" }, { start: "2026-11-24", end: "2026-11-30" }],
		[
			{ start_date: "2026-11-01", end_date: "2026-11-01" },
			{ start: "2026-11-01", end: "2026-11-01" },
		],
	])("resolves %j", (input, expected) => {
		expect(resolveRange(input, { maxDays: 31, today })).toEqual(expected);
	});

	it("rejects reversed and too-long ranges", () => {
		expect(() =>
			resolveRange(
				{ start_date: "2026-12-02", end_date: "2026-12-01" },
				{ maxDays: 31, today },
			),
		).toThrow(InputError);
		expect(() =>
			resolveRange(
				{ start_date: "2026-11-01", end_date: "2026-12-01" },
				{ maxDays: 28, today },
			),
		).toThrow(/at most 28 days/);
		expect(
			resolveRange(
				{ start_date: "2026-11-04", end_date: "2026-12-01" },
				{ maxDays: 28, today },
			),
		).toEqual({ start: "2026-11-04", end: "2026-12-01" });
	});

	it("never defaults to more days than the maximum", () => {
		expect(resolveRange({}, { maxDays: 3, defaultDays: 30, today })).toEqual({
			start: "2026-12-14",
			end: "2026-12-16",
		});
	});
});

describe("compact", () => {
	it("drops empties, identifiers, location and other people", () => {
		const out = compact({
			activityId: 1,
			distance: 0,
			isPR: false,
			ownerFullName: "Somchai",
			userProfilePK: 42,
			startLatitude: 13.7,
			activityLikeFullNames: ["A"],
			description: null,
			name: "",
			nested: { uuid: "x", keep: 1, empty: {} },
			list: [null, { a: null }],
		});
		expect(out).toEqual({
			activityId: 1,
			distance: 0,
			isPR: false,
			nested: { keep: 1 },
		});
	});

	it("drops sample arrays unless requested", () => {
		const day = { restingHeartRate: 55, heartRateValues: [[1, 60]] };
		expect(compact(day)).toEqual({ restingHeartRate: 55 });
		expect(compact(day, { includeSamples: true })).toEqual(day);
	});
});
