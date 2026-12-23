# Slice: workflow

## Proč existuje

Drží postup auditu: kroky jdou v pořadí ze `shared/schema`, krok končí jen úplnou a doloženou odpovědí a z nálezů vzniknou úkoly. Bez něj zůstane jen prompt, který jde obejít.

## Co dělá

- `audit_start` (`tool.run`, za dotazem na povolení) založí audit a otevře panel.
- `audit_collect` spustí sběrač kroku; `audit_submit` ověří odpověď proti schématu a důkazům a posune na další krok.
- `audit_finish` vytvoří úkoly, porovná s minulým auditem a zapíše report.
- `audit_fix` provádí jen schválený úkol; `hotovo` přijme až po novém sběru (`overit`).
- `audit_status` vrátí stav, i po zkrácení konverzace.

## Kontrakt

- **Čte i píše:** atom `audit`, soubory přes `shared/store`.

## Nepatří sem

| co | kam patří |
|---|---|
| pravidla pro přijetí kroku a změny stavu | `shared/engine` |
| co se kontroluje | `shared/schema` a `collectors/` |
| schválení úkolu | `panel`, `command` (jen člověk) |
| zámek shellu | `lock` |

## Pasti

- Hook má omezený vlastní výpočetní čas; při překročení engine vyřadí celý plugin. Čekání na `$` se nepočítá. Porovnávání seznamů proto vždy přes index.
- `$` smí přes import jen do deklarace funkce, ne do šipkové funkce v konstantě.
