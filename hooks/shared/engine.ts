// engine.ts — the audit's rules as pure functions: what may come next, what a valid step looks like,
// how findings become tasks. No `$`, so every rule is tested directly.

import type { Audit, Change, CheckResult, Finding, StepState, Task, TaskStatus } from "../../types";
import { SEVERITIES, STEPS, VERDICTS, checkOf, stepOf } from "./schema";
import { isQuoted } from "./evidence";
import type { Evidence } from "./evidence";

export const currentStep = (a: Audit): StepState | undefined => a.kroky.find((k) => k.stav !== "hotovo");

export const newSteps = (): StepState[] => STEPS.map((s) => ({ id: s.id, stav: "ceka", kontroly: [], nalezy: [] }));

/** Why this step may not be collected now, or undefined. */
export function collectError(a: Audit | null, krok: string): string | undefined {
	if (!a || a.faze !== "audit") return "Žádný audit neběží. Začni nástrojem audit_start.";
	if (!stepOf(krok)) return `Krok „${krok}“ neexistuje. Kroky: ${STEPS.map((s) => s.id).join(", ")}.`;
	const now = currentStep(a);
	if (!now) return "Všechny kroky jsou hotové, uzavři audit nástrojem audit_finish.";
	return now.id === krok ? undefined : `Pořadí kroků je pevné. Na řadě je „${now.id}“, ne „${krok}“.`;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null) : []);

/** Checks a submitted step against the schema and the evidence. All errors at once, so one correction is enough. */
export function readSubmission(krok: string, input: { kontroly?: unknown; nalezy?: unknown }, evidence: Record<string, Evidence>): { kontroly: CheckResult[]; nalezy: Finding[]; chyby: string[] } {
	const step = stepOf(krok);
	const chyby: string[] = [];
	const kontroly: CheckResult[] = [];
	const nalezy: Finding[] = [];
	if (!step) return { kontroly, nalezy, chyby: [`neznámý krok ${krok}`] };

	for (const [i, f] of list(input.nalezy).entries()) {
		const o = (typeof f["oprava"] === "object" && f["oprava"] !== null ? f["oprava"] : {}) as Record<string, unknown>;
		const at = `nález ${i + 1}`;
		const kontrola = str(f["kontrola"]);
		const postup = Array.isArray(o["postup"]) ? o["postup"].map(str).filter((x) => x !== "") : [];
		const zavaznost = str(f["zavaznost"]) as Finding["zavaznost"];
		if (!checkOf(krok, kontrola)) chyby.push(`${at}: kontrola „${kontrola}“ do kroku ${krok} nepatří`);
		for (const key of ["nazev", "dopad"]) if (!str(f[key])) chyby.push(`${at}: chybí ${key}`);
		if (!SEVERITIES.includes(zavaznost)) chyby.push(`${at}: závažnost musí být ${SEVERITIES.join(" | ")}`);
		if (postup.length === 0) chyby.push(`${at}: oprava.postup potřebuje aspoň jeden krok`);
		if (!str(o["overeni"])) chyby.push(`${at}: chybí oprava.overeni (jak se pozná, že je opraveno)`);
		if (!isQuoted(str(f["dukaz"]), evidence[kontrola]?.text ?? "")) chyby.push(`${at}: dukaz není doslovná citace z důkazů kontroly „${kontrola}“`);
		nalezy.push({
			kontrola, nazev: str(f["nazev"]), zavaznost, dukaz: str(f["dukaz"]), dopad: str(f["dopad"]),
			oprava: { postup, overeni: str(o["overeni"]), spravce: o["spravce"] === true, ...(str(o["prikaz"]) ? { prikaz: str(o["prikaz"]) } : {}), ...(str(o["navrat"]) ? { navrat: str(o["navrat"]) } : {}) },
		});
	}

	const given = list(input.kontroly);
	for (const c of step.kontroly) {
		const mine = given.filter((g) => str(g["id"]) === c.id);
		if (mine.length !== 1) {
			chyby.push(mine.length === 0 ? `chybí kontrola „${c.id}“` : `kontrola „${c.id}“ je uvedená ${mine.length}×`);
			continue;
		}
		const g = mine[0] as Record<string, unknown>;
		const r: CheckResult = { id: c.id, verdikt: str(g["verdikt"]) as CheckResult["verdikt"], souhrn: str(g["souhrn"]), dukaz: str(g["dukaz"]) };
		const e = evidence[c.id];
		const own = nalezy.filter((n) => n.kontrola === c.id).length;
		if (!VERDICTS.includes(r.verdikt)) chyby.push(`${c.id}: verdikt musí být ${VERDICTS.join(" | ")}`);
		if (!r.souhrn) chyby.push(`${c.id}: chybí souhrn`);
		if (r.verdikt === "ok" && (!e || e.nedostupne !== undefined)) chyby.push(`${c.id}: důkaz je neúplný (${e?.nedostupne ?? "nic nedorazilo"}), „ok“ nelze tvrdit; použij „nezkontrolovano“, nebo „nalez“, když ho dokládá přečtená část`);
		else if (r.verdikt === "ok" && !isQuoted(r.dukaz, e?.text ?? "")) chyby.push(`${c.id}: dukaz není doslovná citace z důkazů této kontroly`);
		if (r.verdikt === "nalez" && own === 0) chyby.push(`${c.id}: verdikt „nalez“ bez položky v nalezy`);
		if (r.verdikt !== "nalez" && own > 0) chyby.push(`${c.id}: má položku v nalezy, verdikt tedy musí být „nalez“`);
		kontroly.push(r);
	}
	for (const g of given) if (!step.kontroly.some((c) => c.id === str(g["id"]))) chyby.push(`kontrola „${str(g["id"])}“ do kroku ${krok} nepatří`);
	return { kontroly, nalezy, chyby };
}

export const setStep = (a: Audit, id: string, patch: Partial<StepState>): Audit => ({ ...a, kroky: a.kroky.map((k) => (k.id === id ? { ...k, ...patch } : k)) });

export const allFindings = (a: Audit): { krok: string; nalez: Finding }[] => a.kroky.flatMap((k) => k.nalezy.map((nalez) => ({ krok: k.id, nalez })));

/** Findings become the new to-do list, the most serious first. */
export function makeTasks(a: Audit): Task[] {
	return allFindings(a)
		.sort((x, y) => SEVERITIES.indexOf(x.nalez.zavaznost) - SEVERITIES.indexOf(y.nalez.zavaznost))
		.map(({ krok, nalez }, i) => ({ cislo: i + 1, krok, nalez, stav: "navrzeno" }));
}

const failing = (a: Pick<Audit, "kroky">): Map<string, boolean> => new Map(a.kroky.flatMap((k) => k.kontroly.map((c) => [`${k.id}.${c.id}`, c.verdikt === "nalez"] as const)));

/** What changed since the last audit of the same machine, check by check (titles are the model's own words). */
export function compare(now: Pick<Audit, "kroky">, before: Pick<Audit, "kroky"> | undefined): Change[] {
	if (!before) return [];
	const old = failing(before);
	const verdicts = new Map(now.kroky.flatMap((k) => k.kontroly.map((c) => [`${k.id}.${c.id}`, c.verdikt] as const)));
	const out: Change[] = [];
	for (const [kontrola, v] of verdicts) {
		if (v === "nalez") out.push({ kontrola, zmena: old.get(kontrola) ? "trva" : "nove" });
		else if (v === "ok" && old.get(kontrola)) out.push({ kontrola, zmena: "vyreseno" });
	}
	return out;
}

export const DONE: readonly TaskStatus[] = ["hotovo", "odmitnuto", "nejde"];

/** The person's decision. Only the panel and the typed command call this; no tool of the model does. */
export function decide(a: Audit, cisla: readonly number[] | "vse", approve: boolean): Audit {
	return { ...a, ukoly: a.ukoly.map((t) => ((cisla === "vse" ? t.stav === "navrzeno" || (!approve && t.stav === "schvaleno") : cisla.includes(t.cislo) && (t.stav === "navrzeno" || t.stav === "schvaleno" || t.stav === "odmitnuto" || t.stav === "nejde")) ? { ...t, stav: approve ? "schvaleno" : "odmitnuto" } : t)) };
}

/** Takes an approval back: the task waits for a decision again. A task already under way stays. */
export const withdraw = (a: Audit, cisla: readonly number[] | "vse"): Audit => ({ ...a, ukoly: a.ukoly.map((t) => (t.stav === "schvaleno" && (cisla === "vse" || cisla.includes(t.cislo)) ? { ...t, stav: "navrzeno" } : t)) });

export type FixAction = "zacit" | "overit" | "hotovo" | "nejde";

/** Why the model may not take this action on this task, or undefined. */
export function fixError(t: Task | undefined, akce: string): string | undefined {
	if (!t) return "Takový úkol není.";
	if (akce === "zacit") {
		if (t.stav === "navrzeno") return `Úkol ${t.cislo} uživatel ještě neschválil. Schvaluje ho v panelu nebo příkazem /system-audit ok ${t.cislo}. Sám ho neprováděj.`;
		return t.stav === "schvaleno" ? undefined : `Úkol ${t.cislo} je ve stavu „${t.stav}“, začít nejde.`;
	}
	if (akce === "overit") return t.stav === "probiha" || t.stav === "overuje" ? undefined : `Úkol ${t.cislo} neprobíhá, není co ověřit.`;
	if (akce === "hotovo") return t.stav === "overuje" ? undefined : `Úkol ${t.cislo} nejde uzavřít bez nového ověření (akce overit).`;
	if (akce === "nejde") return t.stav === "probiha" || t.stav === "overuje" ? undefined : `Úkol ${t.cislo} neprobíhá.`;
	return "akce musí být zacit | overit | hotovo | nejde";
}

export const setTask = (a: Audit, cislo: number, patch: Partial<Task>): Audit => ({ ...a, ukoly: a.ukoly.map((t) => (t.cislo === cislo ? { ...t, ...patch } : t)) });
