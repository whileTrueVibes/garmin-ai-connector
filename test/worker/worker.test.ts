import { createExecutionContext } from "cloudflare:test";
import { env as bindings } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	createWorker,
	type Env,
	UTC_NOTE,
	warmUp,
} from "../../src/worker/app.js";
import * as entry from "../../src/worker.js";

const ORIGIN = "https://garmin.owner.workers.dev";
const REDIRECT = "https://client.example/callback";
const KEY_A = "test-key-aaaa";
const KEY_B = "test-key-bbbb";

const TOKEN_PATH =
	"/personalapitoken-service/personal-api/personal-api-key/token";
const PROFILE_PATH = "/userprofile-service/userprofile/settings";
const SUMMARY_PATH = "/usersummary-service/v2/dailysummaries";

type Worker = ReturnType<typeof createWorker>;

// Types are generated without env (`wrangler types --include-env=false`), so read the KV binding by name.
const OAUTH_KV = (bindings as Partial<Env>).OAUTH_KV;

// Never spread the real bindings: a developer's .dev.vars may hold a real key.
function makeEnv(over: Partial<Env> = {}): Env {
	if (!OAUTH_KV)
		throw new Error("OAUTH_KV binding missing from wrangler.jsonc");
	return {
		OAUTH_KV,
		GARMIN_PERSONAL_API_KEY: KEY_A,
		SESSION_EPOCH: "1",
		TIMEZONE: "",
		ALLOWED_HOSTNAME: "",
		...over,
	};
}

interface GarminCall {
	path: string;
	url: URL;
	auth: string | null;
}

/** Stand-in for Garmin: routes by path, records every call. */
function fakeGarmin(routes: Record<string, () => Response> = {}) {
	const calls: GarminCall[] = [];
	const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(
			input instanceof Request ? input.url : input.toString(),
		);
		calls.push({
			path: url.pathname,
			url,
			auth: new Headers(init?.headers).get("Authorization"),
		});
		const route = routes[url.pathname];
		if (route) return route();
		if (url.pathname === TOKEN_PATH) return new Response("garmin-access-token");
		return new Response("not found", { status: 404 });
	}) as typeof globalThis.fetch;
	return { fetch, calls };
}

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});

function send(worker: Worker, env: Env, request: Request) {
	return worker.fetch(request, env, createExecutionContext());
}

function b64url(bytes: ArrayBuffer | Uint8Array): string {
	const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	return btoa(String.fromCharCode(...arr))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
}

/** A real access token from the library: grant (as sign-in will create it) + PKCE code exchange. */
async function issueToken(
	worker: Worker,
	env: Env,
	{ origin = ORIGIN, epoch = "1" } = {},
): Promise<string> {
	const api = worker.oauthApi(origin, env);
	const client = await api.createClient({
		redirectUris: [REDIRECT],
		tokenEndpointAuthMethod: "none",
		clientName: "test client",
	});
	const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
	const challenge = b64url(
		await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
	);
	const { redirectTo } = await api.completeAuthorization({
		request: {
			responseType: "code",
			clientId: client.clientId,
			redirectUri: REDIRECT,
			scope: ["mcp"],
			state: "state-1",
			codeChallenge: challenge,
			codeChallengeMethod: "S256",
			resource: `${origin}/mcp`,
		},
		userId: "owner",
		metadata: {},
		scope: ["mcp"],
		props: { epoch },
	});
	const code = new URL(redirectTo).searchParams.get("code") ?? "";
	const res = await send(
		worker,
		env,
		new Request(`${origin}/token`, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({
				grant_type: "authorization_code",
				code,
				redirect_uri: REDIRECT,
				client_id: client.clientId,
				code_verifier: verifier,
				resource: `${origin}/mcp`,
			}),
		}),
	);
	expect(res.status).toBe(200);
	const body = (await res.json()) as { access_token: string };
	return body.access_token;
}

function mcpRequest(
	token: string | undefined,
	name = "garmin_get_profile",
	args: Record<string, unknown> = {},
	origin = ORIGIN,
): Request {
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
		Accept: "application/json, text/event-stream",
	};
	if (token !== undefined) headers.Authorization = `Bearer ${token}`;
	return new Request(`${origin}/mcp`, {
		method: "POST",
		headers,
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: { name, arguments: args },
		}),
	});
}

interface ToolResult {
	isError: boolean;
	texts: string[];
}

/** Reads a tools/call reply sent either as JSON or as one SSE message. */
async function toolResult(res: Response): Promise<ToolResult> {
	expect(res.status).toBe(200);
	const raw = await res.text();
	const data = raw.trimStart().startsWith("{")
		? raw
		: (raw
				.split("\n")
				.find((l) => l.startsWith("data:"))
				?.slice(5) ?? "");
	const msg = JSON.parse(data) as {
		result: { isError?: boolean; content: { text: string }[] };
	};
	return {
		isError: msg.result.isError === true,
		texts: msg.result.content.map((c) => c.text),
	};
}

async function callTool(
	worker: Worker,
	env: Env,
	name = "garmin_get_profile",
	args: Record<string, unknown> = {},
): Promise<ToolResult> {
	const token = await issueToken(worker, env);
	return toolResult(await send(worker, env, mcpRequest(token, name, args)));
}

function expectUnauthorized(res: Response) {
	expect(res.status).toBe(401);
	expect(res.headers.get("WWW-Authenticate")).toMatch(/^Bearer /);
	expect(res.headers.get("WWW-Authenticate")).toContain(
		`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
	);
}

describe("AC-01, AC-10: /mcp rejects requests without a valid token", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("AC-01 no token → 401 with WWW-Authenticate pointing to resource_metadata, no Garmin call", async () => {
		const garmin = fakeGarmin();
		const worker = createWorker({ fetch: garmin.fetch });
		expectUnauthorized(await send(worker, makeEnv(), mcpRequest(undefined)));
		expect(garmin.calls).toHaveLength(0);
	});

	it("AC-10 forged token → 401, no Garmin call", async () => {
		const garmin = fakeGarmin();
		const worker = createWorker({ fetch: garmin.fetch });
		const forged = "owner:grant:not-a-real-token-0123456789";
		expectUnauthorized(await send(worker, makeEnv(), mcpRequest(forged)));
		expect(garmin.calls).toHaveLength(0);
	});

	it("AC-10 expired token → 401, no Garmin call", async () => {
		const garmin = fakeGarmin();
		const worker = createWorker({ fetch: garmin.fetch });
		const env = makeEnv();
		const token = await issueToken(worker, env);
		// Access tokens live 1 hour: move the clock past that.
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(Date.now() + 3_601_000);
		expectUnauthorized(await send(worker, env, mcpRequest(token)));
		expect(garmin.calls).toHaveLength(0);
	});

	it("AC-10 token issued for another resource (another server URL) → 401, no Garmin call", async () => {
		const garmin = fakeGarmin();
		const worker = createWorker({ fetch: garmin.fetch });
		const env = makeEnv();
		const other = await issueToken(worker, env, {
			origin: "https://garmin.someone-else.workers.dev",
		});
		expectUnauthorized(await send(worker, env, mcpRequest(other)));
		expect(garmin.calls).toHaveLength(0);
	});
});

describe("AC-11: SESSION_EPOCH signs every connection out", () => {
	it("token from an older epoch → 401 invalid_token, no Garmin call", async () => {
		const garmin = fakeGarmin();
		const worker = createWorker({ fetch: garmin.fetch });
		const token = await issueToken(worker, makeEnv(), { epoch: "1" });
		const res = await send(
			worker,
			makeEnv({ SESSION_EPOCH: "2" }),
			mcpRequest(token),
		);
		expectUnauthorized(res);
		expect(res.headers.get("WWW-Authenticate")).toContain(
			'error="invalid_token"',
		);
		expect(garmin.calls).toHaveLength(0);
	});

	it("SESSION_EPOCH not set → 401 (fails closed), no Garmin call", async () => {
		const garmin = fakeGarmin();
		const worker = createWorker({ fetch: garmin.fetch });
		const token = await issueToken(worker, makeEnv());
		const res = await send(
			worker,
			makeEnv({ SESSION_EPOCH: undefined }),
			mcpRequest(token),
		);
		expectUnauthorized(res);
		expect(garmin.calls).toHaveLength(0);
	});
});

describe("valid token calls the tools", () => {
	it("garmin_get_profile returns Garmin data", async () => {
		const garmin = fakeGarmin({
			[PROFILE_PATH]: () => json({ measurementSystem: "metric" }),
		});
		const worker = createWorker({ fetch: garmin.fetch });
		const r = await callTool(worker, makeEnv());
		expect(r.isError).toBe(false);
		expect(JSON.parse(r.texts[0] as string)).toEqual({
			measurementSystem: "metric",
		});
	});
});

describe("allowed hostnames", () => {
	it("a host outside workers.dev and ALLOWED_HOSTNAME → 404, even for OAuth metadata", async () => {
		const worker = createWorker({ fetch: fakeGarmin().fetch });
		const res = await send(
			worker,
			makeEnv(),
			new Request(
				"https://evil.example.com/.well-known/oauth-protected-resource/mcp",
			),
		);
		expect(res.status).toBe(404);
	});

	it("plain http on a public host → 404, not a crash (OAuthProvider refuses non-loopback http)", async () => {
		const worker = createWorker({ fetch: fakeGarmin().fetch });
		for (const url of [
			"http://garmin.example.workers.dev/mcp",
			"http://garmin.example.workers.dev/.well-known/oauth-authorization-server",
			"http://garmin.example.com/authorize",
		]) {
			const res = await send(
				worker,
				makeEnv({ ALLOWED_HOSTNAME: "garmin.example.com" }),
				new Request(url, { method: "POST" }),
			);
			expect(res.status, url).toBe(404);
		}
	});

	it("plain http on localhost still works for wrangler dev", async () => {
		const worker = createWorker({ fetch: fakeGarmin().fetch });
		const res = await send(
			worker,
			makeEnv(),
			new Request(
				"http://localhost:8787/.well-known/oauth-protected-resource/mcp",
			),
		);
		expect(res.status).toBe(200);
	});

	it("ALLOWED_HOSTNAME adds a custom domain, and metadata names that domain", async () => {
		const worker = createWorker({ fetch: fakeGarmin().fetch });
		const res = await send(
			worker,
			makeEnv({ ALLOWED_HOSTNAME: "garmin.example.com" }),
			new Request(
				"https://garmin.example.com/.well-known/oauth-protected-resource/mcp",
			),
		);
		expect(res.status).toBe(200);
		const body = (await res.json()) as { resource: string };
		expect(body.resource).toBe("https://garmin.example.com/mcp");
	});
});

describe("AC-03, AC-13, AC-14: Garmin key handling", () => {
	it("AC-03 no key set → the .mcpb message, isError", async () => {
		const worker = createWorker({ fetch: fakeGarmin().fetch });
		const r = await callTool(
			worker,
			makeEnv({ GARMIN_PERSONAL_API_KEY: undefined }),
		);
		expect(r.isError).toBe(true);
		expect(r.texts[0]).toMatch(/^No Garmin Personal API key is configured\./);
	});

	it("AC-13 Garmin rejects the key → the .mcpb message, isError", async () => {
		const worker = createWorker({
			fetch: fakeGarmin({
				[TOKEN_PATH]: () => new Response("", { status: 401 }),
			}).fetch,
		});
		const r = await callTool(worker, makeEnv());
		expect(r.isError).toBe(true);
		expect(r.texts[0]).toMatch(/^Garmin rejected the Personal API key/);
	});

	it("AC-14 a new key in env is used on the next call without redeploying", async () => {
		const garmin = fakeGarmin({ [PROFILE_PATH]: () => json({ a: 1 }) });
		const worker = createWorker({ fetch: garmin.fetch });
		await callTool(worker, makeEnv({ GARMIN_PERSONAL_API_KEY: KEY_A }));
		await callTool(worker, makeEnv({ GARMIN_PERSONAL_API_KEY: KEY_B }));
		const exchanges = garmin.calls
			.filter((c) => c.path === TOKEN_PATH)
			.map((c) => c.auth);
		expect(exchanges).toContain(`ApiKey ${KEY_A}`);
		expect(exchanges.at(-1)).toBe(`ApiKey ${KEY_B}`);
	});
});

describe("AC-19, AC-20: today follows the owner's time zone", () => {
	// 23:30 UTC on 1 Dec = 06:30 on 2 Dec in Bangkok.
	const now = () => new Date("2026-12-01T23:30:00Z");

	async function todayUsed(
		profile: () => Response,
		env: Env,
	): Promise<{ date: string | null; texts: string[] }> {
		const garmin = fakeGarmin({
			[PROFILE_PATH]: profile,
			[SUMMARY_PATH]: () => json({ data: [] }),
		});
		const worker = createWorker({ fetch: garmin.fetch, now });
		const r = await callTool(worker, env, "garmin_get_daily_summaries", {});
		const call = garmin.calls.filter((c) => c.path === SUMMARY_PATH).at(-1);
		return {
			date: call?.url.searchParams.get("endDate") ?? null,
			texts: r.texts,
		};
	}

	it("AC-19 uses the profile time zone (Asia/Bangkok) → day 2, no UTC note", async () => {
		const r = await todayUsed(
			() => json({ userData: { timeZone: "Asia/Bangkok" } }),
			makeEnv({ TIMEZONE: "America/New_York" }),
		);
		expect(r.date).toBe("2026-12-02");
		expect(r.texts).not.toContain(UTC_NOTE);
	});

	it("AC-19 reads the top-level timeZone of the real Garmin settings shape", async () => {
		// Shape confirmed with a real key in task 005 (other fields trimmed).
		const r = await todayUsed(
			() =>
				json({
					preferredLocale: "en",
					measurementSystem: "metric",
					firstDayOfWeek: { dayId: 3, dayName: "monday" },
					timeZone: "Asia/Bangkok",
				}),
			makeEnv({ TIMEZONE: "" }),
		);
		expect(r.date).toBe("2026-12-02");
		expect(r.texts).not.toContain(UTC_NOTE);
	});

	it("AC-20 profile unreadable → falls back to TIMEZONE", async () => {
		const r = await todayUsed(
			() => new Response("", { status: 500 }),
			makeEnv({ TIMEZONE: "Asia/Bangkok" }),
		);
		expect(r.date).toBe("2026-12-02");
		expect(r.texts).not.toContain(UTC_NOTE);
	});

	it("AC-20 profile has no valid time zone and TIMEZONE is empty → UTC with a note", async () => {
		const r = await todayUsed(
			() => json({ userData: { timeZone: "Not/AZone" } }),
			makeEnv({ TIMEZONE: "" }),
		);
		expect(r.date).toBe("2026-12-01");
		expect(r.texts.at(-1)).toBe(UTC_NOTE);
	});
});

describe("time zone lookup is cached per isolate", () => {
	it("reads the profile once on success, retries a failure only after 5 minutes or a new key", async () => {
		let ok = false;
		let clock = new Date("2026-12-01T10:00:00Z").getTime();
		const garmin = fakeGarmin({
			[PROFILE_PATH]: () =>
				ok
					? json({ userData: { timeZone: "Asia/Bangkok" } })
					: new Response("", { status: 500 }),
			[SUMMARY_PATH]: () => json({ data: [] }),
		});
		const worker = createWorker({
			fetch: garmin.fetch,
			now: () => new Date(clock),
		});
		const profileCalls = () =>
			garmin.calls.filter((c) => c.path === PROFILE_PATH).length;
		const summaries = (env = makeEnv()) =>
			callTool(worker, env, "garmin_get_daily_summaries", {});

		await summaries();
		await summaries();
		expect(profileCalls()).toBe(1); // failure not retried within 5 minutes

		ok = true;
		clock += 5 * 60 * 1000 + 1;
		await summaries();
		await summaries();
		expect(profileCalls()).toBe(2); // retried once, then the success is kept

		await summaries(makeEnv({ GARMIN_PERSONAL_API_KEY: KEY_B }));
		expect(profileCalls()).toBe(3); // a new key reads the profile again
	});
});

describe("entry module", () => {
	it("exports only the default handler (workerd rejects other named exports)", () => {
		expect(Object.keys(entry)).toEqual(["default"]);
	});
});

describe("task 007b: warmUp runs the one-time startup work at module load", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("makes no network call and does not throw", () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch");
		expect(() => warmUp()).not.toThrow();
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it("leaves later requests using the real key and profile time zone (AC-14, AC-19)", async () => {
		warmUp();
		const garmin = fakeGarmin({
			[PROFILE_PATH]: () => json({ timeZone: "Asia/Bangkok" }),
			[SUMMARY_PATH]: () => json({ data: [] }),
		});
		const worker = createWorker({
			fetch: garmin.fetch,
			// 23:30 UTC on 1 Dec = 06:30 on 2 Dec in Bangkok.
			now: () => new Date("2026-12-01T23:30:00Z"),
		});
		const r = await callTool(worker, makeEnv(), "garmin_get_daily_summaries");
		expect(r.isError).toBe(false);
		const summary = garmin.calls.filter((c) => c.path === SUMMARY_PATH).at(-1);
		expect(summary?.url.searchParams.get("endDate")).toBe("2026-12-02");
		const exchanges = garmin.calls
			.filter((c) => c.path === TOKEN_PATH)
			.map((c) => c.auth);
		expect(exchanges.length).toBeGreaterThan(0);
		expect(new Set(exchanges)).toEqual(new Set([`ApiKey ${KEY_A}`]));
	});
});
