// The sign-in page at /authorize: the owner's password approves an AI app's OAuth request.
import {
	AuthorizationError,
	CimdFetchError,
	type ConsentDescription,
	type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import { z } from "zod";

export interface LoginEnv {
	OWNER_PASSWORD?: string | undefined;
	SESSION_EPOCH?: string | undefined;
	LOGIN_LIMITER?: RateLimit | undefined;
}

export const MIN_PASSWORD_LENGTH = 16;

const LoginForm = z.object({
	handle: z.string().min(1).max(512),
	decision: z.enum(["approve", "deny"]),
	password: z.string().max(1024).optional(),
});

/** What is missing from the setup, by name only: never the values. */
function missingSettings(env: LoginEnv): string[] {
	const missing: string[] = [];
	if ((env.OWNER_PASSWORD ?? "").length < MIN_PASSWORD_LENGTH) {
		missing.push(
			`OWNER_PASSWORD (อย่างน้อย ${MIN_PASSWORD_LENGTH} ตัวอักษร / at least ${MIN_PASSWORD_LENGTH} characters)`,
		);
	}
	if (!env.SESSION_EPOCH) missing.push("SESSION_EPOCH");
	if (!env.LOGIN_LIMITER) {
		missing.push("LOGIN_LIMITER (rate limit binding in wrangler.jsonc)");
	}
	return missing;
}

/** Compares SHA-256 digests (always 32 bytes) in constant time. */
async function passwordMatches(given: string, expected: string) {
	const enc = new TextEncoder();
	const [a, b] = await Promise.all([
		crypto.subtle.digest("SHA-256", enc.encode(given)),
		crypto.subtle.digest("SHA-256", enc.encode(expected)),
	]);
	return crypto.subtle.timingSafeEqual(a, b);
}

const escapeHtml = (v: string) =>
	v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const STYLE = `body{font:16px/1.5 system-ui,sans-serif;max-width:28rem;margin:2rem auto;padding:0 1rem;color:#1a1a1a}
h1{font-size:1.25rem;margin:0 0 1rem}
.en{display:block;color:#555;font-size:.875rem;font-weight:400}
label{display:block;margin:1rem 0 .25rem;font-weight:600}
input{width:100%;box-sizing:border-box;padding:.625rem;font:inherit;border:1px solid #888;border-radius:6px}
.actions{display:flex;gap:.75rem;margin-top:1rem}
button{flex:1;padding:.625rem;font:inherit;border-radius:6px;border:1px solid #1a1a1a;background:#fff;cursor:pointer}
button[value=approve]{background:#1a1a1a;color:#fff}
button:focus-visible,input:focus-visible{outline:3px solid #2563eb;outline-offset:2px}
.alert{padding:.75rem;border-radius:6px;background:#fdecec;color:#8a1111}
.warn{padding:.75rem;border-radius:6px;background:#fff4d6}`;

function html(
	title: string,
	body: string,
	status: number,
	extra?: Headers,
): Response {
	const headers = new Headers(extra);
	headers.set("Content-Type", "text/html; charset=utf-8");
	headers.set("Cache-Control", "no-store");
	// No scripts at all; no form-action, which would block the redirect back to the AI app.
	headers.set(
		"Content-Security-Policy",
		"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
	);
	headers.set("X-Content-Type-Options", "nosniff");
	headers.set("X-Frame-Options", "DENY");
	headers.set("Referrer-Policy", "no-referrer");
	return new Response(
		`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${STYLE}</style><main>${body}</main></html>`,
		{ status, headers },
	);
}

function consentPage(
	d: ConsentDescription,
	handle: string,
	error?: string,
	extra?: Headers,
): Response {
	const name = escapeHtml(d.clientName);
	const host = escapeHtml(d.redirectHost);
	const publisher = d.clientDomain
		? `<p>เผยแพร่โดย <strong>${escapeHtml(d.clientDomain)}</strong> <span class="en">Published by ${escapeHtml(d.clientDomain)}</span></p>`
		: `<p>แอปนี้ลงทะเบียนตัวเอง ชื่อจึงยังไม่ได้รับการยืนยัน <span class="en">This app registered itself; its name is not verified.</span></p>`;
	// The page must show where tokens go; a loopback host also gets a warning.
	const destination = d.redirectIsLoopback
		? `<p class="warn">สิทธิ์จะถูกส่งไปที่โปรแกรมบนเครื่องนี้ (<strong>${host}</strong>) อนุญาตเฉพาะเมื่อคุณเปิดโปรแกรมนั้นเอง <span class="en">Access goes to an app on this computer (${host}). Allow only if you started it.</span></p>`
		: `<p>สิทธิ์จะถูกส่งไปที่ <strong>${host}</strong> <span class="en">Access goes to ${host}</span></p>`;
	const alert = error ? `<p class="alert" role="alert">${error}</p>` : "";
	return html(
		"เข้าสู่ระบบ · Sign in",
		`<h1>อนุญาตให้ ${name} อ่านข้อมูล Garmin ของคุณ? <span class="en">Allow ${name} to read your Garmin data?</span></h1>
${publisher}
${destination}${alert}
<form method="post">
<input type="hidden" name="handle" value="${escapeHtml(handle)}">
<label for="password">รหัสผ่านเจ้าของ server <span class="en">Server owner password</span></label>
<input id="password" type="password" name="password" autocomplete="current-password" required autofocus>
<div class="actions"><button type="submit" name="decision" value="approve">อนุญาต · Allow</button>
<button type="submit" name="decision" value="deny" formnovalidate>ปฏิเสธ · Deny</button></div>
</form>`,
		200,
		extra,
	);
}

function setupPage(missing: string[]): Response {
	const items = missing.map((m) => `<li>${escapeHtml(m)}</li>`).join("");
	return html(
		"ยังตั้งค่าไม่ครบ · Setup incomplete",
		`<h1>ยังตั้งค่าไม่ครบ <span class="en">Setup incomplete</span></h1>
<p>server นี้ยังเข้าสู่ระบบไม่ได้ เพราะยังไม่ได้ตั้งค่าต่อไปนี้ ดูขั้นตอนใน README <span class="en">Sign-in is off until these are set. See the README.</span></p>
<ul>${items}</ul>`,
		503,
	);
}

function errorPage(status: number, message: string): Response {
	return html(
		"ทำต่อไม่ได้ · Cannot continue",
		`<h1>ทำต่อไม่ได้ <span class="en">Cannot continue</span></h1><p>${escapeHtml(message)}</p>`,
		status,
	);
}

/** One JSON line per password attempt, for Workers logs. Never the password, IP or any token. */
function logSignIn(outcome: "wrong_password" | "rate_limited" | "approved") {
	const line = JSON.stringify({ event: "auth.sign_in", outcome });
	if (outcome === "approved") console.log(line);
	else console.warn(line);
}

const WRONG_PASSWORD =
	'รหัสผ่านไม่ถูกต้อง <span class="en">Incorrect password</span>';

async function handleLogin(
	request: Request,
	env: LoginEnv,
	oauth: OAuthHelpers,
): Promise<Response> {
	if (request.method !== "GET" && request.method !== "POST") {
		return new Response("Method not allowed", {
			status: 405,
			headers: { Allow: "GET, POST" },
		});
	}
	const missing = missingSettings(env);
	const password = env.OWNER_PASSWORD;
	const epoch = env.SESSION_EPOCH;
	const limiter = env.LOGIN_LIMITER;
	if (missing.length > 0 || !password || !epoch || !limiter) {
		return setupPage(missing);
	}

	if (request.method === "GET") {
		const authRequest = await oauth.parseAuthRequest(request);
		const details = await oauth.describeConsent(authRequest);
		const consent = await oauth.beginConsent(authRequest);
		return consentPage(details, consent.handle, undefined, consent.headers);
	}

	let fields: Record<string, unknown>;
	try {
		fields = Object.fromEntries(await request.formData());
	} catch {
		return errorPage(400, "Invalid request.");
	}
	const form = LoginForm.safeParse(fields);
	if (!form.success) return errorPage(400, "Invalid request.");
	const { handle, decision } = form.data;

	if (decision === "deny") {
		const denied = await oauth.denyConsent(request, handle);
		return new Response(null, { status: 302, headers: denied.headers });
	}

	// Count every attempt before looking at the password, so a blocked IP learns nothing (AC-09).
	const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
	if (!(await limiter.limit({ key: ip })).success) {
		logSignIn("rate_limited");
		const res = errorPage(
			429,
			"ลองหลายครั้งเกินไป รอ 1 นาทีแล้วลองใหม่ / Too many attempts. Wait a minute and try again.",
		);
		res.headers.set("Retry-After", "60");
		return res;
	}

	if (!(await passwordMatches(form.data.password ?? "", password))) {
		logSignIn("wrong_password");
		// The handle is not consumed, so the same page can try again.
		const details = await oauth.describeConsent(
			await oauth.parseAuthRequest(request),
		);
		return consentPage(details, handle, WRONG_PASSWORD);
	}

	const approved = await oauth.approveConsent(request, handle, {
		scope: ["mcp"],
	});
	const { redirectTo } = await oauth.completeAuthorization({
		request: approved.request,
		userId: "owner",
		metadata: {},
		scope: approved.request.scope,
		props: { epoch },
	});
	logSignIn("approved");
	approved.headers.set("Location", redirectTo);
	return new Response(null, { status: 302, headers: approved.headers });
}

/** /authorize, with OAuth errors turned into a safe redirect or a local page. */
export async function login(
	request: Request,
	env: LoginEnv,
	oauth: OAuthHelpers,
): Promise<Response> {
	try {
		return await handleLogin(request, env, oauth);
	} catch (error) {
		// Set only when the library validated the redirect URI, so it is never an open redirect.
		if (error instanceof AuthorizationError && error.redirectTo) {
			return Response.redirect(error.redirectTo, 302);
		}
		if (error instanceof AuthorizationError) {
			return errorPage(400, error.description);
		}
		if (error instanceof CimdFetchError) {
			return errorPage(400, "This app could not be verified.");
		}
		throw error;
	}
}
