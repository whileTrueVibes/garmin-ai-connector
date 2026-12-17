import { afterEach, describe, expect, it, vi } from "vitest";
import { GarminError, keyRejectedError } from "../src/core/errors.js";
import { jwtExpiryMs, TokenManager } from "../src/core/token.js";
import {
	fakeFetch,
	makeJwt,
	TEST_KEY,
	TOKEN_ROUTE,
	workersStrictFetch,
} from "./helpers.js";

const BASE = "https://personal.connectapi.garmin.com";
const HOUR = 60 * 60 * 1000;

describe("TokenManager", () => {
	it("exchanges the key with an ApiKey header and caches the token", async () => {
		let now = 1_000_000_000_000;
		const jwt = makeJwt(now / 1000 + 24 * 3600);
		const { fetch, calls } = fakeFetch({
			[TOKEN_ROUTE]: () => new Response(`${jwt}\n`),
		});
		const tm = new TokenManager({
			baseUrl: BASE,
			apiKey: TEST_KEY,
			fetch,
			now: () => now,
		});

		expect(await tm.getToken()).toBe(jwt);
		now += 20 * HOUR;
		expect(await tm.getToken()).toBe(jwt);

		expect(calls).toHaveLength(1);
		expect(calls[0]?.method).toBe("POST");
		expect(calls[0]?.headers.authorization).toBe(`ApiKey ${TEST_KEY}`);
	});

	it("renews when less than one hour of lifetime remains", async () => {
		let now = 1_000_000_000_000;
		const { fetch, calls } = fakeFetch({
			[TOKEN_ROUTE]: () => new Response(makeJwt(now / 1000 + 24 * 3600)),
		});
		const tm = new TokenManager({
			baseUrl: BASE,
			apiKey: TEST_KEY,
			fetch,
			now: () => now,
		});

		await tm.getToken();
		now += 23.5 * HOUR;
		await tm.getToken();
		expect(calls).toHaveLength(2);
	});

	it("shares one exchange between concurrent callers", async () => {
		const { fetch, calls } = fakeFetch({
			[TOKEN_ROUTE]: () => new Response(makeJwt(Date.now() / 1000 + 86_400)),
		});
		const tm = new TokenManager({ baseUrl: BASE, apiKey: TEST_KEY, fetch });
		await Promise.all([tm.getToken(), tm.getToken(), tm.getToken()]);
		expect(calls).toHaveLength(1);
	});

	it.each([400, 401, 403])(
		"reports a rejected key on HTTP %i without leaking it",
		async (status) => {
			const { fetch } = fakeFetch({
				[TOKEN_ROUTE]: () => new Response("nope", { status }),
			});
			const tm = new TokenManager({ baseUrl: BASE, apiKey: TEST_KEY, fetch });

			const err = await tm.getToken().catch((e: unknown) => e);
			expect(err).toBeInstanceOf(GarminError);
			expect((err as GarminError).kind).toBe("key_rejected");
			expect((err as GarminError).message).toContain("personalApiToken");
			expect((err as GarminError).message).not.toContain(TEST_KEY);
		},
	);

	it("reports a missing key without calling Garmin", async () => {
		const { fetch, calls } = fakeFetch({});
		const tm = new TokenManager({ baseUrl: BASE, apiKey: "  ", fetch });
		await expect(tm.getToken()).rejects.toMatchObject({ kind: "missing_key" });
		expect(calls).toHaveLength(0);
	});

	it("reports network failures as GarminError", async () => {
		const fetch = (async () => {
			throw new TypeError("fetch failed");
		}) as unknown as typeof globalThis.fetch;
		const tm = new TokenManager({ baseUrl: BASE, apiKey: TEST_KEY, fetch });
		await expect(tm.getToken()).rejects.toMatchObject({ kind: "network" });
	});

	it("falls back to a short lifetime when the token has no readable expiry", async () => {
		let now = 1_000_000_000_000;
		const { fetch, calls } = fakeFetch({
			[TOKEN_ROUTE]: () => new Response("opaque-token"),
		});
		const tm = new TokenManager({
			baseUrl: BASE,
			apiKey: TEST_KEY,
			fetch,
			now: () => now,
		});
		await tm.getToken();
		now += 1;
		await tm.getToken();
		expect(calls).toHaveLength(2);
	});
});

describe("TokenManager default fetch", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("calls the global fetch as a plain function (Workers rejects method calls)", async () => {
		const jwt = makeJwt(Date.now() / 1000 + 86_400);
		vi.stubGlobal(
			"fetch",
			workersStrictFetch(() => new Response(jwt)),
		);
		const tm = new TokenManager({ baseUrl: BASE, apiKey: TEST_KEY });
		expect(await tm.getToken()).toBe(jwt);
	});
});

describe("jwtExpiryMs", () => {
	it("reads exp in milliseconds", () => {
		expect(jwtExpiryMs(makeJwt(1_700_000_000))).toBe(1_700_000_000_000);
	});
	it("returns undefined for malformed tokens", () => {
		expect(jwtExpiryMs("abc")).toBeUndefined();
		expect(jwtExpiryMs("a.%%%.c")).toBeUndefined();
	});
});

describe("key error messages", () => {
	it("AC-13: a rejected key message says where to update the key for .mcpb and self-host", () => {
		const { message } = keyRejectedError(401);
		expect(message).toMatch(/extension settings \(Claude Desktop\)/);
		expect(message).toMatch(
			/GARMIN_PERSONAL_API_KEY secret \(self-hosted server\)/,
		);
	});
});
