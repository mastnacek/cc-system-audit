// parse.ts — the words after /system-audit.

export type Command = { druh: "panel" } | { druh: "stop" } | { druh: "ok" | "ne"; cisla: number[] | "vse" } | { druh: "chyba"; text: string };

export function parseCommand(args: string): Command {
	const [word = "", ...rest] = args.trim().toLowerCase().split(/[\s,]+/);
	if (word === "") return { druh: "panel" };
	if (word === "stop") return { druh: "stop" };
	if (word === "ok" || word === "ne") {
		if (rest.length === 1 && (rest[0] === "vse" || rest[0] === "vše")) return { druh: word, cisla: "vse" };
		const cisla = rest.filter((r) => r !== "").map(Number);
		if (cisla.length > 0 && cisla.every((n) => Number.isInteger(n) && n > 0)) return { druh: word, cisla };
	}
	return { druh: "chyba", text: "Použití: /system-audit | ok <čísla|vse> | ne <čísla> | stop" };
}
