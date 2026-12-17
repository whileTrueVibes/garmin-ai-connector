// The Worker: OAuth 2.1 (workers-oauth-provider) in front of the same MCP tools as the .mcpb.
import {
	getOAuthApi,
	type OAuthHelpers,
	OAuthProvider,
	type OAuthProviderOptions,
} from "@cloudflare/workers-oauth-provider";
import {
	createMcpHandler,
	localhostAllowedHostnames,
} from "@modelcontextprotocol/server";
import { GarminClient, type Region } from "../core/client.js";
import { isValidTimeZone, todayIn } from "../core/dates.js";
import type { FetchFn } from "../core/token.js";
import { createServer } from "../server.js";
import { type LoginEnv, login } from "./login.js";

export interface Env extends LoginEnv {
	OAUTH_KV: KVNamespace;
	GARMIN_PERSONAL_API_KEY?: string | undefined;
	GARMIN_USE_CHINA_SERVER?: string | undefined;
	TIMEZONE?: string | undefined;
	ALLOWED_HOSTNAME?: string | undefined;
}

/** Saved in every grant at sign-in and checked on every /mcp request (AC-11). */
export interface GrantProps {
	epoch: string;
}

export interface WorkerDeps {
	/** Outbound fetch to Garmin (tests pass a fake). */
	fetch?: FetchFn;
	now?: () => Date;
}

const PROFILE_PATH = "/userprofile-service/userprofile/settings";
/** After a failed profile lookup, wait this long before asking Garmin again. */
const TIME_ZONE_RETRY_MS = 5 * 60 * 1000;

export const UTC_NOTE =
	"Note: \"today\" is computed in UTC because the time zone could not be read from the Garmin profile and the server's TIMEZONE setting is empty. Use explicit dates if the user's local day differs.";

/** Requests on any other host get 404: the OAuth metadata is built from the request's origin. */
export function isAllowedHostname(hostname: string, env: Env): boolean {
	return (
		hostname.endsWith(".workers.dev") ||
		(!!env.ALLOWED_HOSTNAME && hostname === env.ALLOWED_HOSTNAME) ||
		localhostAllowedHostnames().includes(hostname)
	);
}

/**
 * Finds an IANA time zone in the Garmin profile settings.
 * Garmin does not document the field; a real key returned a top-level `timeZone` (task 005).
 * This also looks a little deeper and accepts a value only if `Intl` knows the zone.
 */
export function timeZoneFromProfile(
	profile: unknown,
	depth = 0,
): string | undefined {
	if (!profile || typeof profile !== "object" || depth > 2) return undefined;
	const entries = Object.entries(profile);
	for (const [key, value] of entries) {
		if (
			/^time_?zone$/i.test(key) &&
			typeof value === "string" &&
			isValidTimeZone(value)
		) {
			return value;
		}
	}
	for (const [, value] of entries) {
		const found = timeZoneFromProfile(value, depth + 1);
		if (found) return found;
	}
	return undefined;
}

/**
 * One-time startup work, called from the entry module's global scope so the first request
 * of a new isolate does not pay for it (task 007b profile: first Intl.DateTimeFormat and the
 * first MCP server + zod schema build were most of that request's CPU).
 * Makes no network call and reads no secret: the client below is never asked to fetch.
 */
export function warmUp(): void {
	todayIn("Asia/Bangkok");
	const noFetch: FetchFn = () =>
		Promise.reject(new Error("warmUp must not call Garmin"));
	createServer(new GarminClient({ apiKey: "", fetch: noFetch }), () =>
		todayIn("UTC"),
	);
}

function signedOut(origin: string): Response {
	return new Response(
		JSON.stringify({
			error: "invalid_token",
			error_description: "This connection was signed out. Connect again.",
		}),
		{
			status: 401,
			headers: {
				"Content-Type": "application/json",
				"WWW-Authenticate": `Bearer realm="OAuth", error="invalid_token", error_description="This connection was signed out", resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
			},
		},
	);
}

export function createWorker(deps: WorkerDeps = {}) {
	const now = deps.now ?? (() => new Date());
	// Isolate-level caches: rebuilt when the secret they depend on changes (AC-14).
	let garmin: { key: string; region: Region; client: GarminClient } | undefined;
	let zone: { key: string; tz?: string; retryAt: number } | undefined;
	const providers = new Map<string, OAuthProvider<Env>>();

	function garminClient(env: Env): GarminClient {
		const key = env.GARMIN_PERSONAL_API_KEY ?? "";
		const region: Region =
			env.GARMIN_USE_CHINA_SERVER === "true" ? "china" : "global";
		if (!garmin || garmin.key !== key || garmin.region !== region) {
			const client = new GarminClient({
				apiKey: key,
				region,
				...(deps.fetch ? { fetch: deps.fetch } : {}),
			});
			garmin = { key, region, client };
		}
		return garmin.client;
	}

	async function profileTimeZone(
		client: GarminClient,
		key: string,
	): Promise<string | undefined> {
		if (zone?.key === key && (zone.tz || now().getTime() < zone.retryAt)) {
			return zone.tz;
		}
		let tz: string | undefined;
		try {
			tz = timeZoneFromProfile(await client.get(PROFILE_PATH));
		} catch {
			// Missing or rejected key, Garmin down: fall back below; the tool reports the real error.
			tz = undefined;
		}
		zone = { key, tz, retryAt: now().getTime() + TIME_ZONE_RETRY_MS };
		return tz;
	}

	const apiHandler = {
		async fetch(
			request: Request,
			env: Env,
			ctx: ExecutionContext,
		): Promise<Response> {
			// The provider has already verified the token, its expiry and its resource.
			const props = (ctx as { props?: Partial<GrantProps> }).props;
			if (!env.SESSION_EPOCH || props?.epoch !== env.SESSION_EPOCH) {
				return signedOut(new URL(request.url).origin);
			}

			const client = garminClient(env);
			const configured = env.TIMEZONE ?? "";
			const tz =
				(await profileTimeZone(client, env.GARMIN_PERSONAL_API_KEY ?? "")) ??
				(isValidTimeZone(configured) ? configured : undefined);
			const today = () => todayIn(tz ?? "UTC", now());
			const note = tz ? undefined : () => UTC_NOTE;

			return createMcpHandler(() => createServer(client, today, note)).fetch(
				request,
			);
		},
	};

	// Everything outside /mcp and the library's own OAuth endpoints: only the sign-in page.
	const defaultHandler = {
		fetch: async (request: Request, env: Env): Promise<Response> => {
			const url = new URL(request.url);
			if (url.pathname !== "/authorize") {
				return new Response("Not found", { status: 404 });
			}
			return login(request, env, getOAuthApi(options(url.origin), env));
		},
	};

	function options(origin: string): OAuthProviderOptions<Env> {
		return {
			resourceMetadata: {
				resource: `${origin}/mcp`,
				authorization_servers: [origin],
			},
			apiRoute: "/mcp",
			apiHandler,
			defaultHandler,
			authorizeEndpoint: "/authorize",
			tokenEndpoint: "/token",
			clientRegistrationEndpoint: "/register",
			clientIdMetadataDocumentEnabled: true,
			scopesSupported: ["mcp"],
		};
	}

	return {
		fetch(
			request: Request,
			env: Env,
			ctx: ExecutionContext,
		): Promise<Response> {
			const url = new URL(request.url);
			// OAuthProvider refuses a plain-http origin unless it is loopback (wrangler dev).
			const insecure =
				url.protocol !== "https:" &&
				!localhostAllowedHostnames().includes(url.hostname);
			if (insecure || !isAllowedHostname(url.hostname, env)) {
				return Promise.resolve(new Response("Not found", { status: 404 }));
			}
			// OAuthProvider needs the public URL when it is built, and each deployment has its own.
			let provider = providers.get(url.origin);
			if (!provider) {
				provider = new OAuthProvider(options(url.origin));
				providers.set(url.origin, provider);
			}
			return provider.fetch(request, env, ctx);
		},
		/** OAuth helpers bound to one origin (for tests). */
		oauthApi(origin: string, env: Env): OAuthHelpers {
			return getOAuthApi(options(origin), env);
		},
	};
}
