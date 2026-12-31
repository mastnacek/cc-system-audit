// projekt.ts — the private folder of the home network: map, tasks and diary on disk. The plugin knows only
// its path from the settings; nothing about the household is in the code.

import type { EngineInterface } from "claude-code";
import type { Zmena } from "../../types";
import { redact } from "./evidence";
import { obnov } from "./zmena";

export type Nastaveni = { slozka: string; stroje: string[] };

/** The settings, or undefined when the person set no folder: then nothing of the network part runs. */
export function nastaveni(options: unknown): Nastaveni | undefined {
	const o = (typeof options === "object" && options !== null ? options : {}) as Record<string, unknown>;
	const slozka = typeof o["slozka"] === "string" ? o["slozka"].trim().replace(/\\/g, "/").replace(/\/+$/, "") : "";
	const stroje = typeof o["stroje"] === "string" ? o["stroje"].toLowerCase().split(/[\s,;]+/).filter((s) => s !== "") : [];
	return slozka ? { slozka, stroje } : undefined;
}

const DENIK = "zmeny.md";
const RADKU = 80;

async function text($: EngineInterface, path: string): Promise<string | undefined> {
	try {
		return await $.fs.read(path);
	} catch {
		return undefined;
	}
}

/** Map, tasks and the end of the diary, framed as data. A missing file is said, not hidden. */
export async function nactiProjekt($: EngineInterface, slozka: string): Promise<string> {
	const casti: string[] = [];
	for (const jmeno of ["NAS_map.md", "ukoly.md", DENIK]) {
		const t = await text($, `${slozka}/${jmeno}`);
		const obsah = t === undefined ? "SOUBOR CHYBÍ" : jmeno === DENIK ? t.trimEnd().split(/\r?\n/).slice(-RADKU).join("\n") : t;
		casti.push(`<soubor jmeno="${jmeno}">\n${redact(obsah).replace(/<\/?soubor/gi, "<_soubor")}\n</soubor>`);
	}
	return casti.join("\n\n");
}

/** Adds an entry under today's heading. Reads the diary first: a diary that cannot be read is never overwritten. */
export async function zapisDenik($: EngineInterface, slozka: string, den: string, zapis: string): Promise<void> {
	const path = `${slozka}/${DENIK}`;
	const stary = (await $.fs.exists(path)) ? await $.fs.read(path) : "# Deník změn\n";
	const nadpis = `## ${den}`;
	const radky = stary.trimEnd().split(/\r?\n/);
	const posledni = radky.filter((r) => /^## /.test(r)).at(-1);
	await $.fs.write(path, `${stary.trimEnd()}\n\n${posledni === nadpis ? "" : `${nadpis}\n\n`}${redact(zapis)}\n`);
}

const otevrena = (slozka: string): string => `${slozka}/data/otevrena-zmena.json`;

/** Keeps the change for the next session, secrets hidden. */
export async function uloz($: EngineInterface, slozka: string, z: Zmena): Promise<void> {
	await $.fs.write(otevrena(slozka), JSON.stringify(z, (_k, v: unknown) => (typeof v === "string" ? redact(v) : v), 1));
}

/** The change an earlier session left open, without its approval. */
export async function nactiOtevrenou($: EngineInterface, slozka: string): Promise<Zmena | undefined> {
	const path = otevrena(slozka);
	if (!(await $.fs.exists(path))) return undefined;
	let z: Zmena | undefined;
	try {
		z = JSON.parse(await $.fs.read(path)) as Zmena;
	} catch {
		z = undefined;
	}
	if (typeof z?.id !== "string" || typeof z.nazev !== "string" || typeof z.stav !== "string") throw new Error(`${path} nejde přečíst; může v něm být nedokončená změna, uživatel ať se na něj podívá`);
	return obnov(z);
}

const PRIKAZU = 500;

/** Notes a command that touched a watched machine outside any change, so that work from other projects is not lost. */
export async function zapisPrikaz($: EngineInterface, slozka: string, radek: string): Promise<void> {
	const path = `${slozka}/data/prikazy.log`;
	const stare = ((await text($, path)) ?? "").split("\n").filter((r) => r !== "");
	await $.fs.write(path, `${[...stare.slice(1 - PRIKAZU), redact(radek).replace(/\s+/g, " ").slice(0, 400)].join("\n")}\n`);
}
