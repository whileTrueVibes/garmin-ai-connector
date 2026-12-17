import { z } from "zod";

/** A bad tool argument. The message is shown to the model so it can correct the call. */
export class InputError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InputError";
	}
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function toUtcMs(date: string): number {
	const [y, m, d] = date.split("-").map(Number) as [number, number, number];
	return Date.UTC(y, m - 1, d);
}

function fromUtcMs(ms: number): string {
	return new Date(ms).toISOString().slice(0, 10);
}

export function isValidIsoDate(value: string): boolean {
	if (!ISO_DATE.test(value)) return false;
	return fromUtcMs(toUtcMs(value)) === value;
}

export const isoDate = z
	.string()
	.refine(isValidIsoDate, "Use a real calendar date in YYYY-MM-DD format.");

export function addDays(date: string, days: number): string {
	return fromUtcMs(toUtcMs(date) + days * DAY_MS);
}

/** Inclusive number of days from start to end. */
export function daySpan(start: string, end: string): number {
	return Math.round((toUtcMs(end) - toUtcMs(start)) / DAY_MS) + 1;
}

/** Today's date in the machine's local time zone (the user's own computer). */
export function localToday(now: Date = new Date()): string {
	const y = now.getFullYear();
	const m = String(now.getMonth() + 1).padStart(2, "0");
	const d = String(now.getDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

export function isValidTimeZone(timeZone: string): boolean {
	if (!timeZone) return false;
	try {
		new Intl.DateTimeFormat("en-US", { timeZone });
		return true;
	} catch {
		return false;
	}
}

/** Today's date (YYYY-MM-DD) in an IANA time zone, for runtimes whose clock is UTC (Workers). */
export function todayIn(timeZone: string, now: Date = new Date()): string {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).formatToParts(now);
	const part = (type: string) => parts.find((p) => p.type === type)?.value;
	return `${part("year")}-${part("month")}-${part("day")}`;
}

export interface DateRange {
	start: string;
	end: string;
}

/**
 * Resolves optional start/end into an inclusive range.
 * - neither: the `defaultDays` days ending today
 * - only start: start..today
 * - only end: the `defaultDays` days ending on end
 */
export function resolveRange(
	input: { start_date?: string | undefined; end_date?: string | undefined },
	opts: { maxDays: number; defaultDays?: number; today: string },
): DateRange {
	const defaultDays = Math.min(opts.defaultDays ?? 7, opts.maxDays);
	let { start_date: start, end_date: end } = input;

	if (!start && !end) {
		end = opts.today;
		start = addDays(end, -(defaultDays - 1));
	} else if (start && !end) {
		end = opts.today;
	} else if (!start && end) {
		start = addDays(end, -(defaultDays - 1));
	}
	// Both are set from here on.
	const range = { start: start as string, end: end as string };

	if (toUtcMs(range.start) > toUtcMs(range.end)) {
		throw new InputError(
			`start_date (${range.start}) is after end_date (${range.end}).`,
		);
	}
	const span = daySpan(range.start, range.end);
	if (span > opts.maxDays) {
		throw new InputError(
			`The range ${range.start}..${range.end} is ${span} days; this tool allows at most ${opts.maxDays} days per call. Split it into smaller ranges.`,
		);
	}
	return range;
}
