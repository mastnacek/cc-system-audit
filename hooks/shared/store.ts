// store.ts — audits on disk: one folder per machine and run, the last finished audit, the open one.

import type { EngineInterface } from "claude-code";
import type { Audit } from "../../types";
import { DONE } from "./engine";
import type { Evidence } from "./evidence";
import { toMarkdown } from "./report";

/** ~/.claude/system-audit; Windows has no HOME. */
export async function rootDir($: EngineInterface): Promise<string> {
	const config = ((await $.env.get("CLAUDE_CONFIG_DIR")) ?? "").trim();
	const home = ((await $.env.get("HOME")) ?? "").trim() || ((await $.env.get("USERPROFILE")) ?? "").trim();
	if (!config && !home) throw new Error("není známá domovská složka (HOME ani USERPROFILE)");
	return `${(config || `${home}/.claude`).replace(/\\/g, "/")}/system-audit`;
}

async function json<T>($: EngineInterface, path: string): Promise<T | undefined> {
	try {
		return JSON.parse(await $.fs.read(path)) as T;
	} catch {
		return undefined; // missing or damaged: as if there were none
	}
}

/** Writes the audit, its report once finished, and the copy a later session picks up. */
export async function save($: EngineInterface, a: Audit): Promise<void> {
	const text = JSON.stringify(a, null, 1);
	await $.fs.write(`${a.slozka}/audit.json`, text);
	await $.fs.write(`${await rootDir($)}/otevreny.json`, text);
	if (a.faze === "opravy") {
		await $.fs.write(`${a.slozka}/report.md`, toMarkdown(a));
		await $.fs.write(`${a.slozka}/../posledni.json`, text);
	}
}

export async function previous($: EngineInterface, folder: string): Promise<Audit | undefined> {
	return json<Audit>($, `${folder}/../posledni.json`);
}

/** Repairs left open by an earlier session. An unfinished audit is not resumed: its evidence is old. */
export async function openRepairs($: EngineInterface): Promise<Audit | undefined> {
	const a = await json<Audit>($, `${await rootDir($)}/otevreny.json`);
	return a?.faze === "opravy" && a.ukoly.some((t) => !DONE.includes(t.stav)) ? a : undefined;
}

export async function saveEvidence($: EngineInterface, a: Audit, name: string, e: Record<string, Evidence>): Promise<void> {
	await $.fs.write(`${a.slozka}/dukazy/${name}.json`, JSON.stringify(e, null, 1));
}

export async function loadEvidence($: EngineInterface, a: Audit, name: string): Promise<Record<string, Evidence>> {
	return (await json<Record<string, Evidence>>($, `${a.slozka}/dukazy/${name}.json`)) ?? {};
}
