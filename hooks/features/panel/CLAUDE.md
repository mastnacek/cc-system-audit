# Slice: panel

## Proč existuje

Uživatel má vidět, že agent plní kroky tak, jak jsou popsané, a rozhodnout o opravách.

## Co dělá

- Panel `audit`: seznam kroků se stavem, po auditu úkoly s tlačítky Schválit, Nechat být, Schválit všechny, Opravit schválené.
- Řádek nad promptem s průběhem.

## Kontrakt

- **Čte:** atom `audit`. **Píše:** jen rozhodnutí člověka o úkolech.

## Nepatří sem

| co | kam patří |
|---|---|
| co se smí se stavem stát | `shared/engine` |
| schválení napsaným příkazem | `command` |

## Pasti

- Text a barvu řádků počítá `rows.ts` bez `$`; kreslení je v `register.tsx`.
- Barvy jen z motivu.
