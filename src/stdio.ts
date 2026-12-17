import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { GarminClient } from "./core/client.js";
import { createServer } from "./server.js";

async function main(): Promise<void> {
	// The key reaches us only through the environment set by the host app (Claude Desktop).
	// A missing key is reported when a tool is called, so the extension still starts.
	const apiKey = process.env.GARMIN_PERSONAL_API_KEY ?? "";
	const region =
		process.env.GARMIN_USE_CHINA_SERVER === "true" ? "china" : "global";

	const server = createServer(new GarminClient({ apiKey, region }));
	await server.connect(new StdioServerTransport());
}

main().catch(() => {
	// stdout is the MCP channel; log to stderr and never include secrets.
	console.error("garmin-ai-connector failed to start.");
	process.exit(1);
});
