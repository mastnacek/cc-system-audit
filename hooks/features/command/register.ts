// command — /system-audit: opens the panel; the person's typed decisions about tasks.
//   /system-audit             panel and state     /system-audit ok 1 3 | ok vse   approve
//   /system-audit stop        drop the audit      /system-audit ne 2              decline
// Reads and writes `audit`.

import type { EngineInterface, On } from "claude-code";
import { atom, read, update } from "claude-code";
import { decide } from "../../shared/engine";
import { save } from "../../shared/store";
import { parseCommand } from "./parse";

const auditAtom = atom({ plugin: "cc-system-audit", key: "audit" } as const, null, { shape: "audit-1" });

export function registerCommand(on: On): void {
	on("command.run", { command: "system-audit" }, async ($, e) => {
		const c = parseCommand(e.args);
		if (c.druh === "chyba") return { text: c.text };
		await $.ui.open({ id: "audit", title: "Audit systému" });
		const a = await read($, auditAtom);
		if (!a || a.faze === "zruseno") return { text: "Žádný audit neběží. Napiš třeba „zkontroluj tento počítač“ nebo „udělej audit spravce@nas“." };
		if (c.druh === "panel") return { text: `Audit ${a.cil}: ${a.faze === "audit" ? "běží" : `hotový, report ${a.slozka}/report.md`}` };
		if (e.origin.kind === "plugin") return { text: "O úkolech rozhoduje jen uživatel." };
		if (c.druh === "stop") {
			if (a.faze !== "audit") return { text: "Audit je hotový, není co rušit." };
			await update($, auditAtom, (x) => (x ? { ...x, faze: "zruseno" as const } : x));
			return { text: "Audit zrušen, zámek je pryč." };
		}
		if (a.faze !== "opravy") return { text: "Úkoly vzniknou až po dokončení auditu." };
		const next = decide(a, c.cisla, c.druh === "ok");
		await update($, auditAtom, () => next);
		await save($, next);
		return { text: next.ukoly.map((t) => `${t.cislo}. [${t.stav}] ${t.nalez.nazev}`).join("\n") };
	});
}

/** Session start, run by the root. */
export async function startCommand($: EngineInterface): Promise<void> {
	await $.command.register({ name: "system-audit", description: "Panel auditu systému; ok <čísla|vse>, ne <čísla>, stop" });
}
