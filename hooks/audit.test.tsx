// The whole plugin over a pretend machine: one audit from start to a repaired task, the lock, the panel.

import { expect, mock, test } from "claude-code/testing";
import { STEPS } from "./shared/schema";

const P = "mcp__cc-system-audit__";
const clean = (p: string) => p.replace(/\\/g, "/").replace(/^[A-Za-z]:/, "");

type World = { files: Record<string, string>; uac: boolean; broken: Set<string>; fixed: boolean; argv: string[][]; panes: string[]; prompts: string[]; tools: string[]; elevated: string[] };

function world(on: never, box?: string): World {
	const w: World = { files: {}, uac: true, broken: new Set(), fixed: false, argv: [], panes: [], prompts: [], tools: [], elevated: [] };
	const hook = on as (event: string, fn: ($: never, e: never) => unknown) => void;
	mock.clock(on, { now: Date.parse("2026-12-23T20:00:00Z") });
	hook("env.get", (_$, e: { name: string }) => ({ value: (box ? { HOME: "/home/jan" } as Record<string, string> : { OS: "Windows_NT", USERPROFILE: "C:\\Users\\jan" } as Record<string, string>)[e.name] }));
	hook("fs.read", (_$, e: { path: string }) => {
		const p = clean(e.path);
		if (p.endsWith("/collectors/linux.sh")) return { value: "# script" };
		if (p.endsWith("/collectors/windows.ps1")) return { value: "# script" };
		if (p.endsWith("/collectors/spravce.ps1")) return { value: "# spravce" };
		const key = p.replace(/\/[^/]+\/\.\.\//, "/");
		if (!(key in w.files)) throw new Error("ENOENT");
		return { value: w.files[key] };
	});
	hook("fs.write", (_$, e: { path: string; text: string }) => {
		w.files[clean(e.path).replace(/\/[^/]+\/\.\.\//, "/")] = e.text;
		return { value: undefined };
	});
	hook("fs.stat", () => {
		throw new Error("ENOENT");
	});
	hook("http.fetch", (_$, e: { url: string }) => ({
		value: { status: 200, ok: true, headers: {}, text: e.url.includes("nukib") ? "<rss></rss>" : e.url.includes("cisa") ? '{"vulnerabilities":[]}' : '{"result":[{"name":"windows","label":"Windows","category":"os","releases":[{"name":"11-24h2-w","eolFrom":"2026-10-13","isEol":true,"latest":{"name":"10.0.26100"}}]}]}' },
	}));
	hook("process.run", (_$, e: { argv: string[]; init?: { stdin?: string } }) => {
		w.argv.push(e.argv);
		const stdin = e.init?.stdin ?? "";
		const out = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: "", isStdoutTruncated: false, isStderrTruncated: false } });
		if (box && e.argv[0] === "uname") return out("Linux\n");
		if (box && stdin.includes("KONTEJNER")) return out(`KONTEJNER ${box}\n`);
		if (box && !stdin.startsWith("KROK=")) return out("MA-PRAVA\n");
		if (stdin.startsWith("$Skript=")) return out(w.uac ? "SPUSTENO 77 C:\\ProgramData\\cc-system-audit-0\n" : "ODMITNUTO zruseno uzivatelem\n");
		if (stdin.startsWith("Remove-Item")) return out("");
		const krok = /(?:\$Krok='|audit-0' '|^KROK=)(\w+)/.exec(stdin)?.[1] ?? "";
		if (stdin.includes("audit-0'")) w.elevated.push(krok);
		const step = STEPS.find((s) => s.id === krok);
		const body = krok === "zranitelnosti" || krok === "podpora"
			? "@@LOCAL programy\nTajnyProgram\t1.0\tFirma\n@@LOCAL system\nID=windows\nBUILD=10.0.26100\nVERSION_ID=24H2\nEDITION=Professional\n"
			: (step?.kontroly ?? []).map((c) => `@@CHECK ${c.id}\n${c.id === "firewall" ? `Public: zapnuto ${w.fixed ? "True" : "False"}` : `hodnota ${c.id}`}\n`).join("");
		return { value: { exitCode: 0, stdout: w.broken.has(krok) ? "" : `${body}@@END\n`, stderr: "", isStdoutTruncated: false, isStderrTruncated: false } };
	});
	hook("tool.register", (_$, e: { name: string }) => {
		w.tools.push(e.name);
		return { value: { tool: `${P}${e.name}` } };
	});
	hook("command.register", (_$, e: { name: string }) => ({ value: { command: e.name } }));
	hook("ui.open", (_$, e: { id: string }) => {
		w.panes.push(e.id);
		return { value: { isPlaced: true } };
	});
	hook("prompt.submit", (_$, e: { text: string }) => {
		w.prompts.push(e.text);
		return { text: e.text };
	});
	hook("session.start", (_$, e: { cwd: string }) => ({ cwd: e.cwd }));
	hook("tool.call", () => ({ result: {}, text: "ran" }));
	return w;
}

type Answer = { deny?: string; text?: string; result?: unknown };
type Host = { session: { start: (a: unknown) => Promise<unknown> }; tool: { call: (a: unknown) => Promise<Answer>; run: (a: unknown) => Promise<Answer> }; command: { run: (a: unknown) => Promise<{ text?: string }> }; ui: { mount: (a: unknown) => Promise<{ find: (q: unknown) => Promise<{ text?: string } | undefined>; press: (q: unknown) => Promise<unknown>; unmount: () => Promise<void> }> } };

const drive = ($: unknown) => {
	const h = $ as Host;
	const call = async (name: string, input: Record<string, unknown> = {}) => {
		const r = await (name === "audit_start" ? h.tool.run : h.tool.call)({ tool: `${P}${name}`, ...input });
		return r.deny !== undefined ? `ODMÍTNUTO: ${r.deny}` : String(r.result);
	};
	const command = async (args: string) => (await h.command.run({ command: "system-audit", args, origin: { kind: "composer" }, presentation: { isFullscreen: false, columns: 80 } })).text ?? "";
	const pane = () => h.ui.mount({ plugin: "cc-system-audit", surface: "terminal", component: "Pane", requestId: "audit", props: { title: "Audit", isFocused: false, bodyColumns: 60, placement: "dock", scroll: { offset: 0, bodyRows: 40 }, view: {} } });
	return { h, call, command, pane };
};

/** Answers a step the way an honest model would: quotes the evidence, the firewall is the finding. */
function submission(krok: string, evidence: string) {
	const part = (id: string) => new RegExp(`<dukaz kontrola="${id}">\\n([^\\n]*)`).exec(evidence)?.[1] ?? "";
	const checks = STEPS.find((s) => s.id === krok)?.kontroly ?? [];
	return {
		krok,
		kontroly: checks.map((c) => ({ id: c.id, verdikt: c.id === "firewall" ? "nalez" : new RegExp(`"${c.id}">[\\s\\S]*?</dukaz>\\nNEÚPLNÉ`).test(evidence) ? "nezkontrolovano" : "ok", souhrn: "Popis.", dukaz: part(c.id) })),
		nalezy: krok === "ochrana" ? [{ kontrola: "firewall", nazev: "Firewall je vypnutý", zavaznost: "vysoka", dukaz: "Public: zapnuto False", dopad: "Stroj je otevřený.", oprava: { postup: ["Zapnout firewall"], prikaz: "Set-NetFirewallProfile -Enabled True", overeni: "Public: zapnuto True", spravce: true } }] : [],
	};
}

test("an audit runs step by step, locks the shell, makes tasks and closes one only after a new check", async ($, on) => {
	const w = world(on as never);
	const { h, call, command, pane } = drive($);
	await h.session.start({ cwd: "/", surface: "terminal", isInteractive: true });
	expect(w.tools.length).toBe(6);

	expect(await call("audit_collect", { krok: "identita" })).toContain("Žádný audit");
	expect(await call("audit_start", { cil: "nas; rm -rf /" })).toContain("Neplatný cíl");
	expect(await call("audit_start", { cil: "local" })).toContain("Audit začal");
	expect(w.panes).toContain("audit");
	expect(await call("audit_start", { cil: "local" })).toContain("ještě běží");

	expect((await h.tool.call({ tool: "Bash", command: "ls" })).deny).toContain("zamčený");
	expect((await h.tool.call({ tool: "Read", file_path: "/x" })).deny).toBeUndefined();
	expect(await call("audit_collect", { krok: "stopy" })).toContain("Pořadí kroků je pevné");
	expect(await call("audit_submit", { krok: "identita", kontroly: [], nalezy: [] })).toContain("nemá sebrané důkazy");
	expect(await call("audit_finish", { souhrn: "hotovo" })).toContain("nejde uzavřít");

	for (const s of STEPS) {
		const evidence = await call("audit_collect", { krok: s.id });
		expect(evidence.includes("TajnyProgram")).toBe(false);
		if (s.id === "identita") {
			expect(await call("audit_submit", { krok: s.id, kontroly: [], nalezy: [] })).toContain("neodpovídá schématu");
			const ui = await pane();
			expect((await ui.find({ type: "Text", text: /▶ 1\. Identita systému · vyhodnocuji/ }))?.text).toBeDefined();
			expect((await ui.find({ type: "Text", text: /☐ 11\. Hardware a výkon/ }))?.text).toBeDefined();
			await ui.unmount();
		}
		expect(await call("audit_submit", submission(s.id, evidence))).toContain("uzavřen");
	}
	const end = await call("audit_finish", { souhrn: "Firewall je vypnutý." });
	expect(end).toContain("1. [navrzeno] (vysoka) Firewall je vypnutý");
	const report = Object.entries(w.files).find(([p]) => p.endsWith("report.md"))?.[1] ?? "";
	expect(report).toContain("### 1. Firewall je vypnutý");
	expect(report).toContain("Zkontrolováno 31 z 31");
	expect(w.elevated).toEqual(["identita", "ochrana", "ucty", "pristup", "autostart", "data", "stopy"]);

	expect((await h.tool.call({ tool: "Bash", command: "ls" })).deny).toBeUndefined();
	expect(await call("audit_fix", { ukol: 1, akce: "zacit" })).toContain("neschválil");
	const ui = await pane();
	const task = /^1\. \[(\w+)\]/m;
	const state = async () => task.exec(await call("audit_status"))?.[1];
	await ui.press({ key: "vse" });
	expect(await state()).toBe("navrzeno"); // the first press only asks
	await ui.press({ key: "vse-ne" });
	expect(await state()).toBe("navrzeno");
	await ui.press({ key: "vse" });
	await ui.press({ key: "vse-ano" });
	expect(await state()).toBe("schvaleno");
	await ui.press({ key: "zpet1" });
	expect(await state()).toBe("navrzeno");
	await command("ok 1");
	await command("ne vse");
	expect(await state()).toBe("odmitnuto");
	await command("ok 1");
	await ui.press({ key: "zpet1" });
	await ui.press({ key: "ano1" });
	await ui.press({ key: "opravit" });
	await ui.unmount();
	expect(w.prompts.length).toBe(1);
	expect(await call("audit_fix", { ukol: 1, akce: "zacit" })).toContain("Set-NetFirewallProfile");
	expect(await call("audit_fix", { ukol: 1, akce: "hotovo", dukaz: "Public: zapnuto True" })).toContain("ověření");
	w.fixed = true;
	expect(await call("audit_fix", { ukol: 1, akce: "overit" })).toContain("Public: zapnuto True");
	expect(await call("audit_fix", { ukol: 1, akce: "hotovo", dukaz: "Public: zapnuto False" })).toContain("citace");
	expect(await call("audit_fix", { ukol: 1, akce: "hotovo", dukaz: "Public: zapnuto True" })).toContain("[hotovo]");

	// The second audit knows the first.
	expect(await call("audit_start", { cil: "local" })).toContain("Audit začal");
	expect(await command("stop")).toContain("zrušen");
	expect((await h.tool.call({ tool: "Bash", command: "ls" })).deny).toBeUndefined();
});

test("without administrator rights the audit starts only when the person asks for an incomplete one", async ($, on) => {
	const w = world(on as never);
	w.uac = false;
	const { h, call } = drive($);
	await h.session.start({ cwd: "/", surface: "terminal", isInteractive: true });
	expect(await call("audit_start", { cil: "local" })).toContain("klikne na Ano");
	expect(await call("audit_collect", { krok: "identita" })).toContain("Žádný audit");
	expect(await call("audit_start", { cil: "local", bez_spravce: true })).toContain("BEZ práv správce");
	expect(await call("audit_collect", { krok: "identita" })).toContain("hodnota system");
	expect(w.elevated).toEqual([]);
});

test("a step that cannot be collected ends as unchecked, never as ok", async ($, on) => {
	const w = world(on as never);
	w.broken.add("identita");
	const { h, call } = drive($);
	await h.session.start({ cwd: "/", surface: "terminal", isInteractive: true });
	await call("audit_start", { cil: "local" });
	const evidence = await call("audit_collect", { krok: "identita" });
	expect(evidence).toContain("sběr nic nevrátil");
	const claim = submission("identita", evidence);
	expect(await call("audit_submit", { ...claim, kontroly: claim.kontroly.map((c) => ({ ...c, verdikt: "ok", dukaz: "vše v pořádku" })) })).toContain("neúplný");
	expect(await call("audit_submit", claim)).toContain("uzavřen");
});

test("in a container the audit says it does not see the computer and keeps its own history", async ($, on) => {
	const w = world(on as never, "Vyvoj-box");
	const { h, call } = drive($);
	await h.session.start({ cwd: "/", surface: "terminal", isInteractive: true });
	const start = await call("audit_start", { cil: "local" });
	expect(start).toContain("POZOR: tato relace běží v kontejneru „Vyvoj-box“");
	expect(start).toContain("tento počítač (kontejner Vyvoj-box)");
	expect(Object.keys(w.files).some((p) => p.includes("/local-kontejner-vyvoj-box/"))).toBe(true);
	expect(await call("audit_collect", { krok: "identita" })).toContain("hodnota system");
});
