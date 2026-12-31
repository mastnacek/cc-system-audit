// zmena-panel — one change on the screen: its seven steps, the text to approve and the person's buttons.
//   ui.render Pane zmena    ui.render AbovePrompt    command.run /zmena
// Reads `zmena`; writes only the person's decision.

import type { EngineInterface, On } from "claude-code";
import { atom, read, update } from "claude-code";
import type { Zmena } from "../../../types";
import { uloz } from "../../shared/projekt";
import type { Nastaveni } from "../../shared/projekt";
import { approve, cekaNaVraceni, otisk, postup } from "../../shared/zmena";

const zmenaAtom = atom({ plugin: "cc-system-audit", key: "zmena" } as const, null, { shape: "zmena-1" });
const ZNAK = { hotovo: "☑", ted: "▶", ceka: "☐" } as const;

/** Approves exactly the text the person saw; a proposal changed meanwhile stays waiting. */
async function rozhodni($: EngineInterface, slozka: string, videny: string, ano: boolean): Promise<Zmena | null> {
	await update($, zmenaAtom, (z) => (z ? approve(z, videny, ano) : z));
	const z = await read($, zmenaAtom);
	if (z) await uloz($, slozka, z);
	return z;
}

async function tlacitko($: EngineInterface, slozka: string, videny: string, ano: boolean): Promise<void> {
	const z = await rozhodni($, slozka, videny, ano);
	if (ano && z?.souhlas) await $.prompt.submit({ text: "Pokračuj ve schválené změně podle zmena_stav." });
}

/** The proposal as text, where the panel does not fit on the screen. */
function vypis(z: Zmena): string {
	const v = z.navrh;
	if (!v) return z.nazev;
	return [`Zařízení: ${v.zarizeni}`, `Změna: ${v.co}`, `Dopad: ${v.dopad}`, ...v.prikazy.map((p) => `Příkaz: ${p}`), `Jak vrátit: ${v.navrat}`, ...(v.citlive ? [`Může odříznout přístup. Druhá cesta: ${v.druhaCesta ?? ""}`] : [])].join("\n");
}

export function registerZmenaPanel(on: On, n: Nastaveni): void {
	let videne = ""; // the proposal last put before the person's eyes; the typed approval holds only for it

	on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
		const z = await read($, zmenaAtom);
		if (!z || z.stav === "uzavrena" || z.stav === "zrusena" || e.props.hasSurvey) return next(e);
		const { Text } = $.ui.resolve(e);
		const kroky = postup(z);
		const i = kroky.findIndex((k) => k.stav === "ted");
		return <Text color={z.stav === "neprosla" ? "error" : z.stav === "navrzena" ? "warning" : "claude"} wrap="truncate-end">{`🔧 ${z.nazev} · ${i + 1}/${kroky.length} ${kroky[i]?.nazev ?? ""}`}</Text>;
	});

	on("ui.render", { component: "Pane", requestId: "zmena" }, async ($, e) => {
		const z = await read($, zmenaAtom);
		const { Box, Text, Button } = $.ui.resolve(e);
		if (!z) return <Text dimColor>Žádná změna v síti není otevřená.</Text>;
		const navrh = z.navrh;
		const videny = otisk(z);
		videne = videny;
		const radek = (nazev: string, text: string) => <Text key={nazev}>{`${nazev}: ${text}`}</Text>;
		return (
			<Box flexDirection="column" overflowY="scroll" borderStyle="round" borderColor="claude" paddingX={1} width={e.props.bodyColumns}>
				<Text bold>{`🔧 ${z.nazev}`}</Text>
				<Box flexDirection="column" marginTop={1}>
					{postup(z).map((k, i) => <Text key={`k${i}`} color={k.stav === "hotovo" ? "success" : k.stav === "ted" ? "claude" : undefined} dimColor={k.stav === "ceka"} bold={k.stav === "ted"}>{`${ZNAK[k.stav]} ${i + 1}. ${k.nazev}`}</Text>)}
				</Box>
				{z.stav === "neprosla" ? <Text color="error">Zkouška po změně neprošla, změna se má vrátit zpět.</Text> : null}
				{z.stav === "uzavrena" ? <Text color="success">{`Uzavřeno: ${z.vysledek ?? ""}, zapsáno v deníku.`}</Text> : null}
				{z.stav === "zrusena" ? <Text dimColor>Zrušeno, nic se nezměnilo.</Text> : null}
				{navrh ? (
					<Box flexDirection="column" marginTop={1}>
						{radek("Zařízení", navrh.zarizeni)}
						{radek("Změna", navrh.co)}
						{radek("Dopad", navrh.dopad)}
						{navrh.rozhodnuti ? radek("Rozhodnutí", navrh.rozhodnuti) : null}
						{navrh.prikazy.map((p, i) => <Text key={`p${i}`} color="claude">{p}</Text>)}
						{radek("Zkouška", navrh.zkouska)}
						{radek("Teď", navrh.pred)}
						{z.po ? radek("Po změně", z.po) : null}
						{radek("Jak vrátit", navrh.navrat)}
						{navrh.citlive ? <Text color="warning">{`⚠ Může odříznout přístup. Druhá cesta: ${navrh.druhaCesta ?? ""}`}</Text> : null}
					</Box>
				) : null}
				{z.stav === "navrzena" ? (
					<Box gap={1} marginTop={1}>
						<Button key="ano" onPress={() => tlacitko($, n.slozka, videny, true)}>Schválit</Button>
						<Button key="ne" onPress={() => tlacitko($, n.slozka, videny, false)}>Nechat být</Button>
					</Box>
				) : null}
				{cekaNaVraceni(z) ? (
					<Box flexDirection="column" marginTop={1}>
						<Text color="warning">Změna je z dřívější relace. Vrátit ji zpět podle „Jak vrátit“?</Text>
						<Button key="vratit" onPress={() => tlacitko($, n.slozka, videny, true)}>Schválit vrácení</Button>
					</Box>
				) : null}
				{z.stav === "schvalena" ? <Box marginTop={1}><Button key="ne" onPress={() => tlacitko($, n.slozka, videny, false)}>Vzít zpět</Button></Box> : null}
			</Box>
		);
	});

	on("command.run", { command: "zmena" }, async ($, e) => {
		const slovo = e.args.trim().toLowerCase();
		await $.ui.open({ id: "zmena", title: "Změna v síti" });
		const z = await read($, zmenaAtom);
		if (!z) return { text: "Žádná změna není otevřená. Napiš, co chceš v síti změnit." };
		if (slovo === "") return { text: `Změna „${z.nazev}“: ${z.stav}` };
		if (slovo !== "ok" && slovo !== "ne") return { text: "Použití: /zmena | ok | ne" };
		if (e.origin.kind !== "composer") return { text: "Schvaluje jen uživatel, tlačítkem v panelu nebo příkazem napsaným v terminálu." };
		if (slovo === "ok" && (z.stav === "navrzena" || cekaNaVraceni(z)) && videne !== otisk(z)) {
			videne = otisk(z);
			return { text: `Tohle schvaluješ:\n${vypis(z)}\n\nSouhlasíš-li, napiš /zmena ok ještě jednou.` };
		}
		const po = await rozhodni($, n.slozka, otisk(z), slovo === "ok");
		return { text: slovo === "ok" && po?.souhlas ? `Schváleno: ${po.navrh?.co ?? po.nazev}` : po?.stav === "zrusena" ? "Změna zrušena, nic se nezměnilo." : `Teď není co schvalovat (${po?.stav ?? "nic"}).` };
	});
}

/** Session start, run by the root. */
export async function startZmenaPanel($: EngineInterface): Promise<void> {
	await $.command.register({ name: "zmena", description: "Panel změny v domácí síti; ok schválí, ne zruší" });
}
