// One change over a pretend project folder: map, proposal, the person's approval, the guard, the test, the diary.

import { expect, mock, test } from "claude-code/testing";

const P = "mcp__cc-system-audit__";
const options = { slozka: "/projekt", stroje: "nas.test, 192.0.2.10" };
type World = { files: Record<string, string>; denikPada: boolean; tools: string[]; prompts: string[]; ran: string[]; toasts: string[] };

function world(on: never, files: Record<string, string> = {}): World {
	const w: World = { files: { "/projekt/NAS_map.md": "# Mapa\npassword: tajne123", "/projekt/zmeny.md": "# Deník\n\n## 2026-01-01\n\nstarý zápis\n", ...files }, denikPada: false, tools: [], prompts: [], ran: [], toasts: [] };
	const hook = on as (event: string, fn: ($: never, e: never) => unknown) => void;
	mock.clock(on, { now: Date.parse("2026-01-02T12:00:00Z") });
	hook("env.get", () => ({ value: undefined }));
	hook("fs.read", (_$, e: { path: string }) => {
		if (!(e.path in w.files)) throw new Error("ENOENT");
		return { value: w.files[e.path] };
	});
	hook("fs.exists", (_$, e: { path: string }) => ({ value: e.path in w.files }));
	hook("fs.write", (_$, e: { path: string; text: string }) => {
		if (w.denikPada && e.path.endsWith("zmeny.md")) throw new Error("EACCES");
		w.files[e.path] = e.text;
		return { value: undefined };
	});
	hook("tool.register", (_$, e: { name: string }) => {
		w.tools.push(e.name);
		return { value: { tool: `${P}${e.name}` } };
	});
	hook("command.register", (_$, e: { name: string }) => ({ value: { command: e.name } }));
	hook("ui.open", () => ({ value: { isPlaced: true } }));
	hook("ui.toast", (_$, e: { text: string }) => {
		w.toasts.push(e.text);
		return { value: undefined };
	});
	hook("prompt.submit", (_$, e: { text: string }) => {
		w.prompts.push(e.text);
		return { text: e.text };
	});
	hook("session.start", (_$, e: { cwd: string }) => ({ cwd: e.cwd }));
	hook("tool.call", (_$, e: { command?: string }) => {
		w.ran.push(e.command ?? "");
		return { result: {}, text: "ran" };
	});
	return w;
}

type Answer = { deny?: string; result?: unknown; context?: string[] };
type Host = { session: { start: (a: unknown) => Promise<unknown> }; tool: { call: (a: unknown) => Promise<Answer> }; command: { run: (a: unknown) => Promise<{ text?: string }> }; ui: { mount: (a: unknown) => Promise<{ find: (q: unknown) => Promise<{ text?: string } | undefined>; press: (q: unknown) => Promise<unknown>; unmount: () => Promise<void> }> } };

async function drive($: unknown) {
	const h = $ as Host;
	await h.session.start({ cwd: "/", surface: "terminal", isInteractive: true });
	const call = async (name: string, input: Record<string, unknown> = {}) => {
		const r = await h.tool.call({ tool: `${P}${name}`, ...input });
		return r.deny !== undefined ? `ODMÍTNUTO: ${r.deny}` : String(r.result);
	};
	const bash = async (command: string) => (await h.tool.call({ tool: "Bash", command })).deny;
	const command = async (args: string, kind = "composer") => (await h.command.run({ command: "zmena", args, origin: { kind }, presentation: { isFullscreen: false, columns: 80 } })).text ?? "";
	const pane = () => h.ui.mount({ plugin: "cc-system-audit", surface: "terminal", component: "Pane", requestId: "zmena", props: { title: "Změna", isFocused: false, bodyColumns: 60, placement: "dock", scroll: { offset: 0, bodyRows: 40 }, view: {} } });
	return { h, call, bash, command, pane };
}

const navrh = { zarizeni: "Televize", co: "Kodi čte jinou složku", dopad: "Nic", navrat: "Vrátit původní složku", zkouska: "Pustit film.", pred: "Film hraje, token=abcdef123456" };

test("one change goes from the map to the diary, and only the person lets it touch the machine", { options }, async ($, on) => {
	const w = world(on as never);
	const { h, call, bash, command, pane } = await drive($);
	expect(w.tools).toContain("zmena_start");
	expect(await call("zmena_navrh", navrh)).toContain("Žádná změna");
	const start = await call("zmena_start", { nazev: "Kodi" });
	for (const s of ["# Mapa", "starý zápis", "SOUBOR CHYBÍ"]) expect(start).toContain(s);
	expect(start.includes("tajne123")).toBe(false);
	expect(await call("zmena_start", { nazev: "Druhá" })).toContain("Jedna změna naráz");
	expect(await call("zmena_navrh", { ...navrh, navrat: "" })).toContain("navrat");
	expect(await bash("ssh nas.test 'ls /data'")).toBeUndefined();
	expect(await bash("ssh nas.test 'rm /data/x'")).toContain("může zařízení změnit");
	expect(await bash("rm /tmp/x")).toBeUndefined();
	const vstup = async () => (await h.tool.call({ tool: "mcp__dc__interact_with_process", pid: 1, input: "rm x" })).deny;
	expect(await vstup()).toBeUndefined();
	await h.tool.call({ tool: "mcp__dc__start_process", command: "ssh nas.test" });
	expect(await vstup()).toContain("může držet spojení");

	expect(await call("zmena_navrh", navrh)).toContain("Čeká se na schválení");
	expect(await call("zmena_krok", { akce: "zacit" })).toContain("neschválil");
	for (const kind of ["plugin", "sdk", "peer", "bridge"]) expect(await command("ok", kind)).toContain("Schvaluje jen uživatel");

	// An approval belongs to one text: the changed proposal waits again.
	expect(await command("ok")).toContain("Tohle schvaluješ");
	expect(await call("zmena_stav")).toContain("(navrzena)");
	expect(await command("ok")).toContain("Schváleno");
	expect(await call("zmena_stav")).toContain("(schvalena)");
	await call("zmena_navrh", { ...navrh, co: "Kodi čte třetí složku" });
	expect(await call("zmena_krok", { akce: "zacit" })).toContain("neschválil");
	await call("zmena_navrh", navrh);

	const ui = await pane();
	expect((await ui.find({ type: "Text", text: /▶ 4\. Schválení/ }))?.text).toBeDefined();
	await ui.press({ key: "ano" });
	await ui.unmount();
	expect(w.prompts.at(-1)).toContain("schválené změně");
	expect(await bash("ssh nas.test 'rm /data/x'")).toContain("může zařízení změnit");
	await call("zmena_krok", { akce: "zacit" });
	expect(await bash("ssh nas.test 'rm /data/x'")).toBeUndefined();
	await call("zmena_krok", { akce: "provedeno" });
	expect(await bash("ssh nas.test 'rm /data/x'")).toContain("může zařízení změnit");
	expect(await call("zmena_krok", { akce: "proslo" })).toContain("Chybí výsledek");

	w.denikPada = true;
	expect(await call("zmena_krok", { akce: "proslo", vysledek: "Film hraje" })).toContain("deník se nepodařilo zapsat");
	w.denikPada = false;
	expect(await call("zmena_krok", { akce: "proslo", vysledek: "Film hraje" })).toContain("uzavřená");
	const denik = w.files["/projekt/zmeny.md"] ?? "";
	for (const s of ["starý zápis", "## 2026-01-02", "Televize: Kodi", "Po: Film hraje", "Vrátit původní složku"]) expect(denik).toContain(s);
	expect(Object.values(w.files).join().includes("abcdef123456")).toBe(false);
	expect(await call("zmena_start", { nazev: "Další" })).toContain("(zalozena)");
});

test("a dropped change says that nothing changed", { options }, async ($, on) => {
	world(on as never);
	const { call } = await drive($);
	await call("zmena_start", { nazev: "Kodi" });
	expect(await call("zmena_krok", { akce: "zrusit" })).toContain("nic nezměnilo");
	expect(await call("zmena_stav")).toContain("Žádná změna");
});

test("a second change on the same day shares the heading", { options }, async ($, on) => {
	const w = world(on as never);
	const { call, command } = await drive($);
	for (const nazev of ["První", "Druhá"]) {
		await call("zmena_start", { nazev });
		await call("zmena_navrh", navrh);
		await command("ok");
		expect(await command("ok")).toContain("Schváleno");
		await call("zmena_krok", { akce: "zacit" });
		await call("zmena_krok", { akce: "provedeno" });
		await call("zmena_krok", { akce: "neproslo", vysledek: "Nehraje" });
		await call("zmena_krok", { akce: "vraceno", vysledek: "Zase hraje" });
	}
	const denik = w.files["/projekt/zmeny.md"] ?? "";
	expect(denik.split("## 2026-01-02").length).toBe(2);
	expect(denik).toContain("vráceno zpět");
});

test("a new session keeps the change but not the approval", { options }, async ($, on) => {
	const z = { id: "z", nazev: "Kodi", zacatek: "x", stav: "schvalena", navrh: { ...navrh, prikazy: [], citlive: false } };
	const w = world(on as never, { "/projekt/data/otevrena-zmena.json": JSON.stringify(z) });
	const { call, bash } = await drive($);
	expect(w.toasts.join()).toContain("není dokončená");
	expect(await bash("rsync -a x/ nas.test:/x/")).toBeUndefined(); // another project works on
	expect(await call("zmena_stav")).toContain("(navrzena)");
	expect(await bash("rsync -a x/ nas.test:/x/")).toContain("může zařízení změnit");
	expect(await call("zmena_krok", { akce: "zacit" })).toContain("neschválil");
});

test("with no change open other projects work on, with a private note and one reminder in the browser", { options }, async ($, on) => {
	const w = world(on as never);
	const { h, bash } = await drive($);
	expect(await bash("rsync -a dist/ jan@nas.test:/x/")).toBeUndefined();
	expect(await bash("ssh nas.test ls")).toBeUndefined();
	expect((w.files["/projekt/data/prikazy.log"] ?? "").trim().split("\n").length).toBe(1);
	const jdi = async (url: string) => (await h.tool.call({ tool: "mcp__claude-in-chrome__navigate", url })).context?.join() ?? "";
	expect(await jdi("https://example.org/")).toBe("");
	expect(await jdi("http://192.0.2.10/admin")).toContain("zmena_start");
	expect(await jdi("http://192.0.2.10/admin")).toBe("");
});

test("without a project folder nothing of the network part is there", async ($, on) => {
	const w = world(on as never);
	const { bash } = await drive($);
	expect(w.tools.filter((t) => t.startsWith("zmena")).length).toBe(0);
	expect(await bash("ssh nas.test 'rm x'")).toBeUndefined();
	expect(w.files["/projekt/data/prikazy.log"]).toBeUndefined();
});

test("a change that failed in an earlier session is neither overwritten nor touched without a new approval", { options }, async ($, on) => {
	const z = { id: "z", nazev: "Kodi", zacatek: "x", stav: "neprosla", souhlas: true, navrh: { ...navrh, prikazy: [], citlive: false } };
	const w = world(on as never, { "/projekt/data/otevrena-zmena.json": JSON.stringify(z) });
	const { call, bash, pane } = await drive($);
	expect(await call("zmena_start", { nazev: "Nová" })).toContain("nedokončená změna");
	expect(await bash("ssh nas.test 'rm x'")).toContain("může zařízení změnit");
	const ui = await pane();
	await ui.press({ key: "vratit" });
	await ui.unmount();
	expect(await bash("ssh nas.test 'rm x'")).toBeUndefined();
	expect(await call("zmena_krok", { akce: "vraceno", vysledek: "Hraje" })).toContain("uzavřená");
	w.files["/projekt/data/otevrena-zmena.json"] = "{poškozeno";
	expect(await call("zmena_start", { nazev: "Nová" })).toContain("nejde přečíst");
});

test("passwords from the map never reach the model", { options }, async ($, on) => {
	world(on as never, { "/projekt/NAS_map.md": "**Heslo:** Tajne1\n| heslo | Tajne2 |\ncurl -u jan:Tajne3 x\nAuthorization: Bearer Tajne4\nsshpass -p Tajne5 ssh x\n?_sid=Tajne6\nsynouser --add jan Tajne7" });
	const { call } = await drive($);
	const t = await call("zmena_start", { nazev: "Kodi" });
	expect(/Tajne\d/.exec(t)?.[0]).toBeUndefined();
});
