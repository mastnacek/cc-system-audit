# Slice: zmena-panel

## Proč existuje

Uživatel má vidět, ve kterém kroku změna je, a schválit přesně ten text, který vidí.

## Co dělá

Panel `zmena`, řádek nad promptem (když neběží audit) a příkaz `/zmena`, `ok`, `ne`.

## Kontrakt

- **Čte:** atom `zmena`. **Píše:** jen rozhodnutí člověka.

## Pasti

- Tlačítko nese otisk vykresleného návrhu; změněný návrh se jím neschválí.
- Psané schválení bere jen původ `composer`.
