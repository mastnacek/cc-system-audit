# Slice: straz

## Proč existuje

Připomíná postup ve chvíli, kdy na něj agent zapomene: příkaz na hlídané zařízení mimo schválenou změnu.

## Co dělá

- Otevřená změna: na hlídaný stroj projde čtení, jiné příkazy až ve stavu `provadi` nebo `neprosla` (vracení).
- Žádná změna: nic neblokuje, jen zapíše příkaz do `data/prikazy.log` ve složce projektu.
- Prohlížeč: jedna připomínka při otevření zařízení. Konec odpovědi: jedno upozornění na nedokončenou změnu.

## Kontrakt

- **Čte:** atom `zmena`. **Píše:** soukromý protokol.

## Pasti

- **Není to bezpečnostní hranice.** Alias z `~/.ssh/config`, skript nebo kliknutí v prohlížeči ji obejde.
- Rozbor příkazu je v `shared/prikaz`: co nezná, bere jako změnu.
- Hook bez `.catch` při chybě propouští; tenhle ho má a odmítne.
