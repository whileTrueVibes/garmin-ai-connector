import { McpServer } from "@modelcontextprotocol/server";
import type { GarminClient } from "./core/client.js";
import { localToday } from "./core/dates.js";
import { registerTools } from "./tools.js";

export const SERVER_NAME = "garmin-ai-connector";
export const SERVER_VERSION = "0.1.0";

const INSTRUCTIONS = `Read-only access to the user's own Garmin Connect data.
Units: distance in meters, durations in seconds, speed in meters/second, weight in grams, unless a field name says otherwise.
Dates are YYYY-MM-DD in the user's local time. Prefer small date ranges; each tool states its maximum.
Start with garmin_get_day for a single day, and garmin_get_profile to learn the user's preferred units.`;

export function createServer(
	client: GarminClient,
	today: () => string = () => localToday(),
	todayNote?: () => string | undefined,
): McpServer {
	const server = new McpServer(
		{ name: SERVER_NAME, version: SERVER_VERSION },
		{ instructions: INSTRUCTIONS },
	);
	registerTools(server, { client, today, todayNote });
	return server;
}
