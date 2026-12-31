# linux.sh - evidence collector for Linux and Synology DSM. READ-ONLY: no command here changes the system.
# Runs as `sh -s` with the script on stdin; the plugin prepends KROK=<step>. ASCII, POSIX sh.
# Output: "@@CHECK <id>", its lines, "@@NA <reason>" where it could not be read; "@@LOCAL <name>" never reaches the model.
export LC_ALL=C PATH="$PATH:/usr/sbin:/sbin:/usr/local/sbin:/usr/syno/bin:/usr/syno/sbin"
exec 2>/dev/null
R=""
if [ "$(id -u)" != 0 ] && command -v sudo >/dev/null && sudo -n true; then R="sudo -n"; fi
ROOT=0; { [ "$(id -u)" = 0 ] || [ -n "$R" ]; } && ROOT=1
c() { echo "@@CHECK $1"; }
na() { echo "@@NA $1"; }
has() { command -v "$1" >/dev/null; }
# Escapes markers in foreign text and says so when it cuts.
s() { awk -v n="${1:-60}" '{sub(/^@@/," @@")} NR<=n{print} END{if(NR==0)print "(prazdny vystup)"; if(NR>n)print "(ZKRACENO: ukazano " n " z " NR " radku)"}'; }
OSTREE=0; [ -e /run/ostree-booted ] && has rpm-ostree && OSTREE=1
SYNO=0; [ -f /etc.defaults/VERSION ] && [ -d /usr/syno ] && SYNO=1

programy() {
  if [ $SYNO = 1 ]; then synopkg list | sed 's/^\([^:]*\)-\([0-9][^:]*\):.*/\1\t\2/'
  elif has dpkg-query; then dpkg-query -W -f '${db:Status-Abbrev}\t${Package}\t${Version}\n' | awk -F'\t' '$1 ~ /^ii/{print $2"\t"$3}'
  elif has rpm; then rpm -qa --qf '%{NAME}\t%{VERSION}-%{RELEASE}\n'
  elif has pacman; then pacman -Q | tr ' ' '\t'
  elif has apk; then apk info -v | sed 's/-\([0-9]\)/\t\1/'
  fi
  printf 'linux kernel\t%s\n' "$(uname -r)"
}

# Successful SSH logins as the system logged them, oldest first.
ssh_zaznamy() {
  # Old systemd prints "-- No entries --" even with -q: only a line naming sshd is a record.
  if has journalctl && $R journalctl -q --no-pager -n1 _UID=0 -t sshd -t sshd-session | grep -q 'sshd.*\[[0-9]*\]:'; then $R journalctl -q --no-pager -o short-iso _UID=0 -t sshd -t sshd-session | grep 'sshd.*\[[0-9]*\]:'
  else for f in /var/log/auth.log.1 /var/log/auth.log /var/log/secure; do $R test -r $f && $R cat $f; done | grep sshd; fi
}

# Every allowed SSH key with the device that really used it: the comment on a key is only a note and may be old.
# A login name is chosen by the caller and gets into the log, so only a line whose program is sshd
# and whose message begins with "Accepted" counts.
# One stream with a letter in front of each line: N neighbours, T Tailscale names, Z first record, L logins, F file, K key.
klice() {
  if ! has ssh-keygen; then echo "chybi ssh-keygen, pouziti klicu nejde dolozit"; fi
  { has ip && ip neigh | sed 's/^/N /'; has tailscale && tailscale status | sed 's/^/T /'
    ssh_zaznamy | awk '!match($0, /^([A-Z][a-z][a-z] +[0-9]+ [0-9:]+|[0-9][0-9][0-9][0-9]-[^ ]+) [^ ]+ sshd(-session)?\[[0-9]+\]: /) { next }
      { m = substr($0, RLENGTH + 1); den = ($1 ~ /^[0-9][0-9][0-9][0-9]-/) ? substr($1, 1, 10) : $1 " " $2; if (!z++) print "Z " den; gsub(/ /, "_", den)
        if (m ~ /^Accepted [a-z\/-]+ for [^ ]+ from [0-9A-Fa-f.:]+(%[^ ]+)? port [0-9]+ ssh2/) { split(m, a, " "); print "L", den, a[2], a[4], a[6], (a[2] == "publickey" ? a[11] : "-") } }'
    for h in $(awk -F: '$7 !~ /(nologin|false)$/{print $6}' /etc/passwd | sort -u); do f=$h/.ssh/authorized_keys
      if $R test -r $f; then echo "F $f: klicu s omezenim (from=, command=): $($R grep -cE '^[^#]*(from|command)="' $f)"
        if has ssh-keygen; then $R cat $f | ssh-keygen -lf - | sed 's/^/K /'; else $R awk '!/^#/ && NF{print "K - - " $NF " -"}' $f; fi; fi; done; } | awk '
    function kdo(a,  j, r) { r = a; if (a in jmeno) r = r " = " jmeno[a]
      if (a in mac) for (j in mac) if (j != a && mac[j] == mac[a] && j !~ /:/) r = r " = stejna sitova karta jako " j
      return r }
    $1 == "N" { for (i = 2; i < NF; i++) if ($i == "lladdr") mac[$2] = $(i + 1); next }
    $1 == "T" { if ($2 ~ /^[0-9]/) jmeno[$2] = "Tailscale " $3 " (" $5 ")"; next }
    $1 == "Z" { od = substr($0, 3); print "zaznamy SSH sahaji od: " od; next }
    $1 == "L" { den = $2; gsub(/_/, " ", den); ip = $5; sub(/%.*/, "", ip)
      if ($3 == "publickey") { n[$6]++; kdy[$6] = den; odkud[$6] = ip } else { h = $4 " z " ip; hn[h]++; hk[h] = den; hi[h] = ip }; next }
    !bez && ($1 == "F" || $1 == "K") { bez = 1; if (od == "") print "ZAZNAMY SSH NEJSOU: pouziti klicu nejde posoudit" }
    $1 == "F" { print substr($0, 3); next }
    $1 == "K" { p = ""; for (i = 4; i < NF; i++) p = p $i " "
      print "  " p $NF " | " (od == "" ? "pouziti nezname" : ($3 in n) ? "pouzit " n[$3] "x, naposledy " kdy[$3] " z " kdo(odkud[$3]) : "v zaznamech ani jednou") }
    END { print "prihlaseni heslem:"; for (h in hn) print "  " h (kdo(hi[h]) == hi[h] ? "" : substr(kdo(hi[h]), length(hi[h]) + 1)) " " hn[h] "x, naposledy " hk[h] }'
  echo "(konec seznamu klicu; cizi domovske slozky precte jen spravce: $([ $ROOT = 1 ] && echo prectene || echo NEPRECTENE))"
}

case "$KROK" in
identita)
  c system
  { uname -srm; [ $SYNO = 1 ] && grep -E 'productversion|buildnumber|smallfix' /etc.defaults/VERSION; [ $SYNO = 1 ] && head -1 /proc/sys/kernel/syno_hw_version
    grep -E '^(PRETTY_NAME|ID|VERSION_ID)=' /etc/os-release; echo "pocitac: $(hostname)"; has systemd-detect-virt && echo "virtualizace: $(systemd-detect-virt)"; } | s
  c uzivatel
  { id; echo "prava spravce pro audit: $([ $ROOT = 1 ] && echo ano || echo ne)"; } | s
  c cas
  { uptime; date; if has timedatectl; then timedatectl | grep -Ei 'synchron|ntp|zone'; else echo "timedatectl neni"; fi; } | s
  ;;
aktualizace)
  c cekajici
  if [ $SYNO = 1 ]; then
    if [ $ROOT = 1 ]; then { echo "DSM:"; $R synoupgrade --check; echo "balicky:"; $R synopkg checkupdateall; } | s 80; else na "kontrola aktualizaci DSM potrebuje spravce"; fi
  elif has apt-get; then
    { l=/var/lib/apt/periodic/update-success-stamp; [ -e $l ] || l=/var/lib/apt/lists; echo "seznam balicku obnoven: $(date -r $l '+%F %H:%M')"
      apt-get -s -o Debug::NoLocking=1 dist-upgrade | awk '/^Inst/{n++; if(/[Ss]ecurity/){b++; print "BEZPECNOSTNI " $2 " " $3 " -> " $4}} END{print "celkem ceka: " n+0 ", z toho bezpecnostnich: " b+0}'; } | s 80
  elif [ $OSTREE = 1 ]; then { echo "obraz systemu (rpm-ostree); stari poznas podle data u Version, dnes je $(date +%F):"; rpm-ostree status; } | s 60; na "novejsi obraz se bez stahovani zjistit neda"
  elif has dnf; then { dnf -q updateinfo list --security; echo "--- vse:"; dnf -q check-update | wc -l; } | s 80
  elif has pacman; then
    if has checkupdates; then { checkupdates; echo "--- arch-audit:"; if has arch-audit; then arch-audit -u; else echo "arch-audit neni nainstalovany"; fi; } | s 100; else na "chybi checkupdates (pacman-contrib)"; fi
  elif has zypper; then zypper -n lp | s 80
  elif has apk; then apk version -l '<' | s 80
  else na "neznamy spravce balicku"; fi
  c automaticke
  if [ $SYNO = 1 ]; then grep -Ei 'upgrade|autoupdate|smart' /etc/synoinfo.conf | s 20
  elif has apt-get; then { apt-config dump | grep -E 'Periodic::(Update-Package-Lists|Unattended-Upgrade) '; dpkg -l unattended-upgrades | tail -1; } | s
  elif [ $OSTREE = 1 ]; then { echo "rpm-ostree politika: $(grep -E "^#?AutomaticUpdatePolicy" /etc/rpm-ostreed.conf || echo vychozi)"; echo "rpm-ostreed-automatic.timer: $(systemctl is-enabled rpm-ostreed-automatic.timer)"; } | s
  elif has systemctl; then { echo "casovace aktualizaci:"; systemctl list-timers --all --no-pager | grep -Ei 'dnf|packagekit|update|upgrade'; } | s
  else na "nelze zjistit"; fi
  c restart
  { [ -f /var/run/reboot-required ] && { echo "RESTART JE POTREBA"; cat /var/run/reboot-required.pkgs; } || echo "soubor reboot-required neni"
    [ $OSTREE = 1 ] && { rpm-ostree status --pending-exit-77 >/dev/null; [ $? = 77 ] && echo "RESTART JE POTREBA: ceka pripraveny obraz" || echo "pripraveny obraz neceka"; }
    echo "bezi jadro: $(uname -r)"; echo "nainstalovana jadra: $(ls /lib/modules | tr '\n' ' ')"; } | s 30
  ;;
zranitelnosti|podpora)
  echo "@@LOCAL programy"; programy | sed 's/^@@/ @@/'
  echo "@@LOCAL system"; grep -E '^(ID|VERSION_ID|PRETTY_NAME)=' /etc/os-release; [ $SYNO = 1 ] && { echo "ID=synology"; grep -E 'productversion' /etc.defaults/VERSION; }
  ;;
ochrana)
  c antivirus
  { for p in clamd freshclam falcon-sensor mdatp ds_agent wazuh-agentd ossec-agentd fail2ban-server crowdsec sshguard auditd; do ps -e -o comm= | grep -q "^$p" && echo "bezi: $p"; done
    [ $SYNO = 1 ] && synopkg list --name | grep -Ei 'antivirus|securityadvisor'; echo "(konec seznamu ochrannych sluzeb)"; } | s
  c oslabeni
  { if has getenforce; then echo "SELinux: $(getenforce)"; fi; [ -r /sys/module/apparmor/parameters/enabled ] && echo "AppArmor: $(cat /sys/module/apparmor/parameters/enabled)"
    for k in kernel.randomize_va_space kernel.kptr_restrict kernel.dmesg_restrict kernel.unprivileged_bpf_disabled kernel.yama.ptrace_scope fs.protected_symlinks fs.protected_hardlinks fs.suid_dumpable net.ipv4.ip_forward net.ipv4.conf.all.rp_filter net.ipv4.conf.all.accept_redirects net.ipv4.tcp_syncookies; do
      f=/proc/sys/$(echo $k | tr . /); [ -r $f ] && echo "$k = $(cat $f)"; done; } | s
  c firewall
  if [ $ROOT = 1 ]; then { has ufw && $R ufw status verbose; has firewall-cmd && $R firewall-cmd --list-all; if has nft; then $R nft list ruleset; fi; if has iptables; then $R iptables -S; fi; } | s 90
  else { f=0; for u in ufw firewalld nftables; do st=$(systemctl is-active $u); [ -n "$st" ] && { echo "$u: $st"; f=1; }; done; [ -r /etc/ufw/ufw.conf ] && { grep ENABLED /etc/ufw/ufw.conf; f=1; }; [ $f = 1 ]; } | s; na "pravidla firewallu precte jen spravce"; fi
  ;;
ucty)
  c spravci
  { echo "UID 0: $(awk -F: '$3==0{print $1}' /etc/passwd | tr '\n' ' ')"; getent group sudo wheel admin administrators || grep -E '^(sudo|wheel|admin|administrators):' /etc/group
    echo "ucty s prihlasenim:"; awk -F: '$7 !~ /(nologin|false|sync|halt|shutdown)$/{print $1 " uid=" $3 " " $7}' /etc/passwd
    [ $ROOT = 1 ] && { echo "sudoers bez hesla:"; $R grep -rhE '^[^#].*NOPASSWD' /etc/sudoers /etc/sudoers.d; }; } | s 80
  c hesla
  if [ $ROOT = 1 ]; then { echo "ucty s prazdnym heslem: $($R awk -F: '$2==""{print $1}' /etc/shadow | tr '\n' ' ')"; echo "ucty s heslem: $($R awk -F: '$2 ~ /^\$/{print $1}' /etc/shadow | tr '\n' ' ')"; grep -E '^PASS_(MAX|MIN)_DAYS' /etc/login.defs; grep -hE 'pam_(pwquality|cracklib|faillock|tally2)' /etc/pam.d/* | sort -u; } | s
  else na "/etc/shadow precte jen spravce"; fi
  c klice
  klice | s 90
  ;;
pristup)
  c porty
  if has ss; then $R ss -H -tulpn | awk '{print $1, $5, $7}' | sort -u | s 80; elif has netstat; then $R netstat -tulpn | awk 'NR>2{print $1, $4, $NF}' | sort -u | s 80; else na "chybi ss i netstat"; fi
  c vzdaleny
  if has sshd || [ -f /etc/ssh/sshd_config ]; then
    if [ $ROOT = 1 ] && o=$($R "$(command -v sshd)" -T) && [ -n "$o" ]; then echo "$o" | grep -Ei '^(port|permitrootlogin|passwordauthentication|pubkeyauthentication|kbdinteractiveauthentication|permitemptypasswords|maxauthtries|allowusers|allowgroups|x11forwarding|listenaddress) ' | s
    elif [ -r /etc/ssh/sshd_config ]; then { echo "ze souboru (vychozi hodnoty nejsou videt):"; grep -hvE '^[[:space:]]*(#|$)' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf; } | s
    else na "nastaveni SSH precte jen spravce"; fi
  else echo "SSH server neni nainstalovany"; fi
  c sdileni
  { [ -r /etc/exports ] && { echo "NFS:"; grep -vE '^[[:space:]]*(#|$)' /etc/exports; }; f=/etc/samba/smb.conf; [ $SYNO = 1 ] && f=/etc/samba/smb.share.conf; if [ -r $f ]; then echo "Samba ($f):"; grep -Ei '^\[|path|guest|public|writable|read only|min protocol' $f; else echo "Samba: soubor $f neni nebo nejde cist"; fi
    has docker && { echo "Docker, zverejnene porty:"; $R docker ps --format '{{.Names}} {{.Image}} {{.Ports}}' || echo "docker nejde precist bez opravneni"; }; } | s 80
  ;;
autostart)
  c sluzby
  if has systemctl && systemctl list-units >/dev/null; then { echo "zapnute sluzby:"; systemctl list-unit-files --type=service --state=enabled --no-legend --no-pager | awk '{print $1}' | tr '\n' ' '; echo; echo "vlastni jednotky v /etc a /usr/local:"; find /etc/systemd/system /usr/local/lib/systemd "$HOME/.config/systemd/user" -maxdepth 2 -type f -name '*.service' -exec sh -c 'for f; do echo "$f: $(grep -m1 ^ExecStart= "$f")"; done' x {} +; echo "selhane:"; systemctl --failed --no-legend --no-pager; } | s 90
  elif [ $SYNO = 1 ]; then { synopkg list --name; ls /usr/local/etc/rc.d; } | s 90
  else ls /etc/init.d | s 90; fi
  c ulohy
  { for f in /etc/crontab /etc/cron.d/*; do [ -r $f ] && { echo "$f:"; grep -vE '^[[:space:]]*(#|$)' $f; }; done; echo "crontab $(id -un):"; crontab -l | grep -vE '^[[:space:]]*(#|$)'
    [ $ROOT = 1 ] && { echo "crontaby uzivatelu:"; $R sh -c 'grep -HvE "^[[:space:]]*(#|$)" /var/spool/cron/crontabs/* /var/spool/cron/*'; }; echo "cron.daily/hourly: $(ls /etc/cron.hourly /etc/cron.daily /etc/cron.weekly | tr '\n' ' ')"; has systemctl && { echo "casovace:"; systemctl list-timers --all --no-legend --no-pager | awk '{print $(NF-1)}' | tr '\n' ' '; }; } | s 90
  c start
  { [ -s /etc/ld.so.preload ] && { echo "POZOR ld.so.preload:"; cat /etc/ld.so.preload; } || echo "ld.so.preload: prazdny nebo neni"; [ -s /etc/rc.local ] && grep -vE '^[[:space:]]*(#|$)' /etc/rc.local
    echo "profile.d: $(ls /etc/profile.d | tr '\n' ' ')"; grep -nHE 'curl|wget|nc |base64|/dev/tcp|eval' "$HOME/.bashrc" "$HOME/.profile" "$HOME/.bash_profile" "$HOME/.zshrc"; echo "autostart: $(ls /etc/xdg/autostart "$HOME/.config/autostart" | tr '\n' ' ')"; echo "(konec)"; } | s 60
  ;;
data)
  c sifrovani
  if has lsblk; then { lsblk -o NAME,TYPE,FSTYPE,SIZE,MOUNTPOINT; echo "svazky crypt: $(lsblk -rno TYPE | grep -c crypt)"; } | s 60; elif [ $SYNO = 1 ]; then { grep -E '^/dev' /proc/mounts | awk '{print $1,$2,$3}'; ls -d /volume*/@*@; } | s; else na "chybi lsblk"; fi
  c zalohy
  { for p in restic borg borgmatic duplicity rsnapshot timeshift snapper kopia rclone syncoid; do has $p && echo "nainstalovano: $p"; done; [ $SYNO = 1 ] && synopkg list --name | grep -Ei 'backup|snapshot|replication|drive'
    has systemctl && systemctl list-timers --all --no-legend --no-pager | grep -Ei 'backup|restic|borg|snap|timeshift|kopia'; grep -rhiE 'backup|restic|borg|rsync|rclone' /etc/crontab /etc/cron.d | grep -v '^#'; echo "(konec seznamu znamek zalohovani)"; } | s
  c disky
  { df -hPT -x tmpfs -x devtmpfs -x overlay -x squashfs || df -hP; [ -r /proc/mdstat ] && grep -A1 '^md' /proc/mdstat; if [ $ROOT = 1 ] && has smartctl; then for d in /dev/sd? /dev/nvme?n1; do [ -e $d ] && echo "$d $($R smartctl -H $d | grep -Ei 'result|status')"; done; else echo "SMART: nezjisteno (spravce a smartctl)"; fi; } | s 60
  ;;
stopy)
  c podezrele
  { echo "spustitelne v docasnych slozkach:"; find /tmp /var/tmp /dev/shm -xdev -type f -perm /111 | head -20; echo "bezi ze smazaneho nebo docasneho souboru:"; for e in /proc/[0-9]*/exe; do t=$($R readlink $e); case "$t" in *' (deleted)'|/tmp/*|/var/tmp/*|/dev/shm/*) echo "$e -> $t";; esac; done | head -20
    echo "SUID mimo obvykla mista:"; find /home /opt /usr/local /tmp /var -xdev -type f -perm -4000 | head -20; echo "(konec)"; } | s 70
  c sit
  { echo "hosts:"; grep -vE '^[[:space:]]*(#|$)' /etc/hosts; echo "DNS:"; grep -E '^nameserver' /etc/resolv.conf; env | grep -i '_proxy='; echo "odchozi spojeni:"; if has ss; then $R ss -H -tnp state established | awk '{print $4, $5}' | grep -vE '127\.0\.0\.1|\[::1\]' | sort -u | head -40; fi; } | s 70
  c udalosti
  if has journalctl && [ -n "$($R journalctl -n1 -q)" ] && { [ $ROOT = 1 ] || id -nG | grep -qE 'adm|systemd-journal|wheel'; }; then { echo "neuspesna prihlaseni za 7 dni: $($R journalctl -q --since -7d | grep -cE 'Failed password|authentication failure|Invalid user')"; echo "nejcastejsi adresy:"; $R journalctl -q --since -7d | grep -oE 'Failed password.* from [0-9a-f.:]+' | awk '{print $NF}' | sort | uniq -c | sort -rn | head -5; echo "posledni prihlaseni:"; last -n 8 -w; } | s 40
  elif [ $ROOT = 1 ] && [ -r /var/log/auth.log ]; then { grep -cE 'Failed password' /var/log/auth.log; tail -5 /var/log/auth.log; } | s
  else na "zaznamy precte jen spravce nebo skupina adm"; fi
  ;;
vykon)
  c hardware
  { if has lscpu; then lscpu | grep -E '^(Model name|CPU\(s\)|Core\(s\)|Thread|CPU max MHz|Socket)'; else grep -m1 'model name' /proc/cpuinfo; echo "vlaken: $(grep -c ^processor /proc/cpuinfo)"; fi
    grep MemTotal /proc/meminfo; if [ $ROOT = 1 ] && has dmidecode; then $R dmidecode -t memory | grep -E '^[[:space:]]*(Maximum Capacity|Number Of Devices|Size|Speed|Configured|Locator|Part Number)'; else echo "moduly pameti: nezjisteno (spravce a dmidecode)"; fi
    has lspci && lspci | grep -Ei 'vga|3d|display'; has nvidia-smi && nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv,noheader; has lsblk && lsblk -dno NAME,ROTA,SIZE,MODEL | sed 's/^/disk (nazev, 1=plotny, velikost, model): /'; } | s 80
  c zatizeni
  { uptime; if [ -r /proc/pressure/cpu ]; then for p in cpu memory io; do echo "tlak $p: $(head -1 /proc/pressure/$p)"; done; fi
    if has vmstat; then vmstat 1 6; else head -1 /proc/stat; sleep 5; head -1 /proc/stat; fi; free -m || head -5 /proc/meminfo; echo "nejvic pameti:"; ps -eo rss,comm | sort -rn | head -8; echo "nejvic procesoru od startu procesu:"; ps -eo pcpu,comm | sort -rn | head -6; has nvidia-smi && nvidia-smi --query-gpu=utilization.gpu,memory.used,temperature.gpu --format=csv,noheader; } | s 70
  c nastaveni
  { echo "rizeni taktu: $(cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_governor || echo nezjisteno)"; echo "swappiness: $(cat /proc/sys/vm/swappiness)"; echo "swap:"; cat /proc/swaps; has systemctl && echo "fstrim.timer: $(systemctl is-enabled fstrim.timer)"
    for z in /sys/class/thermal/thermal_zone*; do [ -r $z/temp ] && echo "teplota $(cat $z/type): $(($(cat $z/temp) / 1000)) C"; done; has systemctl && { echo "sluzby v chybe:"; systemctl --failed --no-legend --no-pager; has systemd-analyze && echo "start: $(systemd-analyze | head -1)"; }
    $R dmesg | grep -iE 'out of memory|oom-kill|I/O error|throttl|machine check' | tail -8; echo "(konec)"; } | s 60
  ;;
esac
echo "@@END"
