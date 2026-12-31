// prikaz.ts — does a shell command reach a watched machine, and does it only read there? A short list of
// reading programs; everything else counts as a change. A help against forgetting, not a security boundary.

const VZDALENE = /(?:^|[\s;&|(/'"])(?:ssh|scp|sftp|rsync)(?=\s)/;

export function miriNa(command: string, stroje: readonly string[]): boolean {
	if (!VZDALENE.test(command)) return false;
	const slova = command.split(/[\s@:/'"=,;|&()]+/);
	return stroje.some((s) => slova.includes(s));
}

type Cast = { slova: string[]; vstup: boolean };

/** Splits a script into its simple commands. Undefined where it writes to a file or runs something inside. */
function rozdel(script: string): Cast[] | undefined {
	const casti: Cast[] = [];
	let slova: string[] = [];
	let slovo: string | undefined;
	let vstup = false;
	let uvozovka = "";
	const konecSlova = () => {
		if (slovo !== undefined) slova.push(slovo);
		slovo = undefined;
	};
	const konecCasti = () => {
		konecSlova();
		if (slova.length > 0) casti.push({ slova, vstup });
		slova = [];
		vstup = false;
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
			slovo = (slovo ?? "") + (script[++i] ?? "");
			continue;
		}
		if (uvozovka === '"') {
			if (c === '"') uvozovka = "";
			else slovo = (slovo ?? "") + c;
			continue;
		}
		if (c === "'" || c === '"') {
			uvozovka = c;
			slovo ??= "";
		} else if (c === ">") {
			const kam = /^>{1,2}\s*(?:&\d|\/dev\/null(?=$|[\s;|&)]))/.exec(script.slice(i));
			if (!kam) return undefined;
			if (/^\d$/.test(slovo ?? "")) slovo = undefined;
			i += kam[0].length - 1;
		} else if (c === "<") {
			vstup = true;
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

const CTE = new Set("ls cat head tail grep egrep fgrep zgrep zcat cut tr wc stat du df ps netstat ss id whoami uname uptime free lsblk readlink realpath basename dirname test [ [[ echo printf true false sleep cd pwd file md5sum sha1sum sha256sum diff ping which getent done fi".split(" "));
const DOCKER = new Set(["ps", "logs", "inspect", "images", "version", "info"]);
const IP = /^(?:-\S+|a|addr|address|r|route|n|neigh|l|link|show|list|dev)$/;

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
	if (program === "sed") return rest[0] === "-n" && /^[\d,$]+p$/.test(rest[1] ?? "") && !rest.some((s) => /^(?:-i|--in-place)/.test(s));
	if (program === "awk") return !rest.some((s) => /system\s*\(|getline|\|\s*"|>\s*["$\w]*"|^-i|inplace/.test(s));
	if (program === "sort") return !rest.some((s) => /^(?:-\w*o|--output)/.test(s));
	if (program === "uniq") return rest.every((s) => s.startsWith("-"));
	if (program === "date") return rest.every((s) => s.startsWith("+"));
	if (program === "hostname") return rest.length === 0;
	if (program === "ip") return rest.every((s) => IP.test(s));
	if (program === "systemctl") return rest[0] === "status" || rest[0] === "list-units";
	if (program === "docker") return DOCKER.has(rest[0] ?? "") || (rest[0] === "compose" && (rest[1] === "ps" || rest[1] === "logs"));
	return CTE.has(program);
}

const cteSkript = (script: string): boolean => {
	const casti = rozdel(script);
	return casti !== undefined && casti.length > 0 && casti.every((c) => castCte(c.slova));
};

const S_HODNOTOU = new Set(["-o", "-p", "-i", "-l", "-F", "-c", "-m", "-b", "-J"]);

/** True only when every remote part of the command is known to read. The local parts around it do not matter. */
export function jenCte(command: string): boolean {
	const casti = rozdel(command);
	if (!casti) return false;
	return casti.every(({ slova, vstup }) => {
		if (!slova.some((s) => /^(?:.*\/)?(?:ssh|scp|sftp|rsync)$/.test(s))) return true;
		if (slova[0] !== "ssh" || vstup) return false;
		let i = 1;
		for (; (slova[i] ?? "").startsWith("-"); i++) {
			const volba = slova[i] as string;
			if (/^-[LRDwW]/.test(volba)) return false;
			if (S_HODNOTOU.has(volba) && /command/i.test(slova[++i] ?? "")) return false;
			if (/^-o.*command/i.test(volba)) return false;
		}
		return cteSkript(slova.slice(i + 1).join(" "));
	});
}
