// lock — while the audit collects and judges, only the plugin's fixed read-only scripts touch the machine:
// the model's own shell and edits wait. Repairs come after audit_finish, so then the lock is off.
// Reads `audit`.

import type { On } from "claude-code";
import { atom, read } from "claude-code";

const auditAtom = atom({ plugin: "cc-system-audit", key: "audit" } as const, null, { shape: "audit-1" });

export function registerLock(on: On): void {
	on("tool.call", { tool: /^(Bash|PowerShell|Edit|Write|NotebookEdit)$/ }, async ($, e, next) => {
		const a = await read($, auditAtom);
		if (a?.faze !== "audit") return next(e);
		return { deny: `Běží audit „${a.cil}“: ${e.tool} je do audit_finish zamčený, nic se nemění a důkazy sbírá plugin. Pokračuj podle audit_status. Zrušit audit může uživatel příkazem /system-audit stop.` };
	});
}
