# Slice: command

## Proč existuje

Panel nemusí být vidět (úzký terminál, vzdálená relace). Rozhodnout o úkolech musí jít i napsaným příkazem.

## Co dělá

`/system-audit` otevře panel; `ok <čísla|vse>` schválí, `ne <čísla>` odmítne, `stop` zruší rozběhnutý audit a odemkne shell.

## Kontrakt

- **Čte i píše:** atom `audit`, soubory přes `shared/store`.

## Nepatří sem

| co | kam patří |
|---|---|
| provedení opravy | `workflow` |

## Pasti

- Rozbor textu je v `parse.ts` a má test. Nejasný vstup nesmí nic schválit.
