// rows.ts — what the panel says, as plain rows; the drawing only colours them.

import type { Audit, Severity, StepState, TaskStatus, Verdict } from "../../../types";
import { DONE } from "../../shared/engine";
import { STEPS, stepOf } from "../../shared/schema";

export type Tone = "success" | "warning" | "error" | "claude" | "dim" | "normal";
export type Row = { key: string; text: string; tone: Tone; bold?: boolean };

export const SEV_ICON: Record<Severity, string> = { kriticka: "🔴", vysoka: "🟠", stredni: "🟡", nizka: "🔵" };
const VERDICT: Record<Verdict, [string, Tone]> = { ok: ["✔", "success"], nalez: ["!", "warning"], nezkontrolovano: ["?", "dim"], netyka_se: ["–", "dim"] };
export const TASK: Record<TaskStatus, [string, Tone, string]> = {
	navrzeno: ["☐", "normal", "čeká na schválení"], schvaleno: ["☐", "claude", "schváleno"], odmitnuto: ["✗", "dim", "odmítnuto"], probiha: ["▶", "claude", "opravuje se"],
	overuje: ["↻", "claude", "ověřuje se"], hotovo: ["☑", "success", "hotovo a ověřeno"], nejde: ["✗", "warning", "nejde"],
};

export const doneSteps = (a: Audit): number => a.kroky.filter((k) => k.stav === "hotovo").length;

export function bar(done: number, total: number, width: number): string {
	const full = total === 0 ? 0 : Math.round((done / total) * width);
	return "█".repeat(full) + "░".repeat(Math.max(0, width - full));
}

const findings = (k: StepState): string => {
	const n = k.nalezy.length;
	const blind = k.kontroly.filter((c) => c.verdikt === "nezkontrolovano").length;
	const parts = [n > 0 ? `${n} ${n === 1 ? "nález" : n < 5 ? "nálezy" : "nálezů"}` : "", blind > 0 ? `${blind}× nezkontrolováno` : ""].filter((x) => x !== "");
	return parts.length > 0 ? ` · ${parts.join(" · ")}` : "";
};

/** The to-do list of the audit; the step under way is unfolded into its checks. */
export function stepRows(a: Audit): Row[] {
	return a.kroky.flatMap((k, i): Row[] => {
		const name = `${i + 1}. ${stepOf(k.id)?.nazev ?? k.id}`;
		if (k.stav === "hotovo") return [{ key: k.id, text: `☑ ${name}${findings(k)}`, tone: k.nalezy.length > 0 ? "warning" : "success" }];
		if (k.stav === "ceka") return [{ key: k.id, text: `☐ ${name}`, tone: "dim" }];
		const doing = k.stav === "sbira" ? "sbírám důkazy" : "vyhodnocuji";
		return [
			{ key: k.id, text: `▶ ${name} · ${doing}`, tone: "claude", bold: true },
			...(stepOf(k.id)?.kontroly ?? []).map((c): Row => ({ key: `${k.id}.${c.id}`, text: `    · ${c.nazev}`, tone: "normal" })),
		];
	});
}

/** One finished step's checks, for the review after the audit. */
export const checkRows = (k: StepState): Row[] =>
	k.kontroly.map((c) => ({ key: `${k.id}.${c.id}`, text: `    ${VERDICT[c.verdikt][0]} ${stepOf(k.id)?.kontroly.find((x) => x.id === c.id)?.nazev ?? c.id}: ${c.souhrn}`, tone: VERDICT[c.verdikt][1] }));

export function strip(a: Audit): Row | undefined {
	if (a.faze === "audit") {
		const now = a.kroky.find((k) => k.stav !== "hotovo");
		const n = doneSteps(a);
		return { key: "strip", text: `🛡 Audit ${a.cil} ${bar(n, STEPS.length, 10)} ${n}/${STEPS.length}${now ? ` · ${stepOf(now.id)?.nazev}` : " · uzavírám"}`, tone: "claude" };
	}
	const active = a.ukoly.filter((t) => t.stav === "schvaleno" || t.stav === "probiha" || t.stav === "overuje");
	if (a.faze !== "opravy" || active.length === 0) return undefined;
	const done = a.ukoly.filter((t) => DONE.includes(t.stav)).length;
	return { key: "strip", text: `🛡 Opravy ${a.cil} ${bar(done, a.ukoly.length, 10)} ${done}/${a.ukoly.length} · ${active[0]?.nalez.nazev}`, tone: "claude" };
}
