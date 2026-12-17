import { GarminError, keyRejectedError, missingKeyError } from "./errors.js";

export const TOKEN_PATH =
	"/personalapitoken-service/personal-api/personal-api-key/token";

/** Renew the access token when less than this much lifetime remains. */
export const REFRESH_WINDOW_MS = 60 * 60 * 1000;
/** Used when the token's expiry cannot be read: renew often rather than risk a stale token. */
export const FALLBACK_TTL_MS = 60 * 60 * 1000;
export const REQUEST_TIMEOUT_MS = 30_000;

export type FetchFn = typeof fetch;

export interface TokenManagerOptions {
	baseUrl: string;
	apiKey: string;
	fetch?: FetchFn;
	now?: () => number;
}

/**
 * Exchanges the Personal API key for a short-lived access token and keeps it in memory only.
 * Garmin access tokens last 24h and there is no refresh token, so we re-exchange the key.
 */
export class TokenManager {
	private token: string | undefined;
	private expiresAt = 0;
	private inflight: Promise<string> | undefined;
	private readonly fetchFn: FetchFn;
	private readonly now: () => number;

	constructor(private readonly opts: TokenManagerOptions) {
		// Not `?? fetch`: Workers throws "Illegal invocation" when fetch is called as a method.
		this.fetchFn = opts.fetch ?? ((input, init) => fetch(input, init));
		this.now = opts.now ?? Date.now;
	}

	async getToken(forceRefresh = false): Promise<string> {
		if (
			!forceRefresh &&
			this.token &&
			this.expiresAt - this.now() > REFRESH_WINDOW_MS
		) {
			return this.token;
		}
		// Share one exchange between concurrent callers.
		this.inflight ??= this.exchange().finally(() => {
			this.inflight = undefined;
		});
		return this.inflight;
	}

	invalidate(): void {
		this.token = undefined;
		this.expiresAt = 0;
	}

	private async exchange(): Promise<string> {
		const apiKey = this.opts.apiKey.trim();
		if (!apiKey) throw missingKeyError();

		let res: Response;
		try {
			res = await this.fetchFn(new URL(TOKEN_PATH, this.opts.baseUrl), {
				method: "POST",
				headers: { Authorization: `ApiKey ${apiKey}`, Accept: "*/*" },
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
		} catch {
			throw new GarminError(
				"Could not reach Garmin to sign in. Try again in a few minutes; if it keeps failing, check the network connection.",
				"network",
			);
		}

		if (res.status === 400 || res.status === 401 || res.status === 403) {
			throw keyRejectedError(res.status);
		}
		if (!res.ok) {
			throw new GarminError(
				`Garmin sign-in failed (HTTP ${res.status}). Try again later.`,
				"upstream",
				res.status,
			);
		}

		const token = (await res.text()).trim();
		if (!token || /\s/.test(token)) {
			throw new GarminError(
				"Garmin returned an unexpected sign-in response.",
				"invalid_response",
			);
		}

		this.token = token;
		this.expiresAt = jwtExpiryMs(token) ?? this.now() + FALLBACK_TTL_MS;
		return token;
	}
}

/** Reads the `exp` claim without verifying the signature (we only use it to schedule renewal). */
export function jwtExpiryMs(token: string): number | undefined {
	const payload = token.split(".")[1];
	if (!payload) return undefined;
	try {
		// atob (not Buffer) keeps this usable on non-Node runtimes such as Workers.
		const b64 = payload.replace(/-/g, "+").replace(/_/g, "/");
		const json = JSON.parse(
			atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "=")),
		);
		return typeof json.exp === "number" ? json.exp * 1000 : undefined;
	} catch {
		return undefined;
	}
}
