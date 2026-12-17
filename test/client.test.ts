import { afterEach, describe, expect, it, vi } from "vitest";
import { GarminClient } from "../src/core/client.js";
import {
	fakeFetch,
	json,
	makeJwt,
	TEST_KEY,
	TOKEN_ROUTE,
	workersStrictFetch,
} from "./helpers.js";

const tokenRoute = () => new Response(makeJwt(Date.now() / 1000 + 86_400));

describe("GarminClient", () => {
	it("sends the bearer token and skips undefined query values", async () => {
		const { fetch, calls } = fakeFetch({
			[TOKEN_ROUTE]: tokenRoute,
			"/x": () => json({ ok: true }),
		});
		const client = new GarminClient({ apiKey: TEST_KEY, fetch });

		expect(await client.get("/x", { a: "1", b: undefined, c: 2 })).toEqual({
			ok: true,
		});
		const call = calls[1];
		expect(call?.url.origin).toBe("https://personal.connectapi.garmin.com");
		expect(call?.url.search).toBe("?a=1&c=2");
		expect(call?.headers.authorization).toMatch(/^Bearer /);
		expect(call?.headers.authorization).not.toContain(TEST_KEY);
	});

	it("uses the China server when asked", async () => {
		const { fetch, calls } = fakeFetch({
			[TOKEN_ROUTE]: tokenRoute,
			"/x": () => json({}),
		});
		await new GarminClient({ apiKey: TEST_KEY, region: "china", fetch }).get(
			"/x",
		);
		expect(
			calls.every(
				(c) => c.url.origin === "https://personal.connectapi.garmin.cn",
			),
		).toBe(true);
	});

	it("retries once with a new token after a 401", async () => {
		let dataCalls = 0;
		const { fetch, calls } = fakeFetch({
			[TOKEN_ROUTE]: tokenRoute,
			"/x": () =>
				++dataCalls === 1 ? new Response("", { status: 401 }) : json([1]),
		});
		const client = new GarminClient({ apiKey: TEST_KEY, fetch });

		expect(await client.get("/x")).toEqual([1]);
		expect(calls.filter((c) => c.url.pathname === TOKEN_ROUTE)).toHaveLength(2);
	});

	it("gives up after a second 401", async () => {
		const { fetch } = fakeFetch({
			[TOKEN_ROUTE]: tokenRoute,
			"/x": () => new Response("", { status: 401 }),
		});
		const client = new GarminClient({ apiKey: TEST_KEY, fetch });
		await expect(client.get("/x")).rejects.toMatchObject({
			kind: "unauthorized",
			status: 401,
		});
	});

	it.each([
		[404, "not_found"],
		[429, "rate_limited"],
		[500, "upstream"],
	])("maps HTTP %i to %s", async (status, kind) => {
		const { fetch } = fakeFetch({
			[TOKEN_ROUTE]: tokenRoute,
			"/x": () => new Response("secret body", { status }),
		});
		const err = (await new GarminClient({ apiKey: TEST_KEY, fetch })
			.get("/x")
			.catch((e: unknown) => e)) as Error;
		expect(err).toMatchObject({ kind });
		expect(err.message).not.toContain("secret body");
	});

	it("returns null for empty bodies and rejects non-JSON", async () => {
		const { fetch } = fakeFetch({
			[TOKEN_ROUTE]: tokenRoute,
			"/empty": () => new Response(null, { status: 204 }),
			"/html": () => new Response("<html>"),
		});
		const client = new GarminClient({ apiKey: TEST_KEY, fetch });
		expect(await client.get("/empty")).toBeNull();
		await expect(client.get("/html")).rejects.toMatchObject({
			kind: "invalid_response",
		});
	});
});

describe("GarminClient default fetch", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("calls the global fetch as a plain function for sign-in and data (Workers rejects method calls)", async () => {
		vi.stubGlobal(
			"fetch",
			workersStrictFetch((url) =>
				url.pathname.endsWith("/token") ? tokenRoute() : json({ ok: true }),
			),
		);
		const client = new GarminClient({ apiKey: TEST_KEY });
		expect(await client.get("/x")).toEqual({ ok: true });
	});
});
