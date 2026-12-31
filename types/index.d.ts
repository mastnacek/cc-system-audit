// The plugin's type contract: every value it keeps in $.state, under its name.
export type Os = "windows" | "linux";
export type Severity = "kriticka" | "vysoka" | "stredni" | "nizka";
export type Verdict = "ok" | "nalez" | "nezkontrolovano" | "netyka_se";
export type StepStatus = "ceka" | "sbira" | "hodnoti" | "hotovo";
export type TaskStatus = "navrzeno" | "schvaleno" | "odmitnuto" | "probiha" | "overuje" | "hotovo" | "nejde";

export type CheckResult = { id: string; verdikt: Verdict; souhrn: string; dukaz: string };
export type Fix = { postup: string[]; prikaz?: string; navrat?: string; overeni: string; spravce: boolean };
export type Finding = { kontrola: string; nazev: string; zavaznost: Severity; dukaz: string; dopad: string; oprava: Fix };
export type StepState = { id: string; stav: StepStatus; kontroly: CheckResult[]; nalezy: Finding[] };
export type Task = { cislo: number; krok: string; nalez: Finding; stav: TaskStatus; poznamka?: string; vysledek?: string };
export type Change = { kontrola: string; zmena: "nove" | "trva" | "vyreseno" };

/** The elevated collector: its process and the folder it writes to. */
export type Elevated = { pid: number; slozka: string };

/** One audit of one machine, from the first step to the last fixed task. */
export type Audit = {
	id: string;
	cil: string;
	os: Os;
	slozka: string;
	zacatek: string;
	konec?: string;
	faze: "audit" | "opravy" | "zruseno";
	kroky: StepState[];
	ukoly: Task[];
	souhrn?: string;
	zmeny?: Change[];
	predchozi?: string;
	/** Where the collector running with administrator rights leaves its evidence. */
	spravce?: Elevated;
};

export type ZmenaStav = "zalozena" | "navrzena" | "schvalena" | "provadi" | "provedena" | "overena" | "neprosla" | "uzavrena" | "zrusena";

/** What the person approves: one change, how to undo it and how to tell that everything still works. */
export type ZmenaNavrh = {
	zarizeni: string;
	co: string;
	dopad: string;
	navrat: string;
	zkouska: string;
	/** What the test showed before the change. */
	pred: string;
	prikazy: string[];
	/** Can cut off access: firewall, SSH, SMB, accounts, VPN. */
	citlive: boolean;
	druhaCesta?: string;
	rozhodnuti?: string;
};

/** One change in the home network, from the map to the diary. `souhlas`: the person approved it in this session. */
export type Zmena = { id: string; nazev: string; zacatek: string; stav: ZmenaStav; navrh?: ZmenaNavrh; po?: string; vysledek?: string; souhlas?: boolean };

declare module "claude-code" {
	interface PluginState {
		"cc-system-audit": {
			audit: Shaped<Audit | null>;
			/** The panel waits for a second press before it approves every task. */
			potvrdit: boolean;
			zmena: Shaped<Zmena | null>;
		};
	}
}
