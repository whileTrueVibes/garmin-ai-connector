import {
	type CallToolResult,
	InMemoryTransport,
	type JSONRPCMessage,
	type McpServer,
	type Tool,
} from "@modelcontextprotocol/server";
import type { FetchFn } from "../src/core/token.js";

/**
 * A minimal MCP client over an in-memory pipe. SDK v2 ships the client in a
 * separate package; the tests only need initialize, tools/list and tools/call,
 * so they speak JSON-RPC directly instead of adding that dependency.
 */
export async function connectRpcClient(server: McpServer) {
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	const pending = new Map<number, (m: JSONRPCMessage) => void>();
	clientSide.onmessage = (m) => {
		if ("id" in m && typeof m.id === "number") pending.get(m.id)?.(m);
	};
	await server.connect(serverSide);
	await clientSide.start();

	let nextId = 0;
	const request = async <T>(
		method: string,
		params?: Record<string, unknown>,
	): Promise<T> => {
		const id = ++nextId;
		const reply = new Promise<JSONRPCMessage>((resolve) =>
			pending.set(id, resolve),
		);
		await clientSide.send({ jsonrpc: "2.0", id, method, params });
		const m = await reply;
		pending.delete(id);
		if ("error" in m) throw new Error(`${method} failed: ${m.error.message}`);
		if (!("result" in m)) throw new Error(`${method}: no result`);
		return m.result as T;
	};

	await request("initialize", {
		protocolVersion: "2025-06-18",
		capabilities: {},
		clientInfo: { name: "test", version: "0" },
	});
	await clientSide.send({
		jsonrpc: "2.0",
		method: "notifications/initialized",
	});

	return {
		listTools: () => request<{ tools: Tool[] }>("tools/list"),
		callTool: (params: { name: string; arguments: Record<string, unknown> }) =>
			request<CallToolResult>("tools/call", params),
	};
}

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

/**
 * A global `fetch` that, like the Workers runtime, throws "Illegal invocation" when called
 * as a method of another object (e.g. `this.fetchFn(...)`). Node's fetch does not check this.
 */
export function workersStrictFetch(route: (url: URL) => Response): FetchFn {
	return function strictFetch(this: unknown, input, _init) {
		if (this !== undefined && this !== globalThis) {
			throw new TypeError("Illegal invocation");
		}
		const url = new URL(
			input instanceof Request ? input.url : input.toString(),
		);
		return Promise.resolve(route(url));
	} as FetchFn;
}
