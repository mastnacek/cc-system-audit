// zmena.ts — the rules of one change in the home network, as pure functions: what must be known before it,
// what the person approves, and what has to happen before it may close. No `$`.

import type { Zmena, ZmenaNavrh, ZmenaStav } from "../../types";

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

const POVINNE = {
	zarizeni: "kterého zařízení se změna týká", co: "co přesně se změní", dopad: "co se změní pro lidi a zařízení",
	navrat: "jak změnu vrátit", zkouska: "jak se pozná, že vše funguje", pred: "co zkouška ukázala před změnou",
} as const;

/** Words of a change that can lock everybody out. Too many matches only cost one more sentence. */
const CITLIVE = /firewall|iptables|\bssh|\bsmb|samba|tailscale|\bvpn\b|quickconnect|účet|účt|hesl|passwd|user(?:add|del|mod)|2fa|dvoufáz/i;

/** Reads the model's proposal. All errors at once, so one correction is enough. */
export function readNavrh(input: Record<string, unknown>): { navrh?: ZmenaNavrh; chyby: string[] } {
	const chyby: string[] = [];
	for (const [key, co] of Object.entries(POVINNE)) if (!str(input[key])) chyby.push(`chybí ${key}: ${co}`);
	const prikazy = Array.isArray(input["prikazy"]) ? input["prikazy"].map(str).filter((p) => p !== "") : [];
	const citlive = input["citlive"] === true || CITLIVE.test([str(input["co"]), ...prikazy].join("\n"));
	const druhaCesta = str(input["druhaCesta"]);
	const rozhodnuti = str(input["rozhodnuti"]);
	if (citlive && !druhaCesta) chyby.push("chybí druhaCesta: změna může odříznout přístup, napiš ověřenou druhou cestu dovnitř");
	if (chyby.length > 0) return { chyby };
	return {
		chyby,
		navrh: {
			zarizeni: str(input["zarizeni"]), co: str(input["co"]), dopad: str(input["dopad"]), navrat: str(input["navrat"]), zkouska: str(input["zkouska"]), pred: str(input["pred"]),
			prikazy, citlive, ...(druhaCesta ? { druhaCesta } : {}), ...(rozhodnuti ? { rozhodnuti } : {}),
		},
	};
}

/** The exact text an approval belongs to. */
export const otisk = (z: Zmena): string => JSON.stringify([z.id, z.nazev, z.navrh ?? null]);

/** A new or changed proposal always waits for a new approval. */
export const propose = (z: Zmena, navrh: ZmenaNavrh): Zmena => ({ ...z, navrh, stav: "navrzena", souhlas: false });

/** A change from an earlier session that failed its test: touching the machine again needs a new approval. */
export const cekaNaVraceni = (z: Zmena): boolean => z.stav === "neprosla" && z.souhlas !== true;

/** May commands change the machine now? */
export const smiMenit = (z: Zmena): boolean => z.souhlas === true && (z.stav === "provadi" || z.stav === "neprosla");

/** The person's decision about the text they saw. Only the panel and the typed command call this. */
export function approve(z: Zmena, videny: string, ano: boolean): Zmena {
	if (videny !== otisk(z)) return z;
	if (z.stav === "navrzena") return ano ? { ...z, stav: "schvalena", souhlas: true } : { ...z, stav: "zrusena" };
	if (cekaNaVraceni(z)) return ano ? { ...z, souhlas: true } : z;
	return z.stav === "schvalena" && !ano ? { ...z, stav: "zrusena" } : z;
}

export const AKCE = ["zacit", "provedeno", "proslo", "neproslo", "vraceno", "zrusit"] as const;
type Akce = (typeof AKCE)[number];

/** From which state an action is allowed, and where it leads. */
const PRECHODY: Record<Akce, { z: readonly ZmenaStav[]; na: ZmenaStav; zkouska?: true }> = {
	zacit: { z: ["schvalena"], na: "provadi" },
	provedeno: { z: ["provadi", "neprosla"], na: "provedena" },
	proslo: { z: ["provedena"], na: "overena", zkouska: true },
	neproslo: { z: ["provedena"], na: "neprosla", zkouska: true },
	vraceno: { z: ["provadi", "provedena", "neprosla"], na: "overena", zkouska: true },
	zrusit: { z: ["zalozena", "navrzena", "schvalena"], na: "zrusena" },
};

/** Moves the change on, or says why not. */
export function krok(z: Zmena, akce: string, text: string): { zmena?: Zmena; chyba?: string } {
	const p = AKCE.includes(akce as Akce) ? PRECHODY[akce as Akce] : undefined;
	if (!p) return { chyba: `akce musí být ${AKCE.join(" | ")}` };
	if (!p.z.includes(z.stav)) {
		if (akce === "zacit" && z.stav === "navrzena") return { chyba: "Změnu uživatel ještě neschválil. Schvaluje ji tlačítkem v panelu nebo příkazem /zmena ok. Nic neprováděj." };
		if (akce === "zrusit") return { chyba: `Změna už na zařízení sáhla (${z.stav}). Dokonči ji, nebo ji vrať zpět a použij akci vraceno.` };
		return { chyba: `Změna je ve stavu „${z.stav}“, akce ${akce} teď nejde.` };
	}
	const vysledek = text.trim();
	if (p.zkouska && !vysledek) return { chyba: "Chybí výsledek zkoušky: spusť stejnou zkoušku jako před změnou a napiš, co ukázala." };
	return { zmena: { ...z, stav: p.na, ...(p.zkouska ? { po: vysledek } : {}), ...(p.na === "overena" ? { vysledek: akce === "vraceno" ? "vráceno zpět" : "provedeno" } : {}) } };
}

/** A change read back from disk: an approval never survives, an unfinished change does. */
export function obnov(ulozena: Zmena): Zmena | undefined {
	const z: Zmena = { ...ulozena, souhlas: false };
	if (z.stav === "uzavrena" || z.stav === "zrusena") return undefined;
	if (z.stav === "schvalena") return { ...z, stav: "navrzena" };
	return z.stav === "provadi" ? { ...z, stav: "provedena" } : z;
}

/** The change as an entry of the diary. */
export function denik(z: Zmena, cas: string): string {
	const n = z.navrh;
	if (!n) throw new Error("změna bez návrhu nepatří do deníku");
	return [
		`### ${cas} – ${n.zarizeni}: ${z.nazev}`,
		`- **Co:** ${n.co}`,
		...(n.rozhodnuti ? [`- **Rozhodnutí:** ${n.rozhodnuti}`] : []),
		...n.prikazy.map((p) => `- **Příkaz:** \`${p}\``),
		`- **Dopad:** ${n.dopad}`,
		`- **Zkouška:** ${n.zkouska} Před: ${n.pred} Po: ${z.po ?? "neprovedena"}`,
		`- **Výsledek:** ${z.vysledek ?? z.stav}, ${z.souhlas ? "schváleno majitelem" : "dokončeno v pozdější relaci, souhlas z ní není doložený"}`,
		`- **Jak vrátit:** ${n.navrat}`,
	].join("\n");
}

const KROKY = ["Mapa a deník", "Rozhodnutí", "Zkouška před", "Schválení", "Provedení změny", "Zkouška po", "Zápis do deníku"] as const;
const TED: Record<ZmenaStav, number> = { zalozena: 1, navrzena: 3, schvalena: 4, provadi: 4, provedena: 5, neprosla: 5, overena: 6, uzavrena: 7, zrusena: 7 };

/** The seven steps as the panel lists them. */
export const postup = (z: Zmena): { nazev: string; stav: "hotovo" | "ted" | "ceka" }[] =>
	KROKY.map((nazev, i) => ({ nazev, stav: i < TED[z.stav] ? "hotovo" : i === TED[z.stav] ? "ted" : "ceka" }));
