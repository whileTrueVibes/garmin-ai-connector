import { GarminError, httpError } from "./errors.js";
import { type FetchFn, REQUEST_TIMEOUT_MS, TokenManager } from "./token.js";

export const BASE_URLS = {
	global: "https://personal.connectapi.garmin.com",
	china: "https://personal.connectapi.garmin.cn",
} as const;

export type Region = keyof typeof BASE_URLS;

export type QueryValue = string | number | boolean | undefined;

export interface GarminClientOptions {
	apiKey: string;
	region?: Region;
	fetch?: FetchFn;
	now?: () => number;
}

/** Read-only client for the Garmin Connect Personal API. */
export class GarminClient {
	private readonly baseUrl: string;
	private readonly tokens: TokenManager;
	private readonly fetchFn: FetchFn;

	constructor(opts: GarminClientOptions) {
		this.baseUrl = BASE_URLS[opts.region ?? "global"];
		// Not `?? fetch`: Workers throws "Illegal invocation" when fetch is called as a method.
		this.fetchFn = opts.fetch ?? ((input, init) => fetch(input, init));
		this.tokens = new TokenManager({
			baseUrl: this.baseUrl,
			apiKey: opts.apiKey,
			fetch: this.fetchFn,
			...(opts.now ? { now: opts.now } : {}),
		});
	}

	/**
	 * GET a JSON resource. Path segments must already be validated by the caller.
	 * Retries once with a fresh token on 401. Returns `null` for 204 / empty bodies.
	 */
	async get(
		path: string,
		query: Record<string, QueryValue> = {},
	): Promise<unknown> {
		const url = new URL(path, this.baseUrl);
		for (const [k, v] of Object.entries(query)) {
			if (v !== undefined) url.searchParams.set(k, String(v));
		}

		let res = await this.send(url, await this.tokens.getToken());
		if (res.status === 401) {
			this.tokens.invalidate();
			res = await this.send(url, await this.tokens.getToken(true));
		}
		if (!res.ok) throw httpError(res.status);

		const text = await res.text();
		if (!text.trim()) return null;
		try {
			return JSON.parse(text);
		} catch {
			throw new GarminError(
				"Garmin returned a response that is not JSON.",
				"invalid_response",
				res.status,
			);
		}
	}

	private async send(url: URL, token: string): Promise<Response> {
		try {
			return await this.fetchFn(url, {
				method: "GET",
				headers: {
					Authorization: `Bearer ${token}`,
					Accept: "application/json",
				},
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
		} catch {
			throw new GarminError(
				"Could not reach Garmin. Try again in a few minutes; if it keeps failing, check the network connection.",
				"network",
			);
		}
	}
}
