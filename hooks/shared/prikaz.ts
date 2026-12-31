// prikaz.ts — does a shell command reach a watched machine, and does it only read there? A short list of
// reading programs; everything else counts as a change. A help against forgetting, not a security boundary.

const VZDALENE = /(?:^|[\s;&|(/'"])(?:ssh|scp|sftp|rsync)(?:\.exe)?(?=[\s"']|$)/i;

export function miriNa(command: string, stroje: readonly string[]): boolean {
	if (!VZDALENE.test(command)) return false;
	const slova = command.toLowerCase().split(/[\s@:/'"=,;|&()]+/);
	return stroje.some((s) => slova.includes(s.toLowerCase()));
}

/** `vstup`: reads standard input from a file. `promenna`: this shell expands a `$` in it before anything runs. */
type Cast = { slova: string[]; vstup: boolean; promenna: boolean };

/** Splits a script into its simple commands; `mistni`: files written on this computer do not matter. Undefined where it writes to a file or runs something inside. */
function rozdel(script: string, mistni = false): Cast[] | undefined {
	const casti: Cast[] = [];
	let slova: string[] = [];
	let slovo: string | undefined;
	let vstup = false;
	let promenna = false;
	let uvozovka = "";
	const konecSlova = () => {
		if (slovo !== undefined) slova.push(slovo);
		slovo = undefined;
	};
	const konecCasti = () => {
		konecSlova();
		if (slova.length > 0) casti.push({ slova, vstup, promenna });
		slova = [];
		vstup = false;
		promenna = false;
	};
	for (let i = 0; i < script.length; i++) {
		const c = script[i] as string;
		if (uvozovka === "'") {
			if (c === "'") uvozovka = "";
			else slovo = (slovo ?? "") + c;
			continue;
		}
		if (c === "`" || (c === "$" && script[i + 1] === "(")) return undefined;
		if (c === "\\") {
			const dalsi = script[++i] ?? "";
			if (dalsi === "\n") continue; // the line goes on
			// Inside double quotes a backslash is a plain character unless it hides one of these.
			slovo = (slovo ?? "") + (uvozovka === '"' && !/["$`\\]/.test(dalsi) ? c : "") + dalsi;
			continue;
		}
		if (c === "$") promenna = true;
		if (uvozovka === '"') {
			if (c === '"') uvozovka = "";
			else slovo = (slovo ?? "") + c;
			continue;
		}
		// A comment, $'…' and a here-document read quotes their own way: not followed here.
		if ((c === "#" && slovo === undefined) || (c === "$" && /["']/.test(script[i + 1] ?? "")) || script.startsWith("<<", i)) return undefined;
		if (c === "'" || c === '"') {
			uvozovka = c;
			slovo ??= "";
		} else if (c === ">") {
			const zbytek = script.slice(i, i + 300);
			const kam = /^>{1,2}\s*(?:&\d|\/dev\/null)(?=$|[\s;|&)])/.exec(zbytek) ?? (mistni ? /^>{1,2}\s*[\w.\/~-]+(?=$|[\s;|&)])/.exec(zbytek) : null);
			if (!kam) return undefined;
			if (/^\d$/.test(slovo ?? "")) slovo = undefined;
			i += kam[0].length - 1;
		} else if (c === "<") {
			const nic = /^<\s*\/dev\/null(?=$|[\s;|&)])/.exec(script.slice(i, i + 40));
			if (nic) i += nic[0].length - 1;
			else vstup = true;
			konecSlova();
		} else if (c === "(" || c === ")") return undefined;
		else if (c === ";" || c === "|" || c === "&" || c === "\n") konecCasti();
		else if (/\s/.test(c)) konecSlova();
		else slovo = (slovo ?? "") + c;
	}
	if (uvozovka) return undefined;
	konecCasti();
	return casti;
}

const CTE = new Set("ls cat head tail grep egrep fgrep zgrep zcat cut tr wc stat du df ps netstat id whoami uname uptime free lsblk readlink realpath basename dirname test [ [[ echo true false sleep cd pwd md5sum sha1sum sha256sum diff which getent done fi".split(" "));
const DOCKER = new Set(["ps", "logs", "inspect", "images", "version", "info"]);
const IP = /^(?:-[46sdo]|-br|a|addr|address|r|route|n|neigh|l|link|show|list|dev)$/;

/** awk can write files and run commands from its program text: anything beyond printing is refused. */
function awkCte(args: readonly string[]): boolean {
	let i = 0;
	for (; (args[i] ?? "").startsWith("-"); i++) {
		if (args[i] === "-F") i++;
		else if (!(args[i] as string).startsWith("-F")) return false;
	}
	return args[i] !== undefined && !/[>|@]|system|getline/.test(args[i] as string) && args.slice(i + 1).every((s) => !s.startsWith("-"));
}

/** curl only as a health check: a plain GET to the machine itself, the answer to the screen or nowhere. */
function curlCte(args: readonly string[]): boolean {
	for (let i = 0; i < args.length; i++) {
		const s = args[i] as string;
		if (s === "-o") {
			if (args[++i] !== "/dev/null") return false;
		} else if (s === "-w" || s === "-m") i++;
		else if (!/^-[sSfIk]+$/.test(s) && !/^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/[\w./-]*)?$/.test(s)) return false;
	}
	return true;
}

/** One simple command, by its program. */
function castCte(slova: readonly string[]): boolean {
	const [prvni = "", ...rest] = slova;
	if (/^(?:do|then|else|if|elif|while|until|!)$/.test(prvni)) return rest.length === 0 || castCte(rest);
	if (prvni === "for") return true;
	if (/^[A-Za-z_]\w*=/.test(prvni)) return rest.length === 0;
	const program = prvni.replace(/^(?:\/usr\/local\/bin|\/usr\/bin|\/usr\/sbin|\/bin|\/sbin)\//, "");
	if (program === "timeout") return /^\d+[smh]?$/.test(rest[0] ?? "") && castCte(rest.slice(1));
	if (program === "nice") return rest[0] === "-n" && castCte(rest.slice(2));
	if (program === "find") return !rest.some((s) => /^-(?:delete|exec|execdir|ok|okdir|fprint|fprintf|fprint0|fls)$/.test(s));
	// Programs that can also write: only the options named here.
	if (program === "sed") return rest[0] === "-n" && /^[\d,$]+p$/.test(rest[1] ?? "") && rest.slice(2).every((s) => !s.startsWith("-"));
	if (program === "awk") return awkCte(rest);
	if (program === "sort") return rest.every((s) => !s.startsWith("-") || /^-(?:[bfghMnrVu]+|k[\d.,nr]*|t.?)$/.test(s));
	if (program === "uniq") return rest.every((s) => /^-[cdui]+$/.test(s));
	if (program === "ss") return rest.every((s) => /^-[tulnapeimsH46]+$/.test(s));
	if (program === "date") return rest.every((s) => s.startsWith("+"));
	if (program === "hostname") return rest.length === 0;
	if (program === "ip") return rest.every((s, i) => IP.test(s) || (rest[i - 1] === "dev" && /^[\w.-]+$/.test(s)));
	if (program === "crontab") return rest.length === 1 && rest[0] === "-l";
	if (program === "synopkg") return /^(?:list|status|version)$/.test(rest[0] ?? "");
	if (program === "curl") return curlCte(rest);
	if (program === "systemctl") return rest[0] === "status" || rest[0] === "list-units";
	if (program === "docker") return DOCKER.has(rest[0] ?? "") || (rest[0] === "compose" && /^(?:ps|logs)$/.test((rest[1] === "-f" ? rest[3] : rest[1]) ?? ""));
	return CTE.has(program);
}

const cteSkript = (script: string): boolean => {
	const casti = rozdel(script);
	return casti !== undefined && casti.length > 0 && casti.every((c) => castCte(c.slova));
};

const VOLBA = /^-[TtqnvxaC46]+$/;
const S_HODNOTOU = new Set(["-p", "-l", "-i"]);
const NASTAVENI = /^(?:BatchMode|StrictHostKeyChecking|ConnectTimeout|ConnectionAttempts|ServerAliveInterval|ServerAliveCountMax|LogLevel|IdentitiesOnly)=[\w.]+$/i;
const OBAL = /^(?:.*\/)?(?:eval|exec|source|\.|env|xargs|parallel|(?:ba|da|z|k)?sh|nohup|setsid|watch|expect|sshpass)$/;

/** True only when every remote part of the command is known to read. What it does not understand is a change. */
export function jenCte(command: string): boolean {
	const casti = rozdel(command, true);
	if (!casti) return false;
	return casti.every(({ slova: vse, vstup, promenna }) => {
		const slova = vse[0] === "timeout" && /^\d+[smh]?$/.test(vse[1] ?? "") ? vse.slice(2) : vse;
		const prvni = slova[0] ?? "";
		if (prvni !== "ssh") return (castCte(slova) && !slova.some((s) => /\s/.test(s) && VZDALENE.test(s))) || !slova.some((s) => VZDALENE.test(s)) && !prvni.startsWith("$") && !OBAL.test(prvni);
		if (vstup || promenna) return false;
		let i = 1;
		for (; (slova[i] ?? "").startsWith("-"); i++) {
			const volba = slova[i] as string;
			if (S_HODNOTOU.has(volba)) i++;
			else if (volba === "-o" ? !NASTAVENI.test(slova[++i] ?? "") : !VOLBA.test(volba)) return false;
		}
		return cteSkript(slova.slice(i + 1).join(" "));
	});
}

/** The command without its arguments, for a note that must not hold a password. */
export function popis(command: string, stroje: readonly string[]): string {
	const stroj = stroje.find((s) => miriNa(command, [s])) ?? "?";
	const ssh = rozdel(command, true)?.find((c) => c.slova[0] === "ssh");
	const programy = (ssh ? (rozdel(ssh.slova.slice(1).filter((s) => !s.startsWith("-")).join(" ")) ?? []) : []).slice(1).map((c) => c.slova[0] ?? "");
	const zname = programy.filter((p) => /^[\w./-]{1,40}$/.test(p)).slice(0, 8);
	return `${stroj} ${/\b(?:rsync|scp|sftp|ssh)\b/.exec(command)?.[0] ?? "?"}${zname.length > 0 ? ` (${zname.join(", ")})` : ""}`;
}
