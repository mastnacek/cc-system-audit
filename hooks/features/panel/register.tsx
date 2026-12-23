// panel — the audit on screen: the steps as a to-do list, then the repair tasks with the person's buttons.
//   ui.render Pane audit      steps, checks of the current one, tasks, approval
//   ui.render AbovePrompt     one line of progress while something is under way
// Reads `audit`; writes only the person's decision about a task.

import type { EngineInterface, On } from "claude-code";
import { atom, read, update } from "claude-code";
import { decide, withdraw } from "../../shared/engine";
import { STEPS } from "../../shared/schema";
import { save } from "../../shared/store";
import { SEV_ICON, TASK, bar, checkRows, doneSteps, stepRows, strip } from "./rows";
import type { Row, Tone } from "./rows";

const auditAtom = atom({ plugin: "cc-system-audit", key: "audit" } as const, null, { shape: "audit-1" });
const confirmAtom = atom({ plugin: "cc-system-audit", key: "potvrdit" } as const, false);

const color = (t: Tone): "success" | "warning" | "error" | "claude" | undefined => (t === "dim" || t === "normal" ? undefined : t);

async function choose($: EngineInterface, which: number[] | "vse", approve: boolean): Promise<void> {
	await update($, confirmAtom, () => false);
	await update($, auditAtom, (a) => (a ? decide(a, which, approve) : a));
	const a = await read($, auditAtom);
	if (a) await save($, a);
}

async function takeBack($: EngineInterface, which: number[] | "vse"): Promise<void> {
	await update($, auditAtom, (a) => (a ? withdraw(a, which) : a));
	const a = await read($, auditAtom);
	if (a) await save($, a);
}

async function askAll($: EngineInterface, on: boolean): Promise<void> {
	await update($, confirmAtom, () => on);
}

async function repair($: EngineInterface): Promise<void> {
	await $.prompt.submit({ text: "Proveď schválené úkoly z auditu systému jeden po druhém podle audit_status." });
}

export function registerPanel(on: On): void {
	on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
		const a = await read($, auditAtom);
		const row = a ? strip(a) : undefined;
		if (!row || e.props.hasSurvey) return next(e);
		const { Text } = $.ui.resolve(e);
		return <Text color={color(row.tone)} wrap="truncate-end">{row.text}</Text>;
	});

	on("ui.render", { component: "Pane", requestId: "audit" }, async ($, e) => {
		const a = await read($, auditAtom);
		const confirming = await read($, confirmAtom);
		const { Box, Text, Button } = $.ui.resolve(e);
		if (!a || a.faze === "zruseno") return <Text dimColor>Žádný audit neběží. Napiš třeba: zkontroluj tento počítač.</Text>;
		const line = (r: Row) => <Text key={r.key} color={color(r.tone)} dimColor={r.tone === "dim"} bold={r.bold === true}>{r.text}</Text>;
		const n = doneSteps(a);
		const running = a.faze === "audit";
		const waiting = a.ukoly.filter((t) => t.stav === "navrzeno").length;
		const approved = a.ukoly.filter((t) => t.stav === "schvaleno").length;
		const findings = a.kroky.flatMap((k) => k.nalezy);
		return (
			<Box flexDirection="column" overflowY="scroll" borderStyle="round" borderColor="claude" paddingX={1} width={e.props.bodyColumns}>
				<Text bold wrap="truncate-end">{`🛡 Audit · ${a.cil}`}</Text>
				<Text color={running ? "claude" : "success"}>{`${bar(n, STEPS.length, 20)} ${n}/${STEPS.length} kroků`}</Text>
				<Text dimColor>{`${SEV_ICON.kriticka} ${findings.filter((f) => f.zavaznost === "kriticka").length}  ${SEV_ICON.vysoka} ${findings.filter((f) => f.zavaznost === "vysoka").length}  ${SEV_ICON.stredni} ${findings.filter((f) => f.zavaznost === "stredni").length}  ${SEV_ICON.nizka} ${findings.filter((f) => f.zavaznost === "nizka").length}`}</Text>
				{running ? <Box flexDirection="column" marginTop={1}>{stepRows(a).map(line)}</Box> : null}
				{running && findings.length > 0 ? (
					<Box flexDirection="column" marginTop={1}>
						<Text bold>Zatím nalezeno</Text>
						{findings.map((f, i) => <Text key={`f${i}`}>{`${SEV_ICON[f.zavaznost]} ${f.nazev}`}</Text>)}
					</Box>
				) : null}
				{running ? null : (
					<Box flexDirection="column" marginTop={1}>
						<Text bold>{a.ukoly.length === 0 ? "Nic k opravě" : "Úkoly k opravě"}</Text>
						{waiting > 0 && !confirming ? <Button key="vse" onPress={() => askAll($, true)}>{`Schválit všechny (${waiting})`}</Button> : null}
						{waiting > 0 && confirming ? (
							<Box key="potvrzeni" flexDirection="column">
								<Text color="warning">{`Opravdu schválit všech ${waiting} úkolů? Některé mění systém nebo vyžadují restart.`}</Text>
								<Box gap={1}>
									<Button key="vse-ne" onPress={() => askAll($, false)}>Ne</Button>
									<Button key="vse-ano" onPress={() => choose($, "vse", true)}>Ano, schválit</Button>
								</Box>
							</Box>
						) : null}
						{approved > 1 ? <Button key="zpet-vse" onPress={() => takeBack($, "vse")}>{`Vzít zpět všechna schválení (${approved})`}</Button> : null}
						{approved > 0 ? <Button key="opravit" onPress={() => repair($)}>{`Opravit schválené (${approved})`}</Button> : null}
						{a.ukoly.map((t) => (
							<Box key={`t${t.cislo}`} flexDirection="column" marginTop={1}>
								<Text color={color(TASK[t.stav][1])} dimColor={TASK[t.stav][1] === "dim"}>{`${TASK[t.stav][0]} ${t.cislo}. ${SEV_ICON[t.nalez.zavaznost]} ${t.nalez.nazev}`}</Text>
								<Text dimColor>{`   ${TASK[t.stav][2]}${t.nalez.oprava.spravce ? " · potřebuje správce" : ""}${t.poznamka ? ` · ${t.poznamka}` : ""}`}</Text>
								{t.stav === "schvaleno" ? <Box paddingLeft={3}><Button key={`zpet${t.cislo}`} onPress={() => takeBack($, [t.cislo])}>Vzít zpět</Button></Box> : null}
								{t.stav === "navrzeno" ? (
									<Box flexDirection="column" paddingLeft={3}>
										<Text>{t.nalez.dopad}</Text>
										{t.nalez.oprava.postup.map((p, i) => <Text key={`p${i}`} dimColor>{`${i + 1}. ${p}`}</Text>)}
										{t.nalez.oprava.prikaz ? <Text color="claude">{t.nalez.oprava.prikaz}</Text> : null}
										<Box gap={1}>
											<Button key={`ano${t.cislo}`} onPress={() => choose($, [t.cislo], true)}>Schválit</Button>
											<Button key={`ne${t.cislo}`} onPress={() => choose($, [t.cislo], false)}>Nechat být</Button>
										</Box>
									</Box>
								) : null}
							</Box>
						))}
					</Box>
				)}
				{running ? null : (
					<Box flexDirection="column" marginTop={1}>
						<Text bold>Co se kontrolovalo</Text>
						{stepRows(a).flatMap((r, i) => [line(r), ...checkRows(a.kroky[i] as (typeof a.kroky)[number]).map(line)])}
					</Box>
				)}
			</Box>
		);
	});
}
