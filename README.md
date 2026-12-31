# cc-system-audit

A Claude Code plugin that audits the security of a whole system, not of a project: this computer (Windows, Linux) or a machine you reach over SSH (Synology NAS, server, another PC). The agent cannot skip a step, reorder steps or claim something without evidence, because the plugin's engine hooks hold the procedure, not the prompt. A panel shows the steps as a to-do list while they are being done, and every finding becomes a new to-do with a proposed fix that waits for your approval.

The interface and reports are in Czech.

## Use

Say "zkontroluj tento počítač" or "udělej audit spravce@192.168.0.10", or run `/cc-system-audit:audit`.

| Command | What it does |
|---|---|
| `/system-audit` | opens the panel |
| `/system-audit ok 1 3`, `ok vse` | approves repair tasks |
| `/system-audit ne 2`, `ne vse` | declines tasks, approved ones too |
| `/system-audit stop` | drops a running audit and unlocks the shell |

In a container (distrobox, toolbox, Docker) the audit says so and sees only the container. To audit the computer, run Claude Code in a terminal on the computer itself.

## The procedure

Eleven steps, 31 checks, always in this order: identity, updates, vulnerabilities, end of support, protection, accounts, network access, autostart, data and backups, traces of compromise, hardware and performance.

- **Evidence** is collected by fixed read-only scripts (`collectors/`), run by the plugin. While the audit runs, the agent's own Bash, PowerShell, Edit and Write are locked.
- **Each step must answer every check** as `ok`, `nalez` (finding), `nezkontrolovano` (not checked) or `netyka_se` (not applicable). A quote is compared with the evidence word for word. Where the evidence is incomplete, `ok` is refused.
- **SSH keys** are listed with the device that used them and when, from the system's own log, so a dead key can be told from one in daily use.
- **Findings** carry severity, evidence, impact, steps, command, way back and how to verify. After the audit they become tasks.
- **Only you approve tasks**, in the panel or by the command. Approving all asks for confirmation, and an approval can be taken back until the repair starts. A task closes only after the check was run again.
- **The next audit** of the same machine says what is new, what stays and what was fixed.

Reports and evidence are kept in `~/.claude/system-audit/<machine>/<time>/`.

## Administrator rights

An audit without them misses too much, so it does not start unless you ask for an incomplete one.

- **This Windows computer:** Windows shows one Yes/No prompt. Only the collector script gets the rights, after its SHA-256 was checked again; the agent never does. It writes its output to a folder that you can read and only administrators can write, and ends.
- **WSL:** the collector runs as root.
- **SSH:** see below.

## Remote machines

SSH uses your keys and `~/.ssh/config`. The plugin never enters a password and never accepts an unknown host key: connect once by hand first and check the fingerprint. The remote side needs `sh` (Linux, DSM) or PowerShell (Windows); nothing is installed there. The account needs root or passwordless sudo; when it has neither, the audit does not start and says how to allow sudo for the time of the audit.

## What leaves the computer

- The evidence goes to Claude, as anything the agent reads. Values that look like passwords and keys are hidden first.
- The full list of installed programs does not: it is matched locally and only the matches are shown.
- CISA KEV, endoflife.date and NÚKIB are downloaded as whole public lists, so no request says what you have installed.

## Changes in a home network

Optional, off until you set a folder in the plugin's options (`slozka`). The folder is yours and private: `NAS_map.md` (what is stored where), `ukoly.md` (tasks), `zmeny.md` (diary). The plugin holds nothing about your household.

Every change goes the same way: map and diary, decision (three options and free text), test before, your approval, one change, the same test after, diary entry. The panel shows the seven steps and the exact text you approve; an edited proposal needs a new approval. A change does not close without the test after it and the entry.

| Command | What it does |
|---|---|
| `/zmena` | opens the panel |
| `/zmena ok`, `/zmena ne` | approves or drops the change |

With `stroje` set (addresses of the NAS, router and so on), a shell command to them passes during an open change only when it reads or once the approved change is under way. With no change open nothing is blocked; the machine and the program names are noted in `data/prikazy.log`, never the arguments. This helps against forgetting. It is not a security boundary: a script, an SSH alias or a click in a browser goes around it.

## Limits

It reads configuration and state; it is not an antivirus, a penetration test or proof that a machine is clean. KEV names no versions, so matches are judged by the model. A compromised machine can lie to any script that runs on it. macOS is not supported.

## Install

```
/plugin marketplace add mastnacek/cc-system-audit
/plugin install cc-system-audit@cc-system-audit
```

MIT
