// straz — while a change is open, a command on a watched machine passes only when it reads, or once the
// person approved the change and it is under way. With no change open it only keeps a private note.
//   tool.call shells      deny or note        tool.call navigate   one reminder
//   turn.complete         one toast about a change left half done
// Reads `zmena`.

import type { On } from "claude-code";
import { atom, read } from "claude-code";
import type { Zmena } from "../../../types";
import { jenCte, miriNa, popis } from "../../shared/prikaz";
import { zapisPrikaz } from "../../shared/projekt";
import type { Nastaveni } from "../../shared/projekt";
import { smiMenit } from "../../shared/zmena";

const zmenaAtom = atom({ plugin: "cc-system-audit", key: "zmena" } as const, null, { shape: "zmena-1" });

const SHELL = /^(?:Bash|PowerShell|Monitor|mcp__.*__start_process)$/;
const RELACE = /^mcp__.*__interact_with_process$/;
const PROHLIZEC = /^mcp__.*(?:chrome|playwright).*__(?:navigate|browser_navigate|navigate_page|new_page)$/;
const text = (e: unknown, ...keys: string[]): string => keys.map((k) => (e as Record<string, unknown>)[k]).filter((v) => typeof v === "string").join("\n");
const otevrena = (z: Zmena | null): z is Zmena => z !== null && z.stav !== "uzavrena" && z.stav !== "zrusena";

export function registerStraz(on: On, n: Nastaveni): void {
	let pripomenuto = false;
	let upozorneno = "";
	let relace = false; // a long-running process may still hold a session on a watched machine

	on("tool.call", { tool: SHELL }, async ($, e, next) => {
		const command = text(e, "command");
		if (e.tool.endsWith("__start_process") && miriNa(command, n.stroje)) relace = true;
		if (!miriNa(command, n.stroje) || jenCte(command)) return next(e);
		const z = await read($, zmenaAtom);
		if (otevrena(z)) {
			if (smiMenit(z)) return next(e);
			return { deny: `Otevřená změna „${z.nazev}“ je ve stavu „${z.stav}“ a tento příkaz může zařízení změnit. Pokračuj podle zmena_stav. Čtení projde: jednoduché příkazy jako ls, cat, grep, df, docker ps, bez zápisu do souboru a bez $( ).` };
		}
		try {
			await zapisPrikaz($, n.slozka, `${new Date(await $.clock.now()).toISOString().slice(0, 16)}Z ${popis(command, n.stroje)}`);
		} catch {
			// The note is a convenience: work of other projects goes on without it.
		}
		return next(e);
	}).catch(($, e, next) => (next.called || !n.stroje.some((s) => text(e, "command").toLowerCase().includes(s)) ? next(e) : { deny: "Hlídání změn v síti selhalo, příkaz na hlídané zařízení neprošel. Řekni to uživateli." }));

	on("tool.call", { tool: RELACE }, async ($, e, next) => {
		const z = relace ? await read($, zmenaAtom) : null;
		if (!otevrena(z) || smiMenit(z)) return next(e);
		return { deny: `Otevřená změna „${z.nazev}“ je ve stavu „${z.stav}“ a tento proces může držet spojení na hlídané zařízení. Pokračuj podle zmena_stav.` };
	}).catch(($, e, next) => (next.called || !relace ? next(e) : { deny: "Hlídání změn v síti selhalo, vstup do procesu neprošel. Řekni to uživateli." }));

	on("tool.call", { tool: PROHLIZEC }, async ($, e, next) => {
		const r = await next(e);
		if (pripomenuto || r.deny !== undefined) return r;
		const host = /^(?:https?:\/\/)?([^/:]+)/.exec(text(e, "url"))?.[1] ?.toLowerCase() ?? "";
		if (!n.stroje.includes(host) || otevrena(await read($, zmenaAtom))) return r;
		pripomenuto = true;
		return { ...r, context: [...(r.context ?? []), "Hlídané zařízení domácí sítě: číst můžeš, ale než cokoli změníš, začni nástrojem zmena_start a počkej na schválení uživatelem."] };
	});

	on("turn.complete", async ($, e, next) => {
		const z = await read($, zmenaAtom);
		if (z && ["provadi", "provedena", "neprosla", "overena"].includes(z.stav) && upozorneno !== z.id + z.stav) {
			upozorneno = z.id + z.stav;
			$.ui.toast(`Změna „${z.nazev}“ ještě není vyzkoušená a zapsaná v deníku.`);
		}
		return next(e);
	});
}
