# Slice: lock

## Proč existuje

Během auditu má na stroj sahat jen neměnný sběrač. Bez řezu by si model mohl důkazy obstarat nebo stav změnit vlastním příkazem.

## Co dělá

`tool.call` pro Bash, PowerShell, Edit, Write a NotebookEdit vrátí `{ deny }`, dokud je `audit.faze === "audit"`. Po `audit_finish` se zámek otevře, aby šlo opravovat.

## Kontrakt

- **Čte:** atom `audit`. **Píše:** nic.

## Nepatří sem

| co | kam patří |
|---|---|
| zrušení auditu | `command` (`/system-audit stop`) |
| povolení opravy | `workflow` (`audit_fix`) |

## Pasti

- Není to bezpečnostní hranice: nástroje jiných pluginů a MCP serverů nezamyká.
- Při vyřazení pluginu zmizí i zámek; co pak dělat, říká skill.
