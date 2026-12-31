// register.tsx — the composition root: it knows the slices, they don't know each other.

import type { Register } from "claude-code";
import { registerCommand, startCommand } from "./features/command/register";
import { registerLock } from "./features/lock/register";
import { registerPanel } from "./features/panel/register";
import { registerWorkflow, startWorkflow } from "./features/workflow/register";
import { registerStraz } from "./features/straz/register";
import { registerZmenaPanel, startZmenaPanel } from "./features/zmena-panel/register";
import { registerZmena, startZmena } from "./features/zmena/register";
import { nastaveni } from "./shared/projekt";

export const register: Register = (on, options) => {
	const sit = nastaveni(options); // undefined: the network part stays off
	on("session.start", async ($, e, next) => {
		await startWorkflow($);
		await startCommand($);
		if (sit) {
			await startZmena($, sit);
			await startZmenaPanel($);
		}
		return next(e);
	});

	registerWorkflow(on);
	registerLock(on);
	registerPanel(on);
	registerCommand(on);
	if (sit) {
		registerZmena(on, sit);
		registerZmenaPanel(on, sit);
		registerStraz(on, sit);
	}
};
