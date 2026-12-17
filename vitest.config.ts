import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		projects: [
			{ test: { name: "node", include: ["test/*.test.ts"] } },
			{
				// Runs inside workerd with Miniflare's local KV, using wrangler.jsonc.
				plugins: [
					cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } }),
				],
				test: { name: "worker", include: ["test/worker/**/*.test.ts"] },
			},
		],
	},
});
