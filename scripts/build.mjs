// Bundles the stdio server into one CommonJS file for the .mcpb package.
// No node_modules ship in the bundle; Claude Desktop's built-in Node.js runs it.
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const manifest = JSON.parse(readFileSync("bundle/manifest.json", "utf8"));
const serverSrc = readFileSync("src/server.ts", "utf8");
const serverVersion = serverSrc.match(/SERVER_VERSION = "([^"]+)"/)?.[1];

if (manifest.version !== pkg.version || serverVersion !== pkg.version) {
	console.error(
		`Version mismatch: package.json ${pkg.version}, bundle/manifest.json ${manifest.version}, src/server.ts ${serverVersion}`,
	);
	process.exit(1);
}

await build({
	entryPoints: ["src/stdio.ts"],
	outfile: "bundle/server/index.cjs",
	bundle: true,
	platform: "node",
	format: "cjs",
	target: "node18",
	legalComments: "inline",
	logLevel: "info",
});
