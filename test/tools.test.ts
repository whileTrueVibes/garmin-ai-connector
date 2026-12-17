import { describe, expect, it } from "vitest";
import { GarminClient } from "../src/core/client.js";
import { createServer } from "../src/server.js";
import {
	connectRpcClient,
	fakeFetch,
	json,
	makeJwt,
	TEST_KEY,
	TOKEN_ROUTE,
} from "./helpers.js";

const TODAY = "2026-12-16";

async function connect(
	routes: Parameters<typeof fakeFetch>[0],
	apiKey = TEST_KEY,
) {
	const { fetch, calls } = fakeFetch({
		[TOKEN_ROUTE]: () => new Response(makeJwt(Date.now() / 1000 + 86_400)),
		...routes,
	});
	const server = createServer(new GarminClient({ apiKey, fetch }), () => TODAY);
	const client = await connectRpcClient(server);
	const call = async (name: string, args: Record<string, unknown> = {}) => {
		const r = await client.callTool({ name, arguments: args });
		const text = (r.content as { type: string; text: string }[])[0]?.text ?? "";
		return { isError: r.isError === true, text };
	};
	return { client, call, calls };
}

describe("tools", () => {
	it("exposes 12 read-only tools", async () => {
		const { client } = await connect({});
		const { tools } = await client.listTools();
		expect(tools).toHaveLength(12);
		for (const t of tools) {
			expect(t.name).toMatch(/^garmin_/);
			expect(t.annotations?.readOnlyHint).toBe(true);
		}
	});

	it("garmin_get_sleep uses the default 7-day range and compacts output", async () => {
		const { call, calls } = await connect({
			"/sleep-service/sleep/dailySleepSummariesByDate": () =>
				json([
					{
						calendarDate: TODAY,
						sleepTimeSeconds: 27000,
						userProfilePK: 9,
						userNote: null,
					},
				]),
		});
		const r = await call("garmin_get_sleep");
		expect(r.isError).toBe(false);
		expect(JSON.parse(r.text)).toEqual([
			{ calendarDate: TODAY, sleepTimeSeconds: 27000 },
		]);
		const url = calls.at(-1)?.url;
		expect(url?.searchParams.get("startDate")).toBe("2026-12-10");
		expect(url?.searchParams.get("endDate")).toBe(TODAY);
	});

	it("rejects ranges over the tool's maximum before calling Garmin", async () => {
		const { call, calls } = await connect({});
		const r = await call("garmin_get_stress", {
			start_date: "2026-10-01",
			end_date: TODAY,
		});
		expect(r.isError).toBe(true);
		expect(r.text).toMatch(/at most 28 days/);
		expect(calls).toHaveLength(0);
	});

	it("rejects malformed dates through the input schema", async () => {
		const { call, calls } = await connect({});
		const r = await call("garmin_get_hrv", {
			start_date: "2026-12-01/../../x",
		});
		expect(r.isError).toBe(true);
		expect(calls).toHaveLength(0);
	});

	it("garmin_search_activities returns brief activities", async () => {
		const { call, calls } = await connect({
			"/activitylist-service/activities/search/activities": () =>
				json([
					{
						activityId: 7,
						activityName: "Morning Run",
						activityType: { typeKey: "running" },
						distance: 5000,
						ownerFullName: "X",
						startLatitude: 13.7,
						maxAvgPower_1: 300,
					},
				]),
		});
		const r = await call("garmin_search_activities", {
			activity_type: "running",
			limit: 5,
		});
		expect(JSON.parse(r.text)).toEqual({
			count: 1,
			offset: 0,
			activities: [
				{
					type: "running",
					activityId: 7,
					activityName: "Morning Run",
					distance: 5000,
				},
			],
		});
		const url = calls.at(-1)?.url;
		expect(url?.searchParams.get("activityType")).toBe("running");
		expect(url?.searchParams.get("limit")).toBe("5");
	});

	it("garmin_get_day keeps working when one section fails", async () => {
		const { call } = await connect({
			"/usersummary-service/v2/dailysummaries": () =>
				json({ data: [{ calendarDate: TODAY, movement: { steps: 9000 } }] }),
			"/sleep-service/sleep/dailySleep": () =>
				new Response("", { status: 500 }),
			[`/hrv-service/hrv/${TODAY}`]: () =>
				json({ hrvSummary: { lastNightAvg: 48 }, hrvReadings: [{ x: 1 }] }),
			"/activitylist-service/activities/search/activities": () => json([]),
		});
		const r = await call("garmin_get_day");
		expect(r.isError).toBe(false);
		const body = JSON.parse(r.text);
		expect(body.summary.movement.steps).toBe(9000);
		expect(body.hrv).toEqual({ lastNightAvg: 48 });
		expect(body.sleep.error).toMatch(/HTTP 500/);
	});

	it("reports a missing key as a tool error", async () => {
		const { call } = await connect({}, "");
		const r = await call("garmin_get_profile");
		expect(r.isError).toBe(true);
		expect(r.text).toMatch(/No Garmin Personal API key/);
	});

	it("AC-03: the missing-key message says where to set the key for .mcpb and self-host", async () => {
		const { call } = await connect({}, "");
		const r = await call("garmin_get_profile");
		expect(r.text).toMatch(/extension settings \(Claude Desktop\)/);
		expect(r.text).toMatch(
			/GARMIN_PERSONAL_API_KEY secret \(self-hosted server\)/,
		);
	});

	it("reports no data when Garmin returns nothing", async () => {
		const { call } = await connect({
			"/userprofile-service/userprofile/settings": () =>
				new Response(null, { status: 204 }),
		});
		const r = await call("garmin_get_profile");
		expect(JSON.parse(r.text)).toHaveProperty("no_data");
	});
});

describe("AC-20: tells the model when today is computed in UTC", () => {
	const NOTE = "Note: dates default to UTC.";

	async function texts(todayNote?: () => string | undefined) {
		const { fetch } = fakeFetch({
			[TOKEN_ROUTE]: () => new Response(makeJwt(Date.now() / 1000 + 86_400)),
			"/userprofile-service/userprofile/settings": () => json({ a: 1 }),
		});
		const server = createServer(
			new GarminClient({ apiKey: TEST_KEY, fetch }),
			() => TODAY,
			todayNote,
		);
		const client = await connectRpcClient(server);
		const r = await client.callTool({
			name: "garmin_get_profile",
			arguments: {},
		});
		return (r.content as { type: string; text: string }[]).map((c) => c.text);
	}

	it("appends the note as a second text block when one is given", async () => {
		const out = await texts(() => NOTE);
		expect(out).toHaveLength(2);
		expect(JSON.parse(out[0] as string)).toEqual({ a: 1 });
		expect(out[1]).toBe(NOTE);
	});

	it("adds nothing when there is no note (the .mcpb case)", async () => {
		expect(await texts()).toHaveLength(1);
		expect(await texts(() => undefined)).toHaveLength(1);
	});
});
