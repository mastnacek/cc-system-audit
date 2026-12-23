// register.tsx — the composition root: it knows the slices, they don't know each other.

import type { Register } from "claude-code";
import { registerCommand, startCommand } from "./features/command/register";
import { registerLock } from "./features/lock/register";
import { registerPanel } from "./features/panel/register";
import { registerWorkflow, startWorkflow } from "./features/workflow/register";

export const register: Register = (on) => {
	on("session.start", async ($, e, next) => {
		await startWorkflow($);
		await startCommand($);
		return next(e);
	});

	registerWorkflow(on);
	registerLock(on);
	registerPanel(on);
	registerCommand(on);
};
