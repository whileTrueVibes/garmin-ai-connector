import { describe, expect, it } from "vitest";
import {
	generatePassword,
	PASSWORD_PATTERN,
	type SetupDeps,
	setup,
	type WranglerResult,
} from "../scripts/setup.mjs";
import { TEST_KEY } from "./helpers.js";

const KEY = TEST_KEY;
const WORKERS_URL = "https://garmin-ai-connector.example.workers.dev";

interface Call {
	args: string[];
	input: string | undefined;
}

function harness(
	overrides: {
		isTTY?: boolean;
		nodeVersion?: string;
		key?: string;
		wrangler?: (args: string[], input?: string) => WranglerResult | undefined;
		deployCode?: number;
	} = {},
) {
	const calls: Call[] = [];
	const output: string[] = [];
	let deployed = 0;
	const deps: SetupDeps = {
		nodeVersion: overrides.nodeVersion ?? "22.12.0",
		isTTY: overrides.isTTY ?? true,
		out: (t) => output.push(t),
		err: (t) => output.push(t),
		promptSecret: async () => overrides.key ?? KEY,
		wrangler: async (args, input) => {
			calls.push({ args, input });
			const custom = overrides.wrangler?.(args, input);
			if (custom) return custom;
			if (args[0] === "whoami") {
				return { code: 0, stdout: '{"loggedIn":true}', stderr: "" };
			}
			return { code: 0, stdout: "Success", stderr: "" };
		},
		deploy: async () => {
			deployed++;
			return { code: overrides.deployCode ?? 0, targets: [WORKERS_URL] };
		},
	};
	const secretPut = (name: string) =>
		calls.filter((c) => c.args[0] === "secret" && c.args[2] === name);
	return {
		deps,
		calls,
		secretPut,
		text: () => output.join("\n"),
		deployed: () => deployed,
	};
}

const count = (haystack: string, needle: string) =>
	haystack.split(needle).length - 1;

describe("generatePassword", () => {
	it("is 20 lowercase letters/digits in dash-separated groups of 4", () => {
		const pw = generatePassword();
		expect(pw).toMatch(/^[a-z0-9]{4}(-[a-z0-9]{4}){4}$/);
		expect(pw).toMatch(PASSWORD_PATTERN);
		expect(pw.length).toBe(24);
	});

	it("gives a different value each time", () => {
		const seen = new Set(Array.from({ length: 50 }, () => generatePassword()));
		expect(seen.size).toBe(50);
	});
});

describe("setup (TTY, happy path)", () => {
	it("sends every secret via stdin only, never in argv", async () => {
		const h = harness();
		expect(await setup(h.deps)).toBe(0);

		const key = h.secretPut("GARMIN_PERSONAL_API_KEY");
		const pw = h.secretPut("OWNER_PASSWORD");
		const epoch = h.secretPut("SESSION_EPOCH");
		expect(key).toHaveLength(1);
		expect(pw).toHaveLength(1);
		expect(epoch).toHaveLength(1);
		expect(key[0]?.input).toBe(KEY);

		const secrets = [KEY, pw[0]?.input ?? "", epoch[0]?.input ?? ""];
		for (const s of secrets) expect(s.length).toBeGreaterThan(0);
		for (const call of h.calls) {
			for (const arg of call.args) {
				for (const s of secrets) expect(arg).not.toContain(s);
			}
		}
	});

	it("shows the password exactly once, identical to what wrangler got (dashes included)", async () => {
		const h = harness();
		await setup(h.deps);
		const sent = h.secretPut("OWNER_PASSWORD")[0]?.input ?? "";
		expect(sent).toMatch(PASSWORD_PATTERN);
		expect(count(h.text(), sent)).toBe(1);
		expect(h.text()).toContain("อย่าก็อปส่วนนี้ให้ใคร");
	});

	it("never prints the Garmin key", async () => {
		const h = harness();
		await setup(h.deps);
		expect(h.text()).not.toContain(KEY);
	});

	it("sets a new SESSION_EPOCH on every run", async () => {
		const a = harness();
		const b = harness();
		await setup(a.deps);
		await setup(b.deps);
		const ea = a.secretPut("SESSION_EPOCH")[0]?.input;
		const eb = b.secretPut("SESSION_EPOCH")[0]?.input;
		expect(ea).not.toBe(eb);
	});

	it("deploys after the secrets and prints the /mcp URL", async () => {
		const h = harness();
		await setup(h.deps);
		expect(h.deployed()).toBe(1);
		expect(h.text()).toContain(`${WORKERS_URL}/mcp`);
	});
});

describe("setup (not a TTY)", () => {
	it("never shows or sets OWNER_PASSWORD and stops before deploy", async () => {
		const h = harness({ isTTY: false });
		const code = await setup(h.deps);
		expect(code).not.toBe(0);
		expect(h.secretPut("GARMIN_PERSONAL_API_KEY")).toHaveLength(1);
		expect(h.secretPut("OWNER_PASSWORD")).toHaveLength(0);
		expect(h.text()).not.toMatch(/[a-z0-9]{4}(-[a-z0-9]{4}){4}/);
		expect(h.text()).toContain("npx wrangler secret put OWNER_PASSWORD");
		expect(h.deployed()).toBe(0);
	});
});

describe("setup (stops early)", () => {
	// wrangler 4.x needs Node.js >= 22.12 (its package.json engines).
	it.each(["18.19.0", "20.18.0", "22.11.0"])(
		"stops on Node.js %s (older than 22.12) without calling wrangler",
		async (nodeVersion) => {
			const h = harness({ nodeVersion });
			expect(await setup(h.deps)).not.toBe(0);
			expect(h.calls).toHaveLength(0);
			expect(h.text()).toContain("22.12");
		},
	);

	it.each(["22.12.0", "24.1.0"])(
		"accepts Node.js %s and goes on to check the Cloudflare login",
		async (nodeVersion) => {
			const h = harness({ nodeVersion });
			await setup(h.deps);
			expect(h.calls[0]?.args[0]).toBe("whoami");
		},
	);

	it("stops when not logged in to Cloudflare, sets no secret", async () => {
		const h = harness({
			wrangler: (args) =>
				args[0] === "whoami"
					? { code: 1, stdout: '{"loggedIn":false}', stderr: "" }
					: undefined,
		});
		expect(await setup(h.deps)).not.toBe(0);
		expect(h.calls.filter((c) => c.args[0] === "secret")).toHaveLength(0);
		expect(h.text()).toContain("npx wrangler login");
		expect(h.deployed()).toBe(0);
	});

	it("stops on an empty key, sets no secret", async () => {
		const h = harness({ key: "   " });
		expect(await setup(h.deps)).not.toBe(0);
		expect(h.calls.filter((c) => c.args[0] === "secret")).toHaveLength(0);
	});
});

describe("setup (wrangler fails mid-way)", () => {
	for (const failing of [
		"GARMIN_PERSONAL_API_KEY",
		"OWNER_PASSWORD",
		"SESSION_EPOCH",
	]) {
		it(`exits non-zero, names the step, and leaks no secret when ${failing} fails`, async () => {
			let leaked = "";
			const h = harness({
				wrangler: (args, input) => {
					if (args[0] === "secret" && input) leaked += ` ${input}`;
					if (args[0] === "secret" && args[2] === failing) {
						// Worst case: wrangler echoes every secret it has seen.
						return { code: 1, stdout: leaked, stderr: `boom ${leaked}` };
					}
					return undefined;
				},
			});
			expect(await setup(h.deps)).not.toBe(0);
			expect(h.text()).toContain(failing);
			expect(h.text()).not.toContain(KEY);
			const pw = h.secretPut("OWNER_PASSWORD")[0]?.input;
			if (pw) expect(h.text()).not.toContain(pw);
			const epoch = h.secretPut("SESSION_EPOCH")[0]?.input;
			if (epoch) expect(h.text()).not.toContain(epoch);
			expect(h.deployed()).toBe(0);
		});
	}

	it("exits non-zero and names the step when deploy fails", async () => {
		const h = harness({ deployCode: 1 });
		expect(await setup(h.deps)).not.toBe(0);
		expect(h.text()).toContain("wrangler deploy");
		expect(h.text()).not.toContain(`${WORKERS_URL}/mcp`);
	});
});
