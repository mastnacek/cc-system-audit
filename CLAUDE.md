# cc-system-audit

Bezpečnostní audit systému (Windows, Linux, NAS přes SSH) s postupem, který drží engine, ne prompt.

## Zásady, které se nesmí rozbít

- Sběrače v `collectors/` jen čtou. `windows.ps1` je ASCII pro PowerShell 5.1, `linux.sh` POSIX sh (běží i na Synology).
- `ok` nejde bez doslovné citace a nikdy u neúplného důkazu. Co se nepřečetlo, sběrač ohlásí `@@NA`.
- Práva správce dostane jen `windows.ps1` přes `spravce.ps1` (jeden dotaz UAC, otisk SHA-256 znovu ověřený v procesu s právy), nikdy model. Bez práv se audit nespustí, leda na výslovné přání.
- Úkoly schvaluje jen člověk (tlačítko nebo napsaný příkaz), žádný nástroj modelu.
- Seznam programů (`@@LOCAL`) nejde modelu ani do sítě; veřejné seznamy se stahují celé.
- SSH nikdy nepřijme neznámý klíč stroje ani se neptá na heslo.
- Repozitář je veřejný: žádná skutečná adresa, jméno ani cesta z domácnosti, ani v testech. Data jsou ve složce z nastavení `slozka`.
- Změnu schvaluje jen člověk a jen text, který viděl. Souhlas se z disku neobnovuje.
- Skill se nesmí jmenovat jako příkaz (`/zmena`, `/system-audit`): napsaný příkaz by otevřel skill. Hlídá `vsa-check.sh`.
- Nová kontrola = řádek v `hooks/shared/schema.ts` **a** stejné id v obou sběračích.

## Příkazy

```sh
# vše spouštěj ze složky pluginu 
claude plugin validate .        # validátor enginu: atomy, on/$, registrace
claude plugin test .            # všechny *.test.ts
scripts/vsa-check.sh            # hranice řezů
npx -y -p typescript tsc -p . --noEmit   # typy (po prvním načtení enginem)
```

**Brána před commitem: všechny čtyři zelené.**

Vývoj naživo: `claude --plugin-dir .` (hot reload). Je-li plugin zároveň
nainstalovaný z marketplace, nejdřív `claude plugin disable cc-system-audit@cc-system-audit`,
jinak běží dvakrát.

## Architektura

```
hooks/
  register.tsx        kořen kompozice — jen zapojí řezy
  features/<řez>/     jedna funkce = jedna složka (hooky, logika, testy, CLAUDE.md)
  shared/             technika bez obchodní logiky; nezná řezy
types/index.d.ts      kontrakt $.state — jediné místo, kde se řezy potkají
```

## Řezy

- `workflow` — nástroje `audit_*`: pořadí kroků, sběr, kontrola schématu, uzavření, opravy
- `lock` — během auditu zamkne Bash, PowerShell, Edit a Write
- `panel` — kroky a úkoly na obrazovce, schvalovací tlačítka, řádek nad promptem
- `command` — `/system-audit`: panel, schválení, zrušení
- `zmena` — nástroje `zmena_*`: postup jedné změny v domácí síti a zápis deníku
- `zmena-panel` — kroky změny, schválení, `/zmena`
- `straz` — hlídá příkazy na stroje z nastavení `stroje`

Poslední tři se zapojí, jen když je nastavená `slozka`.

Ve `shared/`: `schema` (kroky a kontroly), `engine` (pravidla bez `$`), `evidence`, `admin` (práva správce), `intel` (KEV, endoflife.date, NÚKIB), `collect`, `target`, `store`, `report`, `zmena` (pravidla změny), `projekt` (soubory domácí sítě), `prikaz` (čte příkaz, nebo mění?).
