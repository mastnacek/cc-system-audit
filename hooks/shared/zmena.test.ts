// The rules of one change: nothing without a test, a way back and the person's approval of exactly this text.

import { expect, test } from "claude-code/testing";
import type { Zmena } from "../../types";
import { approve, denik, krok, obnov, otisk, postup, propose, readNavrh, smiMenit } from "./zmena";

const input = { zarizeni: "Televize", co: "Kodi čte jinou složku", dopad: "Televize přestane zapisovat", navrat: "Vrátit původní složku", zkouska: "Pustit film", pred: "Film hraje", prikazy: [], citlive: false };
const nova: Zmena = { id: "z1", nazev: "Kodi", zacatek: "2026-01-02 10:00", stav: "zalozena" };
const navrzena = (): Zmena => {
	const r = readNavrh(input);
	if (!r.navrh) throw new Error(r.chyby.join());
	return propose(nova, r.navrh);
};
const schvalena = (): Zmena => approve(navrzena(), otisk(navrzena()), true);
const po = (z: Zmena, akce: string, text = "Film hraje"): Zmena => {
	const r = krok(z, akce, text);
	if (!r.zmena) throw new Error(r.chyba);
	return r.zmena;
};

test("a proposal needs a way back, a test and its result before the change", () => {
	for (const key of ["zarizeni", "co", "dopad", "navrat", "zkouska", "pred"]) {
		const r = readNavrh({ ...input, [key]: " " });
		expect(r.navrh).toBeUndefined();
		expect(r.chyby.join()).toContain(key);
	}
});

test("a change that can cut off access needs a second way in, even when the model does not say so", () => {
	expect(readNavrh({ ...input, citlive: true }).chyby.join()).toContain("druhaCesta");
	for (const co of ["Upravit firewall", "Vypnout SSH", "Zakázat SMB1", "Nové heslo účtu", "Aktualizovat Tailscale"]) expect(readNavrh({ ...input, co }).chyby.join()).toContain("druhaCesta");
	expect(readNavrh({ ...input, prikazy: ["systemctl restart sshd"] }).chyby.join()).toContain("druhaCesta");
	expect(readNavrh({ ...input, co: "Upravit firewall", druhaCesta: "Přihlášení z počítače doma" }).navrh?.citlive).toBe(true);
});

test("nothing starts before the approval, and the approval holds only for the text that was shown", () => {
	expect(krok(navrzena(), "zacit", "").chyba).toContain("neschválil");
	expect(approve(navrzena(), "jiný text", true).stav).toBe("navrzena");
	expect(schvalena().stav).toBe("schvalena");
	const r = readNavrh({ ...input, co: "Něco jiného" });
	expect(propose(schvalena(), r.navrh as never).stav).toBe("navrzena");
	expect(approve(schvalena(), otisk(schvalena()), false).stav).toBe("zrusena");
});

test("a change closes only after the same test was run again", () => {
	const bezi = po(schvalena(), "zacit");
	expect(krok(bezi, "proslo", "Film hraje").chyba).toBeDefined();
	const hotova = po(bezi, "provedeno");
	expect(krok(hotova, "proslo", " ").chyba).toContain("zkoušk");
	expect(po(hotova, "proslo").stav).toBe("overena");
	const spatna = po(hotova, "neproslo", "Film nehraje");
	expect(spatna.stav).toBe("neprosla");
	expect(krok(spatna, "zrusit", "").chyba).toContain("vraceno");
	expect(po(spatna, "vraceno").stav).toBe("overena");
});

test("a change that already touched something cannot be just dropped", () => {
	expect(po(navrzena(), "zrusit").stav).toBe("zrusena");
	expect(krok(po(schvalena(), "zacit"), "zrusit", "").chyba).toBeDefined();
});

test("after a restart the approval is gone, but a change under way still waits for its test", () => {
	expect(obnov(schvalena())?.stav).toBe("navrzena");
	expect(obnov(po(schvalena(), "zacit"))?.stav).toBe("provedena");
	expect(obnov(po(navrzena(), "zrusit"))).toBeUndefined();
	expect(obnov(nova)?.stav).toBe("zalozena");
	const spatna = po(po(po(schvalena(), "zacit"), "provedeno"), "neproslo", "Nehraje");
	expect(smiMenit(spatna)).toBe(true);
	const zpet = obnov(spatna) as Zmena;
	expect(smiMenit(zpet)).toBe(false);
	expect(smiMenit(approve(zpet, otisk(zpet), true))).toBe(true);
});

test("the diary entry says what, the result and the way back", () => {
	const z = po(po(po(schvalena(), "zacit"), "provedeno"), "proslo", "Film i hudba hrají");
	const text = denik(z, "10:15");
	for (const s of ["### 10:15 – Televize: Kodi", "Kodi čte jinou složku", "Film i hudba hrají", "Vrátit původní složku"]) expect(text).toContain(s);
});

test("the panel shows seven steps and exactly one under way", () => {
	expect(postup(nova).length).toBe(7);
	expect(postup(navrzena()).find((k) => k.stav === "ted")?.nazev).toBe("Schválení");
	expect(postup(schvalena()).find((k) => k.stav === "ted")?.nazev).toBe("Provedení změny");
	expect(postup(po(po(schvalena(), "zacit"), "provedeno")).find((k) => k.stav === "ted")?.nazev).toBe("Zkouška po");
});
