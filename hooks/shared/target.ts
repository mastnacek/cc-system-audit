// target.ts — which machine is audited and how a script gets there. No shell is built from user text:
// every command is an argument vector, and the target must match a narrow pattern.

import type { Os } from "../../types";

export type Target = { druh: "local" } | { druh: "wsl"; nazev: string } | { druh: "ssh"; host: string; port?: string };

export function parseTarget(text: string): Target | { chyba: string } {
	const t = text.trim();
	if (t === "" || /^(local|localhost|tento|tady)$/i.test(t)) return { druh: "local" };
	const wsl = /^wsl:([A-Za-z0-9][A-Za-z0-9._-]*)$/i.exec(t);
	if (wsl) return { druh: "wsl", nazev: wsl[1] as string };
	const ssh = /^(?:ssh:(?:\/\/)?)?((?:[A-Za-z0-9_][A-Za-z0-9_.-]*@)?(?:[A-Za-z0-9][A-Za-z0-9.-]*|[0-9A-Fa-f]*:[0-9A-Fa-f:]+:[0-9A-Fa-f]*))(?::(\d{1,5}))?$/i.exec(t);
	if (ssh) return { druh: "ssh", host: ssh[1] as string, ...(ssh[2] ? { port: ssh[2] } : {}) };
	return { chyba: `Neplatný cíl „${t}“. Použij local, uzivatel@adresa, uzivatel@adresa:port nebo wsl:Distribuce.` };
}

export const targetName = (t: Target): string =>
	t.druh === "local" ? "tento počítač" : t.druh === "wsl" ? `WSL ${t.nazev}` : t.port ? `${t.host}:${t.port}` : t.host;

/** The target as `parseTarget` reads it back (kept in the audit). */
export const targetKey = (t: Target): string => (t.druh === "local" ? "local" : t.druh === "wsl" ? `wsl:${t.nazev}` : t.port ? `${t.host}:${t.port}` : t.host);

/** Folder name for the target's reports. */
export const slug = (t: Target): string => targetKey(t).toLowerCase().replace(/[^a-z0-9._-]+/g, "_");

// No `$` and no inner double quotes: the line also passes a remote cmd.exe or PowerShell unchanged.
const PS_READ = "[Console]::In.ReadToEnd() | Invoke-Expression";

function ssh(t: { host: string; port?: string }, command: string): string[] {
	// Never answers a prompt and never accepts an unknown host key by itself.
	const opts = ["-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=15"];
	return ["ssh", ...opts, ...(t.port ? ["-p", t.port] : []), "--", t.host, command];
}

/** Runs a PowerShell script from standard input on this computer. */
export const LOCAL_PS: string[] = ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", PS_READ];

/** The command that runs a collector read from standard input. */
export function shellFor(t: Target, os: Os): string[] {
	if (os === "windows") {
		return t.druh === "ssh"
			? ssh(t, `powershell -NoProfile -NonInteractive -Command "${PS_READ}"`)
			: LOCAL_PS;
	}
	if (t.druh === "ssh") return ssh(t, "sh -s");
	if (t.druh === "wsl") return ["wsl.exe", "-d", t.nazev, "-u", "root", "--", "sh", "-s"];
	return ["sh", "-s"];
}

/** Asks a remote machine what it is; Windows has no `uname`. */
export const probe = (t: Target): string[] => (t.druh === "ssh" ? ssh(t, "uname -s") : t.druh === "wsl" ? ["wsl.exe", "-d", t.nazev, "--", "uname", "-s"] : ["uname", "-s"]);

export function sshHint(stderr: string, host: string): string {
	if (/host key verification failed|no .*host key is known/i.test(stderr))
		return `Stroj ${host} ještě není mezi známými. Uživatel ať se k němu jednou připojí ručně (ssh ${host}), ověří otisk klíče a potvrdí ho.`;
	if (/permission denied/i.test(stderr)) return `Přihlášení klíčem k ${host} neprošlo. Audit nezadává hesla: je potřeba SSH klíč (ssh-copy-id) nebo ssh-agent.`;
	return stderr.trim().slice(0, 400) || "bez hlášky";
}
