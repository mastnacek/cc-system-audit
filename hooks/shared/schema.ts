// schema.ts — the fixed audit procedure: which steps, in which order, and which checks each must answer.
// The one place to add a check; collectors/* must emit the same ids.

import type { Severity, Verdict } from "../../types";

export type Check = { id: string; nazev: string; otazka: string };
export type Step = { id: string; nazev: string; kontroly: readonly Check[] };

const k = (id: string, nazev: string, otazka: string): Check => ({ id, nazev, otazka });

export const STEPS: readonly Step[] = [
	{ id: "identita", nazev: "Identita systému", kontroly: [
		k("system", "Systém a verze", "Jaký systém, verze a role stroje?"),
		k("uzivatel", "Práva auditu", "Pod kým audit běží a co kvůli právům neuvidí?"),
		k("cas", "Čas a běh", "Je čas synchronizovaný a neběží systém dlouho bez restartu?"),
	] },
	{ id: "aktualizace", nazev: "Aktualizace", kontroly: [
		k("cekajici", "Čekající aktualizace", "Chybí bezpečnostní aktualizace? Jak stará je poslední?"),
		k("automaticke", "Automatické aktualizace", "Instalují se opravy samy, nebo je něco vypnulo?"),
		k("restart", "Čekající restart", "Čeká oprava na restart?"),
	] },
	{ id: "zranitelnosti", nazev: "Zranitelnosti", kontroly: [
		k("kev", "Zneužívané chyby (CISA KEV)", "Je tu produkt s aktivně zneužívanou chybou v nainstalované verzi?"),
		k("varovani", "Varování NÚKIB", "Týká se některé aktuální české varování tohoto stroje?"),
	] },
	{ id: "podpora", nazev: "Konec podpory", kontroly: [
		k("system", "Podpora systému", "Dostává systém ještě bezpečnostní opravy?"),
		k("programy", "Podpora programů", "Běží tu programy, kterým podpora skončila?"),
	] },
	{ id: "ochrana", nazev: "Ochrana", kontroly: [
		k("antivirus", "Antivirus a dohled", "Běží ochrana, je aktuální a nic nenašla?"),
		k("oslabeni", "Výjimky a oslabení", "Je ochrana oslabená výjimkami nebo nastavením?"),
		k("firewall", "Firewall", "Je firewall zapnutý a příchozí spojení omezená?"),
	] },
	{ id: "ucty", nazev: "Účty a hesla", kontroly: [
		k("spravci", "Správci", "Kdo má práva správce a měl by je mít?"),
		k("hesla", "Hesla", "Jsou prázdná hesla, automatické přihlášení nebo slabá pravidla?"),
		k("klice", "SSH klíče", "Čí klíče se smí přihlásit?"),
	] },
	{ id: "pristup", nazev: "Přístup ze sítě", kontroly: [
		k("porty", "Otevřené porty", "Co naslouchá do sítě a je to potřeba?"),
		k("vzdaleny", "Vzdálený přístup", "Jsou RDP, SSH a programy pro vzdálenou správu bezpečné?"),
		k("sdileni", "Sdílení", "Co se sdílí, komu a nestarým protokolem?"),
	] },
	{ id: "autostart", nazev: "Co se spouští samo", kontroly: [
		k("sluzby", "Služby", "Je mezi službami neznámá, nepodepsaná nebo zbytečná?"),
		k("ulohy", "Naplánované úlohy", "Spouští některá úloha něco podezřelého?"),
		k("start", "Po spuštění", "Startuje s přihlášením něco neznámého?"),
	] },
	{ id: "data", nazev: "Data a zálohy", kontroly: [
		k("sifrovani", "Šifrování", "Jsou disky šifrované? Hrozí ztráta nebo krádež stroje?"),
		k("zalohy", "Zálohy", "Existuje záloha? Kam a kdy?"),
		k("disky", "Zdraví disků", "Jsou disky zdravé a mají místo?"),
	] },
	{ id: "stopy", nazev: "Stopy napadení", kontroly: [
		k("podezrele", "Podezřelé soubory a procesy", "Jsou tu aktivátory, procesy z dočasných složek nebo jiné stopy?"),
		k("sit", "Síť", "Nejsou změněné hosts, DNS nebo proxy? Kam vedou spojení?"),
		k("udalosti", "Události", "Jsou v záznamech útoky, nové služby nebo mazání stop?"),
	] },
	{ id: "vykon", nazev: "Hardware a výkon", kontroly: [
		k("hardware", "Hardware", "Jaký je procesor, paměť, grafika a disky a co z toho stroj brzdí?"),
		k("zatizeni", "Zatížení", "Co teď vytěžuje procesor, paměť, disk a grafiku?"),
		k("nastaveni", "Nastavení a chyby", "Brzdí stroj nastavení, ovladače, přehřívání nebo chyby hardwaru?"),
	] },
];

/** Steps that read more with administrator rights. `vykon` measures the load, so it runs alone and in its turn. */
export const ADMIN_STEPS: readonly string[] = ["identita", "ochrana", "ucty", "pristup", "autostart", "data", "stopy"];

export const VERDICTS: readonly Verdict[] = ["ok", "nalez", "nezkontrolovano", "netyka_se"];
export const SEVERITIES: readonly Severity[] = ["kriticka", "vysoka", "stredni", "nizka"];

export const stepOf = (id: string): Step | undefined => STEPS.find((s) => s.id === id);
export const checkOf = (step: string, id: string): Check | undefined => stepOf(step)?.kontroly.find((c) => c.id === id);
export const TOTAL_CHECKS = STEPS.reduce((n, s) => n + s.kontroly.length, 0);
