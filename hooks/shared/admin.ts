// admin.ts — administrator rights for the collector, never for the agent.
//   this Windows computer   one UAC prompt; the elevated process runs only collectors/windows.ps1 (checked by hash)
//   WSL                     runs as root (`wsl -u root`, which this Windows user may do anyway)
//   Linux, SSH              root or passwordless sudo; otherwise the person is told how to allow it

import type { EngineInterface } from "claude-code";
import type { Elevated, Os } from "../../types";
import { ADMIN_STEPS } from "./schema";
import { LOCAL_PS, shellFor } from "./target";
import type { Target } from "./target";

const quote = (s: string): string => `'${s.replace(/'/g, "''")}'`;
const message = (err: unknown): string => (err instanceof Error ? err.message : String(err)).slice(0, 200);

/** Shows the UAC prompt. `{}` = this process already has the rights. */
export async function elevate($: EngineInterface, steps: readonly string[]): Promise<{ spravce?: Elevated } | { chyba: string }> {
	const dir = `${$.plugin.root}/collectors`;
	const script = (await $.fs.read(`${dir}/spravce.ps1`)).replace(/\r\n/g, "\n");
	try {
		const r = await $.process.run(LOCAL_PS, { stdin: `$Skript=${quote(`${dir}/windows.ps1`)}\n$Kroky=@(${steps.map(quote).join(",")})\n${script}`, timeoutMs: 200_000 });
		const out = r.stdout.trim();
		if (out === "UZ-SPRAVCE") return {};
		const m = /^SPUSTENO (\d+) (.+)$/m.exec(out);
		return m ? { spravce: { pid: Number(m[1]), slozka: (m[2] as string).trim() } } : { chyba: out.replace(/^ODMITNUTO /, "").slice(0, 200) || r.stderr.trim().slice(0, 200) || "bez hlášky" };
	} catch (err) {
		return { chyba: message(err) };
	}
}

/** Waits for the elevated process to finish a step and returns its output; empty when it ended without it. */
export async function elevatedOutput($: EngineInterface, s: Elevated, step: string): Promise<string> {
	const wait = `[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$f = Join-Path ${quote(s.slozka)} '${step}.txt'
while (-not (Test-Path -LiteralPath $f) -and (Get-Process -Id ${s.pid} -ErrorAction SilentlyContinue)) { Start-Sleep -Milliseconds 300 }
if (Test-Path -LiteralPath $f) { [Console]::Out.Write([IO.File]::ReadAllText($f)) }`;
	return (await $.process.run(LOCAL_PS, { stdin: wait, timeoutMs: 420_000 })).stdout;
}

/** Removes the evidence folder; the saved audit has its own copy. */
export async function dropElevated($: EngineInterface, s: Elevated): Promise<void> {
	await $.process.run(LOCAL_PS, { stdin: `Remove-Item -LiteralPath ${quote(s.slozka)} -Recurse -Force -ErrorAction SilentlyContinue`, timeoutMs: 60_000 }).catch(() => undefined);
}

/** Rights before the first step: what to keep in the audit, or why it should not start. */
export async function rightsFor($: EngineInterface, t: Target, os: Os): Promise<{ spravce?: Elevated } | { chyba: string }> {
	if (t.druh === "wsl") return {};
	if (t.druh === "local" && os === "windows") {
		const r = await elevate($, ADMIN_STEPS);
		return "chyba" in r ? { chyba: `Práva správce nebyla povolena (${r.chyba}). Bez nich chybí výjimky Defenderu, neúspěšná přihlášení, SSH klíče, odběry WMI i část úloh. Řekni uživateli, ať v okně Windows klikne na Ano, a spusť audit_start znovu.` } : r;
	}
	const ask = os === "windows"
		? "if (([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { 'MA-PRAVA' }"
		: 'if [ "$(id -u)" = 0 ] || sudo -n true 2>/dev/null; then echo MA-PRAVA; fi\n';
	const r = await $.process.run(shellFor(t, os), { stdin: ask, timeoutMs: 60_000 }).catch(() => undefined);
	if (r?.stdout.includes("MA-PRAVA")) return {};
	return { chyba: os === "windows"
		? "Účet na cílovém stroji nemá práva správce. Přihlas se účtem správce."
		: `Účet na cíli nemá práva správce bez hesla a audit hesla nezadává. Uživatel může sudo povolit dočasně, na cíli spustí:\necho "$(id -un) ALL=(ALL) NOPASSWD: ALL" | sudo tee /etc/sudoers.d/cc-system-audit && sudo chmod 440 /etc/sudoers.d/cc-system-audit\nPo auditu to HNED zruší: sudo rm /etc/sudoers.d/cc-system-audit\nPak spusť audit_start znovu.` };
}
