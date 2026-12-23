// intel.ts — public threat data (CISA KEV, endoflife.date, NÚKIB) and its matching against the machine.
// Only whole public lists are downloaded: no request says what is installed, and the list of programs
// stays here; the model gets the matches alone.

import type { EngineInterface } from "claude-code";
import type { Evidence } from "./evidence";

export const FEEDS = {
	kev: "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
	eol: "https://endoflife.date/api/v1/products/full",
	nukib: "https://nukib.gov.cz/rss.xml",
} as const;
const MAX_AGE = 20 * 3600_000;

export type Kev = { cveID: string; vendorProject: string; product: string; vulnerabilityName: string; dateAdded: string; knownRansomwareCampaignUse?: string };
export type Release = { name: string; eolFrom: string | null; eoesFrom?: string | null; isEol: boolean; latest?: { name: string } | null };
export type Product = { name: string; label: string; category: string; releases: Release[] };
export type Program = { nazev: string; verze: string; vydavatel: string };

const words = (s: string): string => ` ${s.toLowerCase().replace(/[^a-z0-9.+#]+/g, " ").trim()} `;

export const parsePrograms = (rows: readonly string[]): Program[] =>
	rows.filter((r) => r.trim() !== "").map((r) => {
		const [nazev = "", verze = "", vydavatel = ""] = r.split("\t");
		return { nazev: nazev.trim(), verze: verze.trim(), vydavatel: vydavatel.trim() };
	});

const CHROMIUM = /\b(google chrome|microsoft edge|brave|vivaldi|opera|chromium)\b/i;
const GENERIC = new Set(["server", "multiple products", "windows", "kernel", "client", "desktop", "products", "agent", "manager"]);

function hits(v: Kev, p: Program, linux: boolean): boolean {
	const vendor = words(v.vendorProject).trim().split(" ")[0] ?? "";
	const names = v.product.split(/\s+and\s+|,\s*|\//i).map((n) => words(n).trim()).filter((n) => n.length >= 3 && !GENERIC.has(n));
	if (linux) {
		if (vendor === "linux" && /kernel/i.test(v.product)) return p.nazev === "linux kernel";
		return names.some((n) => n.replace(/ /g, "-") === p.nazev.toLowerCase());
	}
	if (/chromium/i.test(v.product)) return CHROMIUM.test(p.nazev) && !/webview|update/i.test(p.nazev);
	const name = words(p.nazev);
	return names.some((n) => name.includes(` ${n} `)) && (name.includes(` ${vendor} `) || words(p.vydavatel).includes(` ${vendor} `) || names.some((n) => n.startsWith(vendor)));
}

/** Programs that have an entry in KEV. The catalogue names no versions, so a match is a question, not a finding. */
export function matchKev(list: readonly Kev[], programs: readonly Program[], linux: boolean): string {
	const rows: { od: string; text: string }[] = [];
	const seen = new Set<string>();
	for (const p of programs) {
		const key = `${p.nazev}|${p.verze}`;
		if (seen.has(key)) continue;
		seen.add(key);
		const own = list.filter((v) => hits(v, p, linux)).sort((a, b) => b.dateAdded.localeCompare(a.dateAdded));
		if (own.length === 0) continue;
		const top = own.slice(0, 3).map((v) => `${v.cveID} (${v.dateAdded}${v.knownRansomwareCampaignUse === "Known" ? ", ransomware" : ""}) ${v.vulnerabilityName}`);
		rows.push({ od: own[0]?.dateAdded ?? "", text: `${p.nazev} ${p.verze}: ${own.length} v KEV, nejnovější: ${top.join("; ")}` });
	}
	rows.sort((a, b) => b.od.localeCompare(a.od));
	const cut = rows.length > 40 ? `\n(ZKRÁCENO: ukázáno 40 z ${rows.length})` : "";
	return `${rows.length === 0 ? "žádný nainstalovaný program nemá záznam v KEV" : rows.slice(0, 40).map((r) => r.text).join("\n")}${cut}`;
}

const DISTRO: Record<string, string> = { rocky: "rocky-linux", alpine: "alpine-linux", "opensuse-leap": "opensuse", raspbian: "debian", amzn: "amazon-linux", ol: "oracle-linux" };

const state = (r: Release, today: string): string => {
	const until = r.eolFrom;
	if (until === null) return r.isEol ? "PODPORA SKONČILA" : "podporováno";
	const soon = new Date(Date.parse(today) + 90 * 86400_000).toISOString().slice(0, 10);
	const extended = r.eoesFrom && r.eoesFrom > today ? `, placená prodloužená do ${r.eoesFrom}` : "";
	return until <= today ? `PODPORA SKONČILA ${until}${extended}` : until <= soon ? `PODPORA BRZY KONČÍ ${until}` : `podporováno do ${until}`;
};

const cycleOf = (p: Product, version: string): Release | undefined =>
	p.releases.filter((r) => version === r.name || version.startsWith(`${r.name}.`)).sort((a, b) => b.name.length - a.name.length)[0];

export function systemSupport(products: readonly Product[], rows: readonly string[], today: string): Evidence {
	const get = (key: string) => rows.map((r) => new RegExp(`^${key}="?([^"]*)"?$`, "i").exec(r.trim())?.[1]).find((v) => v !== undefined) ?? "";
	const id = get("ID");
	const version = get("VERSION_ID");
	if (id === "windows") {
		const business = /Enterprise|Education|Server/i.test(get("EDITION"));
		const p = products.find((x) => x.name === (/Server/i.test(get("EDITION")) ? "windows-server" : "windows"));
		const all = p?.releases.filter((r) => r.latest?.name === get("BUILD") && !/lts/.test(r.name)) ?? [];
		const r = all.find((x) => x.name.endsWith(business ? "-e" : "-w")) ?? all[0];
		return r ? { text: `Windows ${version} ${get("EDITION")} (cyklus ${r.name}): ${state(r, today)}` } : { text: `Windows ${version} build ${get("BUILD")}`, nedostupne: "verze v endoflife.date nenalezena" };
	}
	if (/^(arch|manjaro|endeavouros|cachyos|opensuse-tumbleweed)$/.test(id)) return { text: `${id}: průběžně vydávaná distribuce, podporu má jen plně aktualizovaný systém` };
	const p = products.find((x) => x.name === (DISTRO[id] ?? id));
	const r = p && (cycleOf(p, version) ?? cycleOf(p, version.split(".")[0] ?? ""));
	return r ? { text: `${p?.label} ${version}: ${state(r, today)}` } : { text: `${id} ${version || get("productversion")}`.trim(), nedostupne: "systém v endoflife.date není, ověř u výrobce" };
}

/** Programs whose release line is known: out of support, soon out of it, or behind its newest release. */
export function programSupport(products: readonly Product[], programs: readonly Program[], linux: boolean, today: string): string {
	const known = products.filter((p) => p.category !== "os" && p.category !== "device" && p.label.length >= 3);
	const rows = new Set<string>();
	let matched = 0;
	for (const prog of programs) {
		const name = words(prog.nazev);
		const p = known
			.filter((x) => (linux ? prog.nazev === x.name || prog.nazev === `${x.name}-ce` : name.startsWith(words(x.label)) || name.replace(/^ \S+/, "").startsWith(words(x.label))))
			.sort((a, b) => b.label.length - a.label.length)[0];
		const version = prog.verze.replace(/^\d+:/, "").replace(/[-+~].*$/, "");
		const r = p && (cycleOf(p, version) ?? cycleOf(p, version.split(".")[0] ?? ""));
		if (!p || !r) continue;
		matched++;
		const s = state(r, today);
		const newest = r.latest?.name;
		const behind = newest && newest !== version && !version.startsWith(`${newest}.`) ? `, nejnovější v řadě ${newest}` : "";
		if (/^PODPORA/.test(s) || behind) rows.add(`${prog.nazev} ${prog.verze}: ${s}${behind}`);
	}
	const note = linux ? "\n(balíčky distribuce mohou mít opravy přenesené do starší verze, rozhoduje podpora distribuce)" : "";
	return `${rows.size === 0 ? "nic nepodporovaného ani zastaralého" : [...rows].sort((a, b) => Number(/^.*PODPORA/.test(b)) - Number(/^.*PODPORA/.test(a))).slice(0, 50).join("\n")}\nposouzeno ${matched} z ${programs.length} programů (ostatní endoflife.date nezná)${note}`;
}

const unxml = (s: string): string => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

export function recentWarnings(xml: string, now: number, days = 60): string {
	const tag = (item: string, name: string) => unxml(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(item)?.[1] ?? "");
	const rows = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap((m) => {
		const at = Date.parse(tag(m[1] as string, "pubDate"));
		if (!(at >= now - days * 86400_000)) return [];
		return [`${new Date(at).toISOString().slice(0, 10)} ${tag(m[1] as string, "title")} | ${tag(m[1] as string, "description").slice(0, 260)} | ${tag(m[1] as string, "link")}`];
	});
	return rows.length === 0 ? `za ${days} dní žádné varování` : rows.slice(0, 20).join("\n");
}

/** A feed's text, from the cache while fresh; an old copy is used, and said so, when the download fails. */
export async function feed($: EngineInterface, name: keyof typeof FEEDS, dir: string): Promise<{ text: string; stari: string }> {
	const path = `${dir}/${name}.cache`;
	const now = await $.clock.now();
	const stat = await $.fs.stat(path).catch(() => undefined);
	const day = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
	if (stat && now - stat.mtimeMs < MAX_AGE && stat.size > 0) return { text: await $.fs.read(path), stari: `staženo ${day(stat.mtimeMs)}` };
	try {
		const r = await $.http.fetch(FEEDS[name], { timeoutMs: 60_000 });
		if (!r.ok) throw new Error(`HTTP ${r.status}`);
		if (name === "nukib" ? !r.text.includes("<rss") : !r.text.trimStart().startsWith("{")) throw new Error("nečekaný obsah");
		await $.fs.write(path, r.text);
		return { text: r.text, stari: `staženo ${day(now)}` };
	} catch (err) {
		if (stat && stat.size > 0) return { text: await $.fs.read(path), stari: `STARÁ KOPIE z ${day(stat.mtimeMs)}, stažení selhalo` };
		throw new Error(`${FEEDS[name]}: ${err instanceof Error ? err.message : String(err)}`);
	}
}

/** Evidence for the two steps that compare the machine with public data. */
export async function intelFor($: EngineInterface, step: string, local: Record<string, string[]>, linux: boolean, dir: string): Promise<Record<string, Evidence>> {
	const now = await $.clock.now();
	const today = new Date(now).toISOString().slice(0, 10);
	const programs = parsePrograms(local["programy"] ?? []);
	const from = async (name: keyof typeof FEEDS, make: (text: string) => Evidence): Promise<Evidence> => {
		try {
			const f = await feed($, name, dir);
			const e = make(f.text);
			return { ...e, text: `${e.text}\n(zdroj ${new URL(FEEDS[name]).host}, ${f.stari})` };
		} catch (err) {
			return { text: "", nedostupne: err instanceof Error ? err.message : String(err) };
		}
	};
	const needPrograms = (e: () => Evidence): Evidence => (programs.length === 0 ? { text: "", nedostupne: "seznam programů se nepodařilo načíst" } : e());
	if (step === "zranitelnosti")
		return {
			kev: await from("kev", (t) => needPrograms(() => ({ text: `${matchKev((JSON.parse(t) as { vulnerabilities: Kev[] }).vulnerabilities, programs, linux)}\nporovnáno ${programs.length} programů; KEV neuvádí verze, starší záznamy už mohou být opravené` }))),
			varovani: await from("nukib", (t) => ({ text: recentWarnings(t, now) })),
		};
	const products = (t: string) => (JSON.parse(t) as { result: Product[] }).result;
	return {
		system: await from("eol", (t) => systemSupport(products(t), local["system"] ?? [], today)),
		programy: await from("eol", (t) => needPrograms(() => ({ text: programSupport(products(t), programs, linux, today) }))),
	};
}
