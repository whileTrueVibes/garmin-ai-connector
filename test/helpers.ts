import type { FetchFn } from "../src/core/token.js";

export const TEST_KEY = "test-personal-api-key-0000";

export function makeJwt(expSeconds: number): string {
	const b64 = (o: object) =>
		Buffer.from(JSON.stringify(o)).toString("base64url");
	return `${b64({ alg: "none" })}.${b64({ exp: expSeconds })}.sig`;
}

export interface Call {
	url: URL;
	method: string;
	headers: Record<string, string>;
}

type Handler = (url: URL, call: Call) => Response | Promise<Response>;

/** A fetch stand-in that routes by pathname and records every call. */
export function fakeFetch(routes: Record<string, Handler>): {
	fetch: FetchFn;
	calls: Call[];
} {
	const calls: Call[] = [];
	const fetchFn = (async (
		input: string | URL | Request,
		init?: RequestInit,
	) => {
		const url = new URL(
			input instanceof Request ? input.url : input.toString(),
		);
		const call: Call = {
			url,
			method: init?.method ?? "GET",
			headers: Object.fromEntries(new Headers(init?.headers).entries()),
		};
		calls.push(call);
		const handler = routes[url.pathname];
		if (!handler) return new Response("not found", { status: 404 });
		return handler(url, call);
	}) as FetchFn;
	return { fetch: fetchFn, calls };
}

export function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

export const TOKEN_ROUTE =
	"/personalapitoken-service/personal-api/personal-api-key/token";
