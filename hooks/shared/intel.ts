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
const GENERIC = new Set(["server", "multiple products", "windows", "kernel", "client", "desktop", "products", "agent", "manager",
	// Entries whose product is only the vendor's name would match everything that vendor makes.
	"microsoft", "google", "apple", "adobe", "oracle", "cisco", "ibm", "vmware", "mozilla"]);

type Entry = { v: Kev; vendor: string; names: string[]; chromium: boolean; kernel: boolean };

// The engine ends a hook that computes for long, and the plugin with it. So the catalogue is prepared once
// and every program looks up only entries that share a word with it, instead of trying all of them.
function indexKev(list: readonly Kev[]): { byWord: Map<string, Entry[]>; chromium: Entry[]; kernel: Entry[] } {
	const byWord = new Map<string, Entry[]>();
	const chromium: Entry[] = [];
	const kernel: Entry[] = [];
	for (const v of list) {
		const vendor = words(v.vendorProject).trim().split(" ")[0] ?? "";
		const names = v.product.split(/\s+and\s+|,\s*|\//i).map((n) => words(n).trim()).filter((n) => n.length >= 3 && !GENERIC.has(n));
		const e: Entry = { v, vendor, names, chromium: /chromium/i.test(v.product), kernel: vendor === "linux" && /kernel/i.test(v.product) };
		if (e.chromium) chromium.push(e);
		if (e.kernel) kernel.push(e);
		for (const w of new Set(names.map((n) => n.split(" ")[0] as string))) {
			const own = byWord.get(w);
			if (own) own.push(e);
			else byWord.set(w, [e]);
		}
	}
	return { byWord, chromium, kernel };
}

function kevOf(ix: ReturnType<typeof indexKev>, p: Program, linux: boolean): Kev[] {
	if (linux && p.nazev === "linux kernel") return ix.kernel.map((e) => e.v);
	const name = words(p.nazev);
	const publisher = words(p.vydavatel);
	const found = new Set<Kev>();
	if (!linux && CHROMIUM.test(p.nazev) && !/webview|update/i.test(p.nazev)) for (const e of ix.chromium) found.add(e.v);
	const lookup = linux ? [p.nazev.toLowerCase(), p.nazev.toLowerCase().split("-")[0] as string] : name.trim().split(" ");
	for (const w of new Set(lookup))
		for (const e of ix.byWord.get(w) ?? []) {
			if (found.has(e.v) || e.chromium) continue;
			const ok = linux
				? e.names.some((n) => n.replace(/ /g, "-") === p.nazev.toLowerCase())
				: e.names.some((n) => name.includes(` ${n} `) && (n.startsWith(e.vendor) || name.includes(` ${e.vendor} `) || publisher.includes(` ${e.vendor} `)));
			if (ok) found.add(e.v);
		}
	return [...found];
}

/** Programs that have an entry in KEV. The catalogue names no versions, so a match is a question, not a finding. */
export function matchKev(list: readonly Kev[], programs: readonly Program[], linux: boolean): string {
	const rows = new Map<string, { od: string; kdo: string[] }>();
	const seen = new Set<string>();
	const ix = indexKev(list);
	for (const p of programs) {
		const key = `${p.nazev}|${p.verze}`;
		if (seen.has(key)) continue;
		seen.add(key);
		const own = kevOf(ix, p, linux).sort((a, b) => b.dateAdded.localeCompare(a.dateAdded));
		if (own.length === 0) continue;
		const top = own.slice(0, 3).map((v) => `${v.cveID} (${v.dateAdded}${v.knownRansomwareCampaignUse === "Known" ? ", ransomware" : ""}) ${v.vulnerabilityName}`);
		const text = `${own.length} v KEV, nejnovější: ${top.join("; ")}`;
		const row = rows.get(text) ?? { od: own[0]?.dateAdded ?? "", kdo: [] };
		row.kdo.push(`${p.nazev} ${p.verze}`);
		rows.set(text, row);
	}
	const all = [...rows].sort((a, b) => b[1].od.localeCompare(a[1].od)).map(([text, r]) => `${r.kdo.join(", ")}: ${text}`);
	const cut = all.length > 40 ? `\n(ZKRÁCENO: ukázáno 40 z ${all.length})` : "";
	return `${all.length === 0 ? "žádný nainstalovaný program nemá záznam v KEV" : all.slice(0, 40).join("\n")}${cut}`;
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

/** Is version a older than b, number by number? */
export function isOlder(a: string, b: string): boolean {
	const nums = (v: string): number[] => v.split(/[^0-9]+/).filter((n) => n !== "").map(Number);
	const x = nums(a);
	const y = nums(b);
	for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return (x[i] as number) < (y[i] as number);
	return false;
}

// Parts of a developer kit carry the product's name but not its life cycle.
const PART = /\b(sdk|targeting pack|launcher|documentation|redistributable|webview2?|maintenance service)\b/i;

/** Programs whose release line is known: out of support, soon out of it, or behind its newest release. */
export function programSupport(products: readonly Product[], programs: readonly Program[], linux: boolean, today: string): string {
	const known = products.filter((p) => p.category !== "os" && p.category !== "device" && p.label.length >= 3).map((p) => ({ p, label: words(p.label) }));
	const byWord = new Map<string, typeof known>();
	for (const k of known) for (const w of new Set(linux ? [k.p.name, `${k.p.name}-ce`] : [k.label.trim().split(" ")[0] as string])) byWord.set(w, [...(byWord.get(w) ?? []), k]);
	const rows = new Map<string, string>();
	let matched = 0;
	for (const prog of programs) {
		if (!linux && PART.test(prog.nazev)) continue;
		const name = words(prog.nazev);
		const second = name.replace(/^ \S+/, "");
		const [w1 = "", w2 = ""] = name.trim().split(" ");
		// On Windows the label opens the name, or follows the vendor's one word ("Mozilla Firefox").
		const p = (linux ? (byWord.get(prog.nazev) ?? []) : [...(byWord.get(w1) ?? []), ...(byWord.get(w2) ?? [])].filter((k) => name.startsWith(k.label) || second.startsWith(k.label)))
			.sort((x, y) => y.label.length - x.label.length)[0]?.p;
		const own = prog.verze.replace(/^\d+:/, "").replace(/[-+~].*$/, "");
		// Python's installer registers 3.12.10150.0; the name says 3.12.10.
		const named = linux ? undefined : /\b\d+(?:\.\d+)+\b/.exec(prog.nazev)?.[0];
		const version = named && own.startsWith(named) ? named : own;
		const r = p && (cycleOf(p, version) ?? cycleOf(p, version.split(".")[0] ?? ""));
		if (!p || !r) continue;
		matched++;
		const s = r === p.releases[0] ? state(r, today).replace("PODPORA BRZY KONČÍ", "podporováno do") : state(r, today); // the newest line only waits for its successor
		const newest = r.latest?.name;
		const behind = newest && isOlder(version, newest) ? `, nejnovější v řadě ${newest}` : "";
		if (/^PODPORA/.test(s) || behind) {
			const key = `${p.name} ${version}`; // one row for all parts of one installation
			if (!rows.has(key)) rows.set(key, `${p.label} ${version}: ${s}${behind}`);
		}
	}
	const note = linux ? "\n(balíčky distribuce mohou mít opravy přenesené do starší verze, rozhoduje podpora distribuce)" : "";
	return `${rows.size === 0 ? "nic nepodporovaného ani zastaralého" : [...rows.values()].sort((a, b) => Number(/^.*PODPORA/.test(b)) - Number(/^.*PODPORA/.test(a))).slice(0, 50).join("\n")}\nposouzeno ${matched} z ${programs.length} programů (ostatní endoflife.date nezná)${note}`;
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
