import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { GarminClient } from "./core/client.js";
import { compact } from "./core/compact.js";
import { addDays, InputError, isoDate, resolveRange } from "./core/dates.js";
import { GarminError } from "./core/errors.js";

export interface ToolContext {
	client: GarminClient;
	/** Today's date (YYYY-MM-DD) in the user's time zone. */
	today: () => string;
	/** Text appended to every tool result, e.g. when "today" had to fall back to UTC. */
	todayNote?: (() => string | undefined) | undefined;
}

const READ_ONLY = { readOnlyHint: true, openWorldHint: true } as const;

const rangeShape = {
	start_date: isoDate
		.optional()
		.describe(
			"First day, YYYY-MM-DD (inclusive). Defaults depend on end_date.",
		),
	end_date: isoDate
		.optional()
		.describe("Last day, YYYY-MM-DD (inclusive). Defaults to today."),
};

const NO_DATA = { no_data: "Garmin has no data for this request." };

function ok(data: unknown, includeSamples = false): CallToolResult {
	const body = compact(data, { includeSamples }) ?? NO_DATA;
	return { content: [{ type: "text", text: JSON.stringify(body) }] };
}

function fail(err: unknown): CallToolResult {
	const message =
		err instanceof InputError || err instanceof GarminError
			? err.message
			: "Unexpected error while talking to Garmin.";
	return { content: [{ type: "text", text: message }], isError: true };
}

async function runTool(
	fn: () => Promise<CallToolResult>,
	note: ToolContext["todayNote"],
): Promise<CallToolResult> {
	let result: CallToolResult;
	try {
		result = await fn();
	} catch (err) {
		result = fail(err);
	}
	const text = note?.();
	return text
		? { ...result, content: [...result.content, { type: "text", text }] }
		: result;
}

/**
 * Runs independent requests together. One failing section does not hide the others,
 * but if every section fails the first error is reported (usually a key problem).
 */
async function sections(
	parts: Record<string, () => Promise<unknown>>,
): Promise<Record<string, unknown>> {
	const names = Object.keys(parts);
	const results = await Promise.allSettled(names.map((n) => parts[n]?.()));
	if (results.every((r) => r.status === "rejected")) {
		throw (results[0] as PromiseRejectedResult).reason;
	}
	const out: Record<string, unknown> = {};
	results.forEach((r, i) => {
		const name = names[i] as string;
		out[name] =
			r.status === "fulfilled"
				? r.value
				: {
						error:
							r.reason instanceof GarminError
								? r.reason.message
								: "Unavailable.",
					};
	});
	return out;
}

const ACTIVITY_FIELDS = [
	"activityId",
	"activityName",
	"startTimeLocal",
	"distance",
	"duration",
	"movingDuration",
	"elevationGain",
	"averageSpeed",
	"calories",
	"averageHR",
	"maxHR",
	"avgPower",
	"steps",
	"aerobicTrainingEffect",
	"anaerobicTrainingEffect",
	"trainingEffectLabel",
	"activityTrainingLoad",
	"vO2MaxValue",
	"hrTimeInZone_1",
	"hrTimeInZone_2",
	"hrTimeInZone_3",
	"hrTimeInZone_4",
	"hrTimeInZone_5",
] as const;

/** Keeps the fields people usually ask about, so a list of activities stays small. */
export function briefActivity(a: unknown): Record<string, unknown> {
	const src = (a ?? {}) as Record<string, unknown>;
	const out: Record<string, unknown> = {};
	const type = src.activityType as { typeKey?: unknown } | undefined;
	if (type?.typeKey) out.type = type.typeKey;
	for (const f of ACTIVITY_FIELDS) {
		if (src[f] !== undefined && src[f] !== null) out[f] = src[f];
	}
	return out;
}

function asArray(v: unknown): unknown[] {
	return Array.isArray(v) ? v : [];
}

export function registerTools(server: McpServer, ctx: ToolContext): void {
	const { client } = ctx;
	const run = (fn: () => Promise<CallToolResult>) => runTool(fn, ctx.todayNote);

	server.registerTool(
		"garmin_get_day",
		{
			title: "Garmin: one day overview",
			description:
				"Overview of a single day: daily summary (steps, calories, heart rate, stress, Body Battery, intensity minutes), last night's sleep, HRV, and the day's activities. Start here for questions about a specific day.",
			inputSchema: {
				date: isoDate.optional().describe("YYYY-MM-DD. Defaults to today."),
			},
			annotations: READ_ONLY,
		},
		({ date }) =>
			run(async () => {
				const d = date ?? ctx.today();
				const data = await sections({
					summary: async () => {
						const r = (await client.get(
							"/usersummary-service/v2/dailysummaries",
							{
								startDate: d,
								endDate: d,
							},
						)) as { data?: unknown[] } | null;
						return r?.data?.[0] ?? null;
					},
					sleep: () =>
						client.get("/sleep-service/sleep/dailySleep", { date: d }),
					hrv: async () => {
						const r = (await client.get(`/hrv-service/hrv/${d}`)) as {
							hrvSummary?: unknown;
						} | null;
						return r?.hrvSummary ?? null;
					},
					activities: async () =>
						asArray(
							await client.get(
								"/activitylist-service/activities/search/activities",
								{
									startDate: d,
									endDate: d,
									limit: 20,
								},
							),
						).map(briefActivity),
				});
				return ok({ date: d, ...data });
			}),
	);

	server.registerTool(
		"garmin_get_daily_summaries",
		{
			title: "Garmin: daily summaries",
			description:
				"Daily wellness summaries for a date range (max 31 days): steps, distance, calories, resting/min/max heart rate, stress, Body Battery, intensity minutes, respiration, SpO2, hydration. Default: last 7 days.",
			inputSchema: rangeShape,
			annotations: READ_ONLY,
		},
		(args) =>
			run(async () => {
				const { start, end } = resolveRange(args, {
					maxDays: 31,
					today: ctx.today(),
				});
				const r = (await client.get("/usersummary-service/v2/dailysummaries", {
					startDate: start,
					endDate: end,
				})) as { data?: unknown } | null;
				return ok(r?.data);
			}),
	);

	server.registerTool(
		"garmin_get_sleep",
		{
			title: "Garmin: sleep",
			description:
				"Nightly sleep for a date range (max 31 days): duration, deep/light/REM/awake seconds, sleep scores, sleep need, average SpO2, respiration and heart rate during sleep, naps. Each night is dated by the day you woke up. Default: last 7 days.",
			inputSchema: rangeShape,
			annotations: READ_ONLY,
		},
		(args) =>
			run(async () => {
				const { start, end } = resolveRange(args, {
					maxDays: 31,
					today: ctx.today(),
				});
				return ok(
					await client.get("/sleep-service/sleep/dailySleepSummariesByDate", {
						startDate: start,
						endDate: end,
					}),
				);
			}),
	);

	server.registerTool(
		"garmin_get_hrv",
		{
			title: "Garmin: heart rate variability",
			description:
				"Overnight HRV summaries for a date range (max 31 days): last night average, 5-minute high, weekly average, baseline and status. Default: last 7 days.",
			inputSchema: rangeShape,
			annotations: READ_ONLY,
		},
		(args) =>
			run(async () => {
				const { start, end } = resolveRange(args, {
					maxDays: 31,
					today: ctx.today(),
				});
				const r = (await client.get(
					`/hrv-service/hrv/daily/${start}/${end}`,
				)) as {
					hrvSummaries?: unknown;
				} | null;
				return ok(r?.hrvSummaries);
			}),
	);

	server.registerTool(
		"garmin_get_stress",
		{
			title: "Garmin: stress",
			description:
				"Daily stress levels for a date range (max 28 days). Default: last 7 days.",
			inputSchema: rangeShape,
			annotations: READ_ONLY,
		},
		(args) =>
			run(async () => {
				const { start, end } = resolveRange(args, {
					maxDays: 28,
					today: ctx.today(),
				});
				return ok(
					await client.get(
						`/usersummary-service/stats/stress/daily/${start}/${end}`,
					),
				);
			}),
	);

	server.registerTool(
		"garmin_get_body_battery",
		{
			title: "Garmin: Body Battery",
			description:
				"Daily Body Battery reports for a date range (max 31 days): charged, drained, and events. Set include_samples for the intraday curve (much larger). Default: last 7 days.",
			inputSchema: {
				...rangeShape,
				include_samples: z
					.boolean()
					.default(false)
					.describe(
						"Include intraday values. Use only when the curve is needed.",
					),
			},
			annotations: READ_ONLY,
		},
		({ include_samples, ...range }) =>
			run(async () => {
				const { start, end } = resolveRange(range, {
					maxDays: 31,
					today: ctx.today(),
				});
				return ok(
					await client.get(
						"/wellness-service/wellness/bodyBattery/reports/daily",
						{
							startDate: start,
							endDate: end,
						},
					),
					include_samples,
				);
			}),
	);

	server.registerTool(
		"garmin_get_heart_rate",
		{
			title: "Garmin: heart rate for a day",
			description:
				"Heart rate for one day: resting, min, max, 7-day average resting. Set include_samples for the all-day readings (large).",
			inputSchema: {
				date: isoDate.optional().describe("YYYY-MM-DD. Defaults to today."),
				include_samples: z
					.boolean()
					.default(false)
					.describe("Include all-day heart rate readings. Large output."),
			},
			annotations: READ_ONLY,
		},
		({ date, include_samples }) =>
			run(async () =>
				ok(
					await client.get("/wellness-service/wellness/dailyHeartRate", {
						date: date ?? ctx.today(),
					}),
					include_samples,
				),
			),
	);

	server.registerTool(
		"garmin_search_activities",
		{
			title: "Garmin: find activities",
			description:
				"List workouts/activities, newest first, with key stats (type, distance in meters, duration in seconds, heart rate, training effect, training load, time in HR zones). Use garmin_get_activity for full detail of one activity.",
			inputSchema: {
				start_date: isoDate
					.optional()
					.describe("Earliest start date, YYYY-MM-DD."),
				end_date: isoDate.optional().describe("Latest start date, YYYY-MM-DD."),
				activity_type: z
					.string()
					.regex(
						/^[a-z_]{1,40}$/,
						"Use a Garmin type key such as running or cycling.",
					)
					.optional()
					.describe(
						"Parent type key, e.g. running, cycling, swimming, strength_training.",
					),
				query: z
					.string()
					.max(100)
					.optional()
					.describe("Text to find in activity names and descriptions."),
				limit: z.number().int().min(1).max(50).default(20),
				offset: z.number().int().min(0).max(10_000).default(0),
			},
			annotations: READ_ONLY,
		},
		({ start_date, end_date, activity_type, query, limit, offset }) =>
			run(async () => {
				if (start_date && end_date && start_date > end_date) {
					throw new InputError(
						`start_date (${start_date}) is after end_date (${end_date}).`,
					);
				}
				const list = asArray(
					await client.get(
						"/activitylist-service/activities/search/activities",
						{
							startDate: start_date,
							endDate: end_date,
							activityType: activity_type,
							search: query,
							limit,
							start: offset,
							sortOrder: "desc",
						},
					),
				);
				return ok({
					count: list.length,
					offset,
					activities: list.map(briefActivity),
				});
			}),
	);

	server.registerTool(
		"garmin_get_activity",
		{
			title: "Garmin: activity detail",
			description:
				"Full detail of one activity by ID: summary metrics (pace, power, cadence, running dynamics, training effect, temperature) and splits/laps.",
			inputSchema: {
				activity_id: z
					.number()
					.int()
					.positive()
					.describe(
						"activityId from garmin_search_activities or garmin_get_day.",
					),
			},
			annotations: READ_ONLY,
		},
		({ activity_id }) =>
			run(async () =>
				ok(await client.get(`/activity-service/activity/${activity_id}`)),
			),
	);

	server.registerTool(
		"garmin_get_weight",
		{
			title: "Garmin: weight",
			description:
				"Weight and body composition entries for a date range (max 364 days). Weights are in grams. Default: last 30 days.",
			inputSchema: rangeShape,
			annotations: READ_ONLY,
		},
		(args) =>
			run(async () => {
				const { start, end } = resolveRange(args, {
					maxDays: 364,
					defaultDays: 30,
					today: ctx.today(),
				});
				return ok(
					await client.get(`/weight-service/weight/range/${start}/${end}`),
				);
			}),
	);

	server.registerTool(
		"garmin_get_fitness_metrics",
		{
			title: "Garmin: fitness metrics",
			description:
				"Fitness indicators as of a date: VO2 max history for the previous 30 days, Fitness Age, and heart rate zones.",
			inputSchema: {
				date: isoDate.optional().describe("YYYY-MM-DD. Defaults to today."),
			},
			annotations: READ_ONLY,
		},
		({ date }) =>
			run(async () => {
				const d = date ?? ctx.today();
				return ok({
					date: d,
					...(await sections({
						vo2max: () =>
							client.get(
								`/metrics-service/metrics/maxmet/daily/${addDays(d, -29)}/${d}`,
							),
						fitnessAge: () =>
							client.get(`/fitnessage-service/fitnessage/v2/${d}`),
						heartRateZones: () =>
							client.get("/biometric-service/heartRateZones/v2"),
					})),
				});
			}),
	);

	server.registerTool(
		"garmin_get_profile",
		{
			title: "Garmin: profile settings",
			description:
				"The user's Garmin settings: measurement system (metric/imperial), time zone, locale, first day of week, and formats. Use it to present numbers in the user's preferred units.",
			inputSchema: {},
			annotations: READ_ONLY,
		},
		() =>
			run(async () =>
				ok(await client.get("/userprofile-service/userprofile/settings")),
			),
	);
}
