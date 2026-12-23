// report.ts — the finished audit as Markdown, always in the same order of sections.

import type { Audit, Severity } from "../../types";
import { SEVERITIES, STEPS, TOTAL_CHECKS, checkOf, stepOf } from "./schema";
import { allFindings } from "./engine";

const MARK = { ok: "✅", nalez: "⚠️", nezkontrolovano: "❔", netyka_se: "➖" } as const;
const SEV: Record<Severity, string> = { kriticka: "🔴 kritická", vysoka: "🟠 vysoká", stredni: "🟡 střední", nizka: "🔵 nízká" };

export function counts(a: Audit): { nalezy: Record<Severity, number>; overeno: number; nezkontrolovano: number } {
	const nalezy = { kriticka: 0, vysoka: 0, stredni: 0, nizka: 0 };
	for (const { nalez } of allFindings(a)) nalezy[nalez.zavaznost]++;
	const all = a.kroky.flatMap((k) => k.kontroly);
	const nezkontrolovano = all.filter((c) => c.verdikt === "nezkontrolovano").length;
	return { nalezy, nezkontrolovano, overeno: all.length - nezkontrolovano };
}

const cell = (s: string): string => s.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
const fence = (s: string): string => `\`\`\`\n${s.replace(/```/g, "'''")}\n\`\`\``;

export function toMarkdown(a: Audit): string {
	const c = counts(a);
	const out = [`# Audit systému: ${a.cil}`, "", `${a.zacatek} – ${a.konec ?? "nedokončeno"} · ${a.os}`, "", "## Verdikt", "", a.souhrn ?? "", "",
		`Nálezy: ${SEVERITIES.map((s) => `${SEV[s]} ${c.nalezy[s]}`).join(" · ")}`, `Zkontrolováno ${c.overeno} z ${TOTAL_CHECKS} kontrol.`, ""];
	if (a.zmeny && a.zmeny.length > 0) {
		out.push(`## Změny od ${a.predchozi ?? "minule"}`, "");
		for (const [z, label] of [["nove", "Nově"], ["vyreseno", "Vyřešeno"], ["trva", "Trvá"]] as const) {
			const mine = a.zmeny.filter((x) => x.zmena === z).map((x) => x.kontrola);
			if (mine.length > 0) out.push(`- **${label}:** ${mine.join(", ")}`);
		}
		out.push("");
	}
	out.push("## Úkoly", "");
	if (a.ukoly.length === 0) out.push("Žádné.", "");
	for (const t of a.ukoly) {
		const o = t.nalez.oprava;
		out.push(`### ${t.cislo}. ${t.nalez.nazev}`, "", `- **Závažnost:** ${SEV[t.nalez.zavaznost]}`, `- **Stav:** ${t.stav}${t.poznamka ? ` (${t.poznamka})` : ""}`, `- **Kontrola:** ${t.krok}.${t.nalez.kontrola}`, `- **Důkaz:** ${cell(t.nalez.dukaz)}`, `- **Dopad:** ${t.nalez.dopad}`, "", ...o.postup.map((p, i) => `${i + 1}. ${p}`), "");
		if (o.prikaz) out.push(o.spravce ? "Příkaz (jako správce):" : "Příkaz:", "", fence(o.prikaz), "");
		if (o.navrat) out.push(`Návrat zpět: ${o.navrat}`, "");
		out.push(`Ověření: ${o.overeni}${t.vysledek ? ` → ${t.vysledek}` : ""}`, "");
	}
	out.push("## Kontroly", "");
	for (const s of STEPS) {
		out.push(`### ${stepOf(s.id)?.nazev}`, "", "| | Kontrola | Zjištění | Důkaz |", "|---|---|---|---|");
		for (const r of a.kroky.find((k) => k.id === s.id)?.kontroly ?? []) out.push(`| ${MARK[r.verdikt]} | ${checkOf(s.id, r.id)?.nazev} | ${cell(r.souhrn)} | ${cell(r.dukaz)} |`);
		out.push("");
	}
	out.push("❔ znamená nezkontrolováno, ne v pořádku. Audit nedokazuje, že stroj není napadený.", "");
	return out.join("\n");
}
