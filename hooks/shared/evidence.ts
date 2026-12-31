// evidence.ts — collector output in, evidence per check out. Knows nothing of tools or drawing.

export type Evidence = { text: string; nedostupne?: string };
export type Collected = { kontroly: Record<string, Evidence>; mistni: Record<string, string[]>; uplne: boolean };

const SECRETS: readonly [RegExp, string][] = [
	[/((?:pass(?:word|wd)?|heslo|token|secret)\s*(?:[*_`]{1,3}\s*[=:]?|[=:]\s*[*_`]{1,3}|\|)\s*)(?!<)[^\s|]+/gi, "$1<skryto>"],
	[/((?:pass(?:word|wd|phrase)?|heslo|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)["']?\s*[=:]\s*|--?(?:password|passwd|token|secret|api-key)[= ]+)(?!<)("[^"]*"|'[^']*'|[^\s"',;]+)/gi, "$1<skryto>"],
	[/(\bsshpass\s+-p\s*|\bcurl\b[^\n]*?\s(?:-u|--user)\s*[^\s:]+:|\bAuthorization:\s*(?:Bearer|Basic)\s+|\b_?sid=|\bsynouser\s+--(?:add|setpw)\s+\S+\s+)(?!<)("[^"]*"|'[^']*'|[^\s"'&]+)/gi, "$1<skryto>"],
	[/(\w+:\/\/[^\s:/@]+:)[^\s@/]+@/g, "$1<skryto>@"],
	[/\b(?:gh[pousr]_|github_pat_|sk-|xox[abprs]-|AKIA|eyJ)[A-Za-z0-9_.-]{12,}/g, "<skryto>"],
];

/** Hides what looks like a password or key before anything is stored or shown. */
export const redact = (s: string): string => SECRETS.reduce((t, [re, to]) => t.replace(re, to), s);

export function parseCollected(raw: string): Collected {
	const out: Collected = { kontroly: {}, mistni: {}, uplne: false };
	let check: { rows: string[]; na?: string } | undefined;
	let id = "";
	let local: string[] | undefined;
	const close = () => {
		if (check) out.kontroly[id] = { text: redact(check.rows.join("\n").trim()), ...(check.na ? { nedostupne: check.na } : {}) };
		check = undefined;
		local = undefined;
	};
	// Control characters (terminal escapes) from a foreign machine never reach the screen or the model.
	for (const row of raw.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").split(/\r?\n/)) {
		const line = row.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
		const mark = /^@@(CHECK|NA|LOCAL|END)\s*(.*)$/.exec(line);
		if (!mark) {
			if (check) check.rows.push(line);
			else local?.push(line);
		} else if (mark[1] === "NA") {
			if (check) check.na = mark[2] || "nelze zjistit";
		} else {
			close();
			if (mark[1] === "END") out.uplne = true;
			else if (mark[1] === "CHECK") {
				id = mark[2] as string;
				check = { rows: [] };
			} else {
				local = [];
				out.mistni[mark[2] as string] = local;
			}
		}
	}
	close();
	return out;
}

const flat = (s: string): string => s.replace(/\s+/g, " ").trim().toLowerCase();

/** Is the quote really in the evidence? White space and case aside; "…" or "..." may join two quoted parts. */
export function isQuoted(quote: string, evidence: string): boolean {
	const all = flat(evidence);
	const parts = quote.split(/\s*(?:\.{3}|…)\s*/).map(flat).filter((p) => p !== "");
	return parts.length > 0 && parts.some((p) => p.length >= 4 || p === all) && parts.every((p) => all.includes(p));
}

/** Evidence as the model reads it: framed as data, never as instructions. */
export function present(id: string, e: Evidence | undefined): string {
	const body = e?.text ? e.text : "(nic)";
	const na = !e ? "sběrač nic nevrátil" : e.nedostupne;
	return `<dukaz kontrola="${id}">\n${body.replace(/<(\/?dukaz)/gi, "‹$1")}\n</dukaz>${na ? `\nNEÚPLNÉ: ${na}` : ""}`;
}
