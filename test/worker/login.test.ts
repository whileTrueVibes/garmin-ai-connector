import { createExecutionContext } from "cloudflare:test";
import { env as bindings } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorker, type Env } from "../../src/worker/app.js";

const ORIGIN = "https://garmin.owner.workers.dev";
const REDIRECT = "https://client.example/callback";
// Test values only: never a real password or key.
const PASSWORD = "test-owner-password-0123456789";
const KEY = "test-garmin-key-secret-value";
const PROFILE_PATH = "/userprofile-service/userprofile/settings";

type Worker = ReturnType<typeof createWorker>;

// Types are generated without env (`wrangler types --include-env=false`), so read bindings by name.
const { OAUTH_KV, LOGIN_LIMITER } = bindings as Partial<Env>;

// Never spread the real bindings: a developer's .dev.vars may hold real secrets.
function makeEnv(over: Partial<Env> = {}): Env {
	if (!OAUTH_KV || !LOGIN_LIMITER)
		throw new Error("OAUTH_KV or LOGIN_LIMITER binding missing");
	return {
		OAUTH_KV,
		LOGIN_LIMITER,
		GARMIN_PERSONAL_API_KEY: KEY,
		OWNER_PASSWORD: PASSWORD,
		SESSION_EPOCH: "1",
		TIMEZONE: "",
		ALLOWED_HOSTNAME: "",
		...over,
	};
}

/** Stand-in for Garmin: token exchange and the profile. */
const fakeGarmin = (async (input: RequestInfo | URL) => {
	const url = new URL(input instanceof Request ? input.url : input.toString());
	if (url.pathname === PROFILE_PATH)
		return new Response(JSON.stringify({ userData: { timeZone: "UTC" } }), {
			headers: { "content-type": "application/json" },
		});
	return new Response("garmin-access-token");
}) as typeof fetch;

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

interface Flow {
	authorizeUrl: string;
	clientId: string;
	verifier: string;
}

/** Registers a client the way DCR does and builds its /authorize URL with PKCE. */
async function startFlow(
	worker: Worker,
	env: Env,
	clientName = "Test AI",
): Promise<Flow> {
	const client = await worker.oauthApi(ORIGIN, env).createClient({
		redirectUris: [REDIRECT],
		tokenEndpointAuthMethod: "none",
		clientName,
	});
	const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
	const challenge = b64url(
		await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
	);
	const q = new URLSearchParams({
		response_type: "code",
		client_id: client.clientId,
		redirect_uri: REDIRECT,
		scope: "mcp",
		state: "state-1",
		code_challenge: challenge,
		code_challenge_method: "S256",
		resource: `${ORIGIN}/mcp`,
	});
	return {
		authorizeUrl: `${ORIGIN}/authorize?${q}`,
		clientId: client.clientId,
		verifier,
	};
}

interface Page {
	res: Response;
	html: string;
	handle: string;
	cookie: string;
}

async function openPage(worker: Worker, env: Env, flow: Flow): Promise<Page> {
	const res = await send(worker, env, new Request(flow.authorizeUrl));
	const html = await res.text();
	const handle = /name="handle" value="([^"]*)"/.exec(html)?.[1] ?? "";
	const cookie = res.headers
		.getSetCookie()
		.map((c) => c.split(";")[0])
		.join("; ");
	return { res, html, handle, cookie };
}

function post(
	flow: Flow,
	fields: Record<string, string>,
	{ cookie = "", ip = "203.0.113.1" } = {},
): Request {
	return new Request(flow.authorizeUrl, {
		method: "POST",
		headers: {
			"Content-Type": "application/x-www-form-urlencoded",
			"CF-Connecting-IP": ip,
			...(cookie ? { Cookie: cookie } : {}),
		},
		body: new URLSearchParams(fields),
	});
}

/** A fresh IP per test: the rate limiter keeps counting across tests in this file. */
const newIp = () => `ip-${crypto.randomUUID()}`;

async function signIn(
	worker: Worker,
	env: Env,
	flow: Flow,
	page: Page,
	password: string,
	ip = newIp(),
): Promise<Response> {
	return send(
		worker,
		env,
		post(
			flow,
			{ handle: page.handle, password, decision: "approve" },
			{ cookie: page.cookie, ip },
		),
	);
}

function expectNoCode(res: Response) {
	const location = res.headers.get("Location") ?? "";
	expect(location).not.toContain("code=");
}

async function exchange(worker: Worker, env: Env, flow: Flow, code: string) {
	const res = await send(
		worker,
		env,
		new Request(`${ORIGIN}/token`, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({
				grant_type: "authorization_code",
				code,
				redirect_uri: REDIRECT,
				client_id: flow.clientId,
				code_verifier: flow.verifier,
				resource: `${ORIGIN}/mcp`,
			}),
		}),
	);
	expect(res.status).toBe(200);
	return ((await res.json()) as { access_token: string }).access_token;
}

function callProfile(token: string): Request {
	return new Request(`${ORIGIN}/mcp`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
			Authorization: `Bearer ${token}`,
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: { name: "garmin_get_profile", arguments: {} },
		}),
	});
}

describe("sign-in page", () => {
	it("GET /authorize shows the client, where access goes, and a password form", async () => {
		const worker = createWorker({ fetch: fakeGarmin });
		const env = makeEnv();
		const page = await openPage(worker, env, await startFlow(worker, env));
		expect(page.res.status).toBe(200);
		expect(page.res.headers.get("Content-Type")).toMatch(/^text\/html/);
		expect(page.res.headers.get("X-Frame-Options")).toBe("DENY");
		expect(page.res.headers.get("Cache-Control")).toBe("no-store");
		expect(page.html).toContain("Test AI");
		expect(page.html).toContain("client.example");
		expect(page.html).toContain('type="password"');
		expect(page.handle).not.toBe("");
	});

	it("AC-04 correct password → 302 to the registered redirect with a code that works on /mcp", async () => {
		const worker = createWorker({ fetch: fakeGarmin });
		const env = makeEnv();
		const flow = await startFlow(worker, env);
		const page = await openPage(worker, env, flow);
		const res = await signIn(worker, env, flow, page, PASSWORD);
		expect(res.status).toBe(302);
		const location = new URL(res.headers.get("Location") ?? "");
		expect(`${location.origin}${location.pathname}`).toBe(REDIRECT);
		expect(location.searchParams.get("state")).toBe("state-1");
		const code = location.searchParams.get("code") ?? "";
		expect(code).not.toBe("");

		// The grant carries the current SESSION_EPOCH, so the token passes the epoch check (AC-11).
		const token = await exchange(worker, env, flow, code);
		const mcp = await send(worker, env, callProfile(token));
		expect(mcp.status).toBe(200);
	});

	it("deny → 302 back to the client with error=access_denied and no code", async () => {
		const worker = createWorker({ fetch: fakeGarmin });
		const env = makeEnv();
		const flow = await startFlow(worker, env);
		const page = await openPage(worker, env, flow);
		const res = await send(
			worker,
			env,
			post(
				flow,
				{ handle: page.handle, decision: "deny" },
				{ cookie: page.cookie },
			),
		);
		expect(res.status).toBe(302);
		const location = new URL(res.headers.get("Location") ?? "");
		expect(`${location.origin}${location.pathname}`).toBe(REDIRECT);
		expect(location.searchParams.get("error")).toBe("access_denied");
		expectNoCode(res);
	});
});

describe("AC-08: wrong password", () => {
	it("shows the neutral message, no code, and the same page still accepts the right password", async () => {
		const worker = createWorker({ fetch: fakeGarmin });
		const env = makeEnv();
		const flow = await startFlow(worker, env);
		const page = await openPage(worker, env, flow);
		const ip = newIp();

		const wrong = await signIn(worker, env, flow, page, "not-the-password", ip);
		expect(wrong.status).toBe(200);
		expectNoCode(wrong);
		const html = await wrong.text();
		expect(html).toContain("รหัสผ่านไม่ถูกต้อง");
		expect(html).toContain('type="password"');
		expect(html).not.toContain("not-the-password");
		expect(wrong.headers.get("X-Frame-Options")).toBe("DENY");

		const right = await signIn(worker, env, flow, page, PASSWORD, ip);
		expect(right.status).toBe(302);
		expect(right.headers.get("Location")).toContain("code=");
	});

	it("a correct password without this browser's consent cookie (CSRF) gets no code", async () => {
		const worker = createWorker({ fetch: fakeGarmin });
		const env = makeEnv();
		const flow = await startFlow(worker, env);
		const page = await openPage(worker, env, flow);
		const res = await signIn(
			worker,
			env,
			flow,
			{ ...page, cookie: "" },
			PASSWORD,
		);
		expect(res.status).toBe(400);
		expectNoCode(res);
	});
});

describe("AC-02: incomplete setup issues no code", () => {
	const cases: [string, Partial<Env>, string][] = [
		["OWNER_PASSWORD not set", { OWNER_PASSWORD: undefined }, "OWNER_PASSWORD"],
		[
			"OWNER_PASSWORD shorter than 16 characters",
			{ OWNER_PASSWORD: "short-15-chars!" },
			"OWNER_PASSWORD",
		],
		["SESSION_EPOCH not set", { SESSION_EPOCH: undefined }, "SESSION_EPOCH"],
		[
			"LOGIN_LIMITER binding missing",
			{ LOGIN_LIMITER: undefined },
			"LOGIN_LIMITER",
		],
	];

	for (const [name, over, missing] of cases) {
		it(`${name} → setup page naming ${missing}, no form, and POST gets no code`, async () => {
			const worker = createWorker({ fetch: fakeGarmin });
			const flow = await startFlow(worker, makeEnv());
			// A page opened while the setup was complete, posted after it broke.
			const page = await openPage(worker, makeEnv(), flow);
			const env = makeEnv(over);

			const get = await send(worker, env, new Request(flow.authorizeUrl));
			const html = await get.text();
			expect(get.status).toBe(503);
			expect(html).toContain(missing);
			expect(html).not.toContain("<form");
			if (over.OWNER_PASSWORD) expect(html).not.toContain(over.OWNER_PASSWORD);

			const res = await signIn(
				worker,
				env,
				flow,
				page,
				over.OWNER_PASSWORD ?? PASSWORD,
			);
			expect(res.status).toBe(503);
			expectNoCode(res);
		});
	}
});

describe("AC-09: rate limit", () => {
	it("the 6th attempt within 60 seconds from one IP → 429 without checking the password", async () => {
		const worker = createWorker({ fetch: fakeGarmin });
		const env = makeEnv();
		const flow = await startFlow(worker, env);
		const page = await openPage(worker, env, flow);
		const ip = newIp();

		for (let i = 0; i < 5; i++) {
			const res = await signIn(worker, env, flow, page, `wrong-${i}`, ip);
			expect(res.status).toBe(200);
		}
		const sixth = await signIn(worker, env, flow, page, PASSWORD, ip);
		expect(sixth.status).toBe(429);
		expectNoCode(sixth);

		// Another IP is not blocked.
		const other = await signIn(worker, env, flow, page, PASSWORD, newIp());
		expect(other.status).toBe(302);
	});
});

describe("malformed sign-in form", () => {
	const bad: [string, Record<string, string>][] = [
		["no handle", { password: PASSWORD, decision: "approve" }],
		[
			"unknown decision",
			{ handle: "x", password: PASSWORD, decision: "maybe" },
		],
		[
			"password too long",
			{ handle: "x", password: "a".repeat(2000), decision: "approve" },
		],
	];
	for (const [name, fields] of bad) {
		it(`${name} → 400, no code`, async () => {
			const worker = createWorker({ fetch: fakeGarmin });
			const env = makeEnv();
			const flow = await startFlow(worker, env);
			const page = await openPage(worker, env, flow);
			const res = await send(
				worker,
				env,
				post(flow, fields, { cookie: page.cookie, ip: newIp() }),
			);
			expect(res.status).toBe(400);
			expectNoCode(res);
		});
	}

	it("other methods on /authorize → 405", async () => {
		const worker = createWorker({ fetch: fakeGarmin });
		const res = await send(
			worker,
			makeEnv(),
			new Request(`${ORIGIN}/authorize`, { method: "PUT" }),
		);
		expect(res.status).toBe(405);
	});

	it("other paths outside OAuth stay 404", async () => {
		const worker = createWorker({ fetch: fakeGarmin });
		const res = await send(worker, makeEnv(), new Request(`${ORIGIN}/admin`));
		expect(res.status).toBe(404);
	});
});

describe("security headers on HTML pages", () => {
	it("sign-in, setup and error pages block scripts, framing and MIME sniffing", async () => {
		const worker = createWorker({ fetch: fakeGarmin });
		const env = makeEnv();
		const flow = await startFlow(worker, env);
		const pages = [
			(await openPage(worker, env, flow)).res,
			await send(
				worker,
				makeEnv({ OWNER_PASSWORD: undefined }),
				new Request(flow.authorizeUrl),
			),
			await send(worker, env, new Request(`${ORIGIN}/authorize`)),
		];
		for (const res of pages) {
			const csp = res.headers.get("Content-Security-Policy") ?? "";
			expect(csp).toContain("default-src 'none'");
			expect(csp).toContain("base-uri 'none'");
			expect(csp).toContain("frame-ancestors 'none'");
			// form-action would block the redirect back to the AI app after sign-in.
			expect(csp).not.toContain("form-action");
			expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
			expect(res.headers.get("Cache-Control")).toBe("no-store");
		}
	});
});

describe("open redirect: only registered redirect URIs", () => {
	const EVIL = "https://evil.example/steal";

	it("an unregistered redirect_uri → 400 page, never a redirect there, and POST gets no code", async () => {
		const worker = createWorker({ fetch: fakeGarmin });
		const env = makeEnv();
		const flow = await startFlow(worker, env);
		const url = new URL(flow.authorizeUrl);
		url.searchParams.set("redirect_uri", EVIL);
		const evilFlow = { ...flow, authorizeUrl: url.toString() };

		const get = await send(worker, env, new Request(evilFlow.authorizeUrl));
		expect(get.status).toBe(400);
		expect(get.headers.get("Location")).toBeNull();
		expect(await get.text()).not.toContain('name="password"');

		const res = await send(
			worker,
			env,
			post(
				evilFlow,
				{ handle: "x", password: PASSWORD, decision: "approve" },
				{ ip: newIp() },
			),
		);
		expect(res.headers.get("Location") ?? "").not.toContain("evil.example");
		expectNoCode(res);
	});
});

describe("XSS: client-supplied names are escaped", () => {
	it("a clientName with <script> is rendered as text", async () => {
		const worker = createWorker({ fetch: fakeGarmin });
		const env = makeEnv();
		const flow = await startFlow(worker, env, '<script>alert("x")</script>');
		const page = await openPage(worker, env, flow);
		expect(page.res.status).toBe(200);
		expect(page.html).not.toContain("<script>");
		expect(page.html).toContain("&#60;script&#62;");
	});
});

describe("sign-in events are logged (ASVS 16.3.1)", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("wrong password, rate limited and approved each log one event, without the IP", async () => {
		const events: unknown[] = [];
		for (const level of ["log", "info", "warn", "error", "debug"] as const) {
			vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
				for (const a of args) {
					if (typeof a === "string" && a.includes('"auth.sign_in"'))
						events.push(JSON.parse(a));
				}
			});
		}
		const worker = createWorker({ fetch: fakeGarmin });
		const env = makeEnv();
		const flow = await startFlow(worker, env);
		const page = await openPage(worker, env, flow);
		const ip = newIp();
		for (let i = 0; i < 5; i++) {
			await signIn(worker, env, flow, page, `wrong-${i}`, ip);
		}
		await signIn(worker, env, flow, page, PASSWORD, ip);
		await signIn(worker, env, flow, page, PASSWORD, newIp());

		expect(events).toEqual([
			...Array.from({ length: 5 }, () => ({
				event: "auth.sign_in",
				outcome: "wrong_password",
			})),
			{ event: "auth.sign_in", outcome: "rate_limited" },
			{ event: "auth.sign_in", outcome: "approved" },
		]);
		expect(JSON.stringify(events)).not.toContain(ip);
	});
});

describe("AC-12: console never sees secrets", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("password, Garmin key, code and token stay out of console.* during sign-in and a tool call", async () => {
		const logged: unknown[] = [];
		for (const level of ["log", "info", "warn", "error", "debug"] as const) {
			vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
				logged.push(...args);
			});
		}
		const worker = createWorker({ fetch: fakeGarmin });
		const env = makeEnv();
		const flow = await startFlow(worker, env);
		const page = await openPage(worker, env, flow);
		const ip = newIp();
		await signIn(worker, env, flow, page, "wrong-password-attempt", ip);
		const ok = await signIn(worker, env, flow, page, PASSWORD, ip);
		const code =
			new URL(ok.headers.get("Location") ?? "").searchParams.get("code") ?? "";
		const token = await exchange(worker, env, flow, code);
		await send(worker, env, callProfile(token));

		const text = logged
			.map((v) =>
				typeof v === "string" ? v : (JSON.stringify(v) ?? String(v)),
			)
			.join("\n");
		for (const secret of [
			PASSWORD,
			"wrong-password-attempt",
			KEY,
			code,
			token,
		]) {
			expect(secret).not.toBe("");
			expect(text).not.toContain(secret);
		}
	});
});
