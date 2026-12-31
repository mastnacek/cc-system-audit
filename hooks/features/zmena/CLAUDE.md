# Slice: zmena

## Proč existuje

Změny v domácí síti se dělaly ad hoc a deník se psal zpětně. Řez drží pořadí: mapa a deník, zkouška před, souhlas, jedna změna, zkouška po, zápis.

## Co dělá

- `zmena_start` vrátí mapu, úkoly a konec deníku a otevře panel.
- `zmena_navrh` přijme jen úplný návrh; nový návrh ruší souhlas.
- `zmena_krok` posouvá změnu; `proslo` a `vraceno` zapíší deník a teprve pak změnu uzavřou.
- `zmena_stav` řekne, co dál.

## Kontrakt

- **Čte i píše:** atom `zmena`, soubory projektu přes `shared/projekt`.

## Nepatří sem

| co | kam patří |
|---|---|
| pravidla přechodů a tvar deníku | `shared/zmena` |
| schválení | `zmena-panel` (jen člověk) |
| hlídání příkazů | `straz` |

## Pasti

- Souhlas se z disku nikdy neobnoví, změna v půlce ano.
- Bez nastavené složky se řez vůbec nezapojí.
