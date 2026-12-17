// Types for scripts/setup.mjs so the TypeScript tests can import it.

export interface WranglerResult {
	code: number;
	stdout: string;
	stderr: string;
}

export interface SetupDeps {
	nodeVersion: string;
	/** Whether stdout is a terminal. The password is shown only when true. */
	isTTY: boolean;
	out: (text: string) => void;
	err: (text: string) => void;
	promptSecret: (question: string) => Promise<string>;
	/** Runs wrangler with captured output. `input` goes to its stdin. */
	wrangler: (args: string[], input?: string) => Promise<WranglerResult>;
	/** Runs `wrangler deploy` attached to the terminal; returns its URLs. */
	deploy: () => Promise<{ code: number; targets: string[] }>;
	randomInt?: (max: number) => number;
}

export const PASSWORD_PATTERN: RegExp;
export function generatePassword(randomInt?: (max: number) => number): string;
export function setup(deps: SetupDeps): Promise<number>;
