// Task 006: every door of the Worker. Only the OAuth flow's own endpoints are public;
// /mcp (and anything under it) needs a token, and every other path must not exist.
import { createExecutionContext } from "cloudflare:test";
import { env as bindings } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createWorker, type Env } from "../../src/worker/app.js";

const ORIGIN = "https://garmin.owner.workers.dev";
const KEY = "test-garmin-key-secret-value";

const { OAUTH_KV, LOGIN_LIMITER } = bindings as Partial<Env>;

// Never spread the real bindings: a developer's .dev.vars may hold real secrets.
function makeEnv(): Env {
	if (!OAUTH_KV || !LOGIN_LIMITER)
		throw new Error("OAUTH_KV or LOGIN_LIMITER binding missing");
	return {
		OAUTH_KV,
		LOGIN_LIMITER,
		GARMIN_PERSONAL_API_KEY: KEY,
		OWNER_PASSWORD: "test-owner-password-0123456789",
		SESSION_EPOCH: "1",
		TIMEZONE: "",
		ALLOWED_HOSTNAME: "",
	};
}

/** Paths anyone may call: the OAuth flow itself (AGENTS.md, spec "สิทธิ์"). */
const PUBLIC = new Set([
	"/.well-known/oauth-authorization-server",
	"/.well-known/oauth-protected-resource",
	"/.well-known/oauth-protected-resource/mcp",
	"/authorize",
	"/token",
	"/register",
]);

/** Common and tempting paths an attacker would try, plus /mcp look-alikes. */
const PROBES = [
	"/",
	"/mcp",
	"/mcp/",
	"/mcp/tools",
	"/mcp/sse",
	"/MCP",
	"/Mcp",
	"/mcp.json",
	"/mcpx",
	"//mcp",
	"/%6Dcp",
	"/mcp%2F..",
	"/sse",
	"/messages",
	"/api",
	"/api/mcp",
	"/admin",
	"/debug",
	"/health",
	"/status",
	"/metrics",
	"/env",
	"/config",
	"/login",
	"/logout",
	"/callback",
	"/revoke",
	"/userinfo",
	"/.env",
	"/.dev.vars",
	"/wrangler.jsonc",
	"/package.json",
	"/favicon.ico",
	"/robots.txt",
	"/.well-known/openid-configuration",
	"/.well-known/oauth-protected-resource/other",
	"/authorize/extra",
	"/token/extra",
	"/register/extra",
	...PUBLIC,
];

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

const isMcp = (path: string) => path === "/mcp" || path.startsWith("/mcp/");

/** Garmin stand-in that records calls: no probe may reach it. */
function fakeGarmin() {
	const calls: string[] = [];
	const fetch = (async (input: RequestInfo | URL) => {
		calls.push(input instanceof Request ? input.url : input.toString());
		return new Response("garmin-access-token");
	}) as typeof globalThis.fetch;
	return { fetch, calls };
}

function probe(path: string, method: string, headers: HeadersInit = {}) {
	const hasBody = method !== "GET" && method !== "HEAD";
	return new Request(`${ORIGIN}${path}`, {
		method,
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
			...headers,
		},
		...(hasBody
			? {
					body: JSON.stringify({
						jsonrpc: "2.0",
						id: 1,
						method: "tools/call",
						params: { name: "garmin_get_profile", arguments: {} },
					}),
				}
			: {}),
	});
}

describe("task 006: gate scan of every path and method", () => {
	it("AC-10 /mcp and its sub-paths need a token; every other non-public path is 404 (empty CORS preflight allowed); nothing reaches Garmin", async () => {
		const garmin = fakeGarmin();
		const worker = createWorker({ fetch: garmin.fetch });
		const env = makeEnv();
		const wrong: string[] = [];

		for (const path of PROBES) {
			if (PUBLIC.has(path)) continue;
			expect(new URL(`${ORIGIN}${path}`).pathname).toBe(path);
			for (const method of METHODS) {
				const res = await worker.fetch(
					probe(path, method),
					env,
					createExecutionContext(),
				);
				const body = await res.text();
				let ok: boolean;
				if (method === "OPTIONS") {
					// The OAuth library answers CORS preflight for its own path prefixes: empty, no data.
					ok = (res.status === 204 && body === "") || res.status === 404;
				} else if (isMcp(path)) {
					ok =
						res.status === 401 &&
						/^Bearer /.test(res.headers.get("WWW-Authenticate") ?? "");
				} else {
					ok = res.status === 404;
				}
				if (!ok) wrong.push(`${method} ${path} → ${res.status}`);
			}
		}

		expect(wrong).toEqual([]);
		expect(garmin.calls).toEqual([]);
	});

	it("public OAuth endpoints never reach Garmin and never answer with tool data", async () => {
		const garmin = fakeGarmin();
		const worker = createWorker({ fetch: garmin.fetch });
		const env = makeEnv();
		for (const path of PUBLIC) {
			for (const method of METHODS) {
				const res = await worker.fetch(
					probe(path, method),
					env,
					createExecutionContext(),
				);
				const body = await res.text();
				expect(body, `${method} ${path}`).not.toContain('"jsonrpc"');
				expect(body, `${method} ${path}`).not.toContain(KEY);
			}
		}
		expect(garmin.calls).toEqual([]);
	});

	it("a client registered through DCR still gets 401 on /mcp without a token from sign-in", async () => {
		const garmin = fakeGarmin();
		const worker = createWorker({ fetch: garmin.fetch });
		const env = makeEnv();
		const reg = await worker.fetch(
			new Request(`${ORIGIN}/register`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					client_name: "stranger",
					redirect_uris: ["https://stranger.example/callback"],
					token_endpoint_auth_method: "client_secret_basic",
				}),
			}),
			env,
			createExecutionContext(),
		);
		expect(reg.status).toBe(201);
		const client = (await reg.json()) as {
			client_id: string;
			client_secret: string;
		};

		for (const credential of [
			client.client_id,
			client.client_secret,
			`${client.client_id}:${client.client_secret}`,
		]) {
			const res = await worker.fetch(
				probe("/mcp", "POST", { Authorization: `Bearer ${credential}` }),
				env,
				createExecutionContext(),
			);
			expect(res.status).toBe(401);
		}
		expect(garmin.calls).toEqual([]);
	});
});
