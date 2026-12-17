// One-command setup: sets the Worker secrets and deploys (task 008a).
// Plain Node.js so it runs the same on Windows and macOS: `npm run setup`.
//
// Secrets reach wrangler through stdin only, never argv. The generated
// OWNER_PASSWORD is printed once, only when stdout is a terminal; this is the
// single approved exception to "never print OWNER_PASSWORD" (AGENTS.md).
import { spawn } from "node:child_process";
import { randomInt as cryptoRandomInt, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve as resolvePath } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
export const PASSWORD_PATTERN = /^[a-z0-9]{4}(-[a-z0-9]{4}){4}$/;

/** 20 chars from 36 symbols (~103 bits), grouped by 4 with dashes. */
export function generatePassword(randomInt = cryptoRandomInt) {
	const groups = [];
	for (let g = 0; g < 5; g++) {
		let group = "";
		for (let i = 0; i < 4; i++) group += ALPHABET[randomInt(ALPHABET.length)];
		groups.push(group);
	}
	return groups.join("-");
}

class StepError extends Error {}

/** @param {import("./setup.d.mts").SetupDeps} deps */
export async function setup(deps) {
	const { out, err } = deps;
	const secrets = [];
	const redact = (text) =>
		secrets.reduce((t, s) => (s ? t.split(s).join("[hidden]") : t), text);

	async function putSecret(name, value) {
		secrets.push(value);
		const res = await deps.wrangler(["secret", "put", name], value);
		if (res.code !== 0) {
			err(redact(`${res.stdout}\n${res.stderr}`.trim()));
			throw new StepError(
				`ตั้ง ${name} ไม่สำเร็จ (wrangler secret put ${name} exit ${res.code})`,
			);
		}
		out(`✓ ตั้ง ${name} แล้ว`);
	}

	try {
		// wrangler 4.x requires Node.js >= 22.12 (engines in its package.json).
		const [major, minor] = deps.nodeVersion.split(".").map(Number);
		if (!(major > 22 || (major === 22 && minor >= 12))) {
			throw new StepError(
				`ต้องใช้ Node.js 22.12 ขึ้นไป (ตอนนี้ ${deps.nodeVersion}) ติดตั้งรุ่น LTS จาก nodejs.org แล้วรันใหม่`,
			);
		}

		const who = await deps.wrangler(["whoami", "--json"]);
		let loggedIn = false;
		try {
			loggedIn = who.code === 0 && JSON.parse(who.stdout).loggedIn === true;
		} catch {
			loggedIn = false;
		}
		if (!loggedIn) {
			throw new StepError(
				"ยังไม่ได้ login Cloudflare ให้รัน `npx wrangler login` ก่อน แล้วรัน `npm run setup` ใหม่",
			);
		}
		out("✓ login Cloudflare แล้ว");

		const key = (
			await deps.promptSecret("วาง Garmin Personal API key (ตัวอักษรจะไม่แสดง): ")
		).trim();
		if (!key) throw new StepError("ไม่ได้ใส่ Garmin Personal API key");
		await putSecret("GARMIN_PERSONAL_API_KEY", key);

		if (!deps.isTTY) {
			throw new StepError(
				[
					"หน้าจอนี้ไม่ใช่ terminal จึงไม่สุ่มและไม่แสดงรหัสผ่าน ให้ตั้งเองใน terminal:",
					"  npx wrangler secret put OWNER_PASSWORD   (อย่างน้อย 16 ตัวอักษร)",
					"  npx wrangler secret put SESSION_EPOCH    (ค่าอะไรก็ได้)",
					"  npx wrangler deploy",
				].join("\n"),
			);
		}

		// Epoch first: if OWNER_PASSWORD then fails, no password was set or shown.
		await putSecret("SESSION_EPOCH", randomBytes(8).toString("hex"));
		const password = generatePassword(deps.randomInt);
		await putSecret("OWNER_PASSWORD", password);

		out(
			[
				"",
				"==================== อย่าก็อปส่วนนี้ให้ใคร ====================",
				"รหัสผ่านหน้า login ของ server คุณ (จดเก็บไว้ จะแสดงครั้งเดียว):",
				"",
				`    ${password}`,
				"",
				"พิมพ์ทุกตัวรวมขีด (-) connector เดิมทุกตัวต้อง login ใหม่ด้วยรหัสนี้",
				"=================================================================",
				"",
			].join("\n"),
		);

		const deployed = await deps.deploy();
		if (deployed.code !== 0) {
			throw new StepError(
				`deploy ไม่สำเร็จ (wrangler deploy exit ${deployed.code}) secret ตั้งไว้แล้ว แก้ปัญหาแล้วรัน \`npx wrangler deploy\``,
			);
		}
		const base =
			deployed.targets.find((t) => t.endsWith(".workers.dev")) ??
			deployed.targets[0];
		if (base) {
			out(`\n✓ เสร็จแล้ว ใส่ URL นี้ใน Claude / ChatGPT:\n\n    ${base}/mcp\n`);
		} else {
			out(
				"\n✓ deploy แล้ว แต่หา URL ไม่เจอ ดู URL ในข้อความของ wrangler ด้านบน แล้วต่อท้ายด้วย /mcp",
			);
		}
		return 0;
	} catch (e) {
		const message = e instanceof StepError ? e.message : String(e);
		err(`\n✗ ${redact(message)}`);
		return 1;
	}
}

// ---- Real dependencies (not used by tests) ----

const require = createRequire(import.meta.url);
const WRANGLER_BIN = join(
	dirname(require.resolve("wrangler/package.json")),
	"bin",
	"wrangler.js",
);

/** Runs wrangler via node (no shell, works on Windows and macOS). */
function runWrangler(args, input) {
	return new Promise((resolve) => {
		const child = spawn(process.execPath, [WRANGLER_BIN, ...args], {
			stdio: ["pipe", "pipe", "pipe"],
		});
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (d) => {
			stdout += d;
		});
		child.stderr.on("data", (d) => {
			stderr += d;
		});
		child.on("error", (e) => resolve({ code: 1, stdout, stderr: String(e) }));
		child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
		child.stdin.end(input ?? "");
	});
}

/** Deploys attached to the terminal; reads URLs from wrangler's output file. */
function runDeploy() {
	const dir = mkdtempSync(join(tmpdir(), "garmin-setup-"));
	const file = join(dir, "out.ndjson");
	return new Promise((resolve) => {
		const child = spawn(process.execPath, [WRANGLER_BIN, "deploy"], {
			stdio: "inherit",
			env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: file },
		});
		const finish = (code) => {
			let targets = [];
			try {
				for (const line of readFileSync(file, "utf8").split("\n")) {
					if (!line.trim()) continue;
					const entry = JSON.parse(line);
					if (entry.type === "deploy") targets = entry.targets ?? [];
				}
			} catch {
				targets = [];
			}
			rmSync(dir, { recursive: true, force: true });
			resolve({ code, targets });
		};
		child.on("error", () => finish(1));
		child.on("close", (code) => finish(code ?? 1));
	});
}

/** Reads one line without echoing it (falls back to a plain line read off a TTY). */
function promptSecret(question) {
	const stdin = process.stdin;
	process.stdout.write(question);
	if (!stdin.isTTY) {
		return new Promise((resolve) => {
			const rl = createInterface({ input: stdin });
			let done = false;
			rl.once("line", (line) => {
				done = true;
				rl.close();
				resolve(line);
			});
			rl.once("close", () => {
				if (!done) resolve("");
			});
		});
	}
	return new Promise((resolve) => {
		let value = "";
		stdin.setRawMode(true);
		stdin.resume();
		stdin.setEncoding("utf8");
		const onData = (chunk) => {
			for (const ch of chunk) {
				if (ch === "\r" || ch === "\n") {
					stdin.setRawMode(false);
					stdin.pause();
					stdin.off("data", onData);
					process.stdout.write("\n");
					resolve(value);
					return;
				}
				if (ch === "\u0003") {
					stdin.setRawMode(false);
					process.stdout.write("\n");
					process.exit(130);
				}
				if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
				else if (ch >= " ") value += ch;
			}
		};
		stdin.on("data", onData);
	});
}

if (
	process.argv[1] &&
	fileURLToPath(import.meta.url) === resolvePath(process.argv[1])
) {
	const code = await setup({
		nodeVersion: process.versions.node,
		isTTY: Boolean(process.stdout.isTTY),
		out: (t) => process.stdout.write(`${t}\n`),
		err: (t) => process.stderr.write(`${t}\n`),
		promptSecret,
		wrangler: runWrangler,
		deploy: runDeploy,
	});
	process.exitCode = code;
}
