# Slice: panel

## Proč existuje

Uživatel má vidět, že agent plní kroky tak, jak jsou popsané, a rozhodnout o opravách.

## Co dělá

- Panel `audit`: seznam kroků se stavem, po auditu úkoly s tlačítky Schválit, Nechat být, Schválit všechny (až po potvrzení), Vzít zpět, Opravit schválené.
- Řádek nad promptem s průběhem.

## Kontrakt

- **Čte:** atomy `audit`, `potvrdit`. **Píše:** rozhodnutí člověka o úkolech a `potvrdit` (čeká se na druhé stisknutí).

## Nepatří sem

| co | kam patří |
|---|---|
| co se smí se stavem stát | `shared/engine` |
| schválení napsaným příkazem | `command` |

## Pasti

- Text a barvu řádků počítá `rows.ts` bez `$`; kreslení je v `register.tsx`.
- Barvy jen z motivu.
