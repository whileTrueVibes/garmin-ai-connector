/**
 * Errors whose `message` is safe to show to the user and the AI model.
 * Messages must never contain the API key, the access token, or response bodies.
 */
export class GarminError extends Error {
	constructor(
		message: string,
		readonly kind:
			| "missing_key"
			| "key_rejected"
			| "unauthorized"
			| "not_found"
			| "rate_limited"
			| "upstream"
			| "network"
			| "invalid_response",
		readonly status?: number,
	) {
		super(message);
		this.name = "GarminError";
	}
}

export const KEY_PAGE_URL =
	"https://connect.garmin.com/app/settings/personalApiToken";

export function missingKeyError(): GarminError {
	return new GarminError(
		`No Garmin Personal API key is configured. Create one at ${KEY_PAGE_URL} and then enter it in the extension settings (Claude Desktop) or set it as the GARMIN_PERSONAL_API_KEY secret (self-hosted server).`,
		"missing_key",
	);
}

export function keyRejectedError(status: number): GarminError {
	return new GarminError(
		`Garmin rejected the Personal API key (HTTP ${status}). It may have expired or been deleted. Create a new key at ${KEY_PAGE_URL} and then update the extension settings (Claude Desktop) or the GARMIN_PERSONAL_API_KEY secret (self-hosted server).`,
		"key_rejected",
		status,
	);
}

export function httpError(status: number): GarminError {
	if (status === 401 || status === 403) {
		return new GarminError(
			`Garmin refused the request (HTTP ${status}). If this keeps happening, create a new key at ${KEY_PAGE_URL}.`,
			"unauthorized",
			status,
		);
	}
	if (status === 404) {
		return new GarminError(
			"Garmin has no data for this request (HTTP 404). Check the ID or date.",
			"not_found",
			status,
		);
	}
	if (status === 429) {
		return new GarminError(
			"Garmin rate limit reached (HTTP 429). Wait a few minutes and try again with a smaller date range.",
			"rate_limited",
			status,
		);
	}
	return new GarminError(
		`Garmin returned an error (HTTP ${status}). Try again later.`,
		"upstream",
		status,
	);
}
