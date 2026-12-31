// collect.ts — runs one fixed collector script on the target and returns evidence for every check of a step.

import type { EngineInterface } from "claude-code";
import type { Elevated, Os } from "../../types";
import { elevatedOutput } from "./admin";
import { parseCollected, redact } from "./evidence";
import type { Evidence } from "./evidence";
import { intelFor } from "./intel";
import { ADMIN_STEPS, stepOf } from "./schema";
import { rootDir } from "./store";
import { probe, shellFor, sshHint } from "./target";
import type { Target } from "./target";

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** What system the target runs, or why it cannot be reached. */
export async function detectOs($: EngineInterface, t: Target): Promise<{ os: Os } | { chyba: string }> {
	if (t.druh === "local" && (await $.env.get("OS")) === "Windows_NT") return { os: "windows" };
	const host = t.druh === "ssh" ? t.host : "cíl";
	try {
		const r = await $.process.run(probe(t), { timeoutMs: 60_000 });
		const name = r.stdout.trim();
		if (r.exitCode === 0 && name === "Linux") return { os: "linux" };
		if (r.exitCode === 0 && name !== "" && !/^(MINGW|MSYS|CYGWIN)/i.test(name)) return { chyba: `Systém ${name.slice(0, 40)} audit zatím neumí (jen Windows a Linux včetně Synology).` };
		if (t.druh !== "ssh") return { chyba: `Cíl neodpověděl: ${r.stderr.replace(/\0/g, "").trim().slice(0, 300) || r.exitCode}` };
		// 255 is ssh's own failure: the machine was not reached at all.
		if (r.exitCode === 255) return { chyba: `Nepřipojeno. ${sshHint(r.stderr, host)}` };
		const w = await $.process.run(shellFor(t, "windows"), { stdin: "'WINDOWS-OK'", timeoutMs: 60_000 });
		return w.stdout.includes("WINDOWS-OK") ? { os: "windows" } : { chyba: "Nepoznal jsem systém cíle (ani uname, ani PowerShell)." };
	} catch (err) {
		return { chyba: `Cíl neodpověděl: ${message(err).slice(0, 300)}` };
	}
}

/** The container this session runs in, by name: it sees neither the host's users, services nor updates. */
export async function kontejner($: EngineInterface, t: Target, os: Os): Promise<string | undefined> {
	if (t.druh !== "local" || os !== "linux") return undefined;
	const script = 'if [ -f /run/.containerenv ]; then n=$(sed -n \'s/^name="\\(.*\\)"$/\\1/p\' /run/.containerenv); echo "KONTEJNER ${n:-podman}"; elif [ -f /.dockerenv ]; then echo "KONTEJNER $(hostname)"; fi\n';
	const r = await $.process.run(shellFor(t, os), { stdin: script, timeoutMs: 30_000 }).catch(() => undefined);
	return /^KONTEJNER ([A-Za-z0-9][A-Za-z0-9._-]{0,60})$/m.exec(r?.stdout ?? "")?.[1];
}

export async function collect($: EngineInterface, t: Target, os: Os, krok: string, spravce?: Elevated): Promise<Record<string, Evidence>> {
	const step = stepOf(krok);
	if (!step) throw new Error(`neznámý krok ${krok}`);
	const all = (reason: string): Record<string, Evidence> => Object.fromEntries(step.kontroly.map((c) => [c.id, { text: "", nedostupne: reason }]));
	const file = os === "windows" ? "windows.ps1" : "linux.sh";
	const script = (await $.fs.read(`${$.plugin.root}/collectors/${file}`)).replace(/\r\n/g, "\n");
	// `krok` is one of the schema's ids, so nothing from outside enters the script.
	const head = os === "windows" ? `$Krok='${step.id}'\n` : `KROK=${step.id}\n`;
	let raw: { stdout: string; stderr: string; exitCode: number };
	try {
		raw = spravce && ADMIN_STEPS.includes(step.id)
			? { stdout: await elevatedOutput($, spravce, step.id), stderr: "sběrač s právy správce skončil bez výsledku", exitCode: 1 }
			: await $.process.run(shellFor(t, os), { stdin: head + script, timeoutMs: 420_000 });
	} catch (err) {
		return all(`sběr selhal: ${redact(message(err)).slice(0, 300)}`);
	}
	const got = parseCollected(raw.stdout);
	if (!got.uplne && Object.keys(got.kontroly).length === 0 && Object.keys(got.mistni).length === 0) return all(`sběr nic nevrátil (kód ${raw.exitCode}): ${t.druh === "ssh" ? sshHint(raw.stderr, t.host) : redact(raw.stderr).slice(0, 300)}`);
	if (krok === "zranitelnosti" || krok === "podpora") return got.uplne ? intelFor($, krok, got.mistni, os === "linux", `${await rootDir($)}/cache`) : all("sběr se přerušil");
	const ids = Object.keys(got.kontroly);
	return Object.fromEntries(step.kontroly.map((c) => {
		const e = got.kontroly[c.id];
		if (!e) return [c.id, { text: "", nedostupne: got.uplne ? "sběrač kontrolu nevrátil" : "sběr se přerušil" }];
		// The last check of a broken run may be cut in the middle.
		return [c.id, !got.uplne && ids[ids.length - 1] === c.id ? { ...e, nedostupne: "sběr se přerušil" } : e];
	}));
}
