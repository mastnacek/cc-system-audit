// What the guard understands of a shell command. When in doubt it is not reading.

import { expect, test } from "claude-code/testing";
import { jenCte, miriNa, popis } from "./prikaz";

const stroje = ["nas.test", "192.0.2.10"];

test("only a remote command that names a watched machine concerns the guard", () => {
	expect(miriNa("ssh jan@nas.test 'ls'", stroje)).toBe(true);
	expect(miriNa("rsync -a x/ jan@192.0.2.10:/x/", stroje)).toBe(true);
	expect(miriNa("ssh jan@NAS.test ls", stroje)).toBe(true);
	expect(miriNa("\"ssh\" nas.test ls", stroje)).toBe(true);
	expect(miriNa("ssh jiny.test ls", stroje)).toBe(false);
	expect(miriNa("ssh 192.0.2.100 ls", stroje)).toBe(false);
	expect(miriNa("grep nas.test poznamky.md", stroje)).toBe(false);
});

test("plain reading passes", () => {
	for (const c of [
		"ssh jan@nas.test 'ls -la /data'",
		"ssh -o BatchMode=yes -p 22 jan@nas.test 'cat /etc/hosts | grep -v \"#\" | head -5' 2>&1 | grep -v x",
		"ssh nas.test 'df -h; cat /proc/mdstat 2>/dev/null && uptime'",
		"ssh nas.test 'for d in /a /b; do ls \"$d\"; done'",
		"ssh nas.test '/usr/local/bin/docker ps -a --format x'",
		"ssh nas.test 'docker compose logs backend'",
		"ssh nas.test 'cat x' > /tmp/h.txt",
		"timeout 10 ssh nas.test ls < /dev/null",
		"ssh \\\n  nas.test ls",
		"ssh nas.test ls | grep ssh",
		"ssh nas.test 'curl -s -o /dev/null -w \"%{http_code}\" localhost:8800/api/health'",
		"ssh nas.test 'crontab -l; synopkg list; docker compose -f x ps; ip route show dev eth0'",
		"cd /x && ssh nas.test 'timeout 5 du -sh /data'",
		"ssh nas.test \"awk -F: '{print \\$1}' /etc/passwd\"",
		"ssh nas.test 'sort -k2 -n x | uniq -c'",
	]) expect([c, jenCte(c)]).toEqual([c, true]);
});

test("anything that may change the machine is not reading", () => {
	for (const c of [
		"ssh nas.test 'ls; rm -rf /data/x'",
		"ssh nas.test 'cat a > b'",
		"ssh nas.test 'cat a >> b'",
		"ssh nas.test 'cat $(rm x)'",
		"ssh nas.test 'cat `rm x`'",
		"ssh nas.test 'ls\nrm x'",
		"ssh nas.test 'ls & rm x'",
		"ssh nas.test 'find / -name x -delete'",
		"ssh nas.test 'find / -exec rm {} +'",
		"ssh nas.test 'sed -i s/a/b/ x'",
		"ssh nas.test 'sudo ls'",
		"ssh nas.test 'sh -c \"rm x\"'",
		"ssh nas.test 'docker rm x'",
		"ssh nas.test 'docker compose up -d'",
		"ssh nas.test 'docker exec x ls'",
		"ssh nas.test 'awk \"BEGIN{system(1)}\"'",
		"ssh nas.test 'sort x -o y'",
		"ssh nas.test 'ip link set eth0 down'",
		"ssh nas.test",
		"echo 'rm x' | ssh nas.test sh -s",
		"timeout 5 ssh nas.test 'rm x'",
		"ssh nas.test > cat rm x",
		"ssh nas.test $'ls\\nrm x'",
		"echo a # it's\nssh nas.test 'rm x'\n# that's all",
		"ssh nas.test 'sed -n 1p x -Ei'",
		"ssh nas.test 'ip -batch x'",
		"ssh nas.test 'curl -X POST localhost/x'",
		"ssh nas.test 'curl localhost/x -o /etc/x'",
		"ssh nas.test 'crontab x'",
		"ssh nas.test 'docker compose -f x up'",
		"ssh.exe NAS.test 'rm x'",
		"ssh nas.test < skript.sh",
		"scp x nas.test:/x",
		"rsync -a x/ nas.test:/x/",
		"ssh -o ProxyCommand='rm x' nas.test ls",
		"ssh -F jine.conf nas.test ls",
		"bash -c \"ssh nas.test 'rm x'\"",
		"X='rm x'; ssh nas.test \"ls; $X\"",
		"ssh nas.test $X",
		"echo nas.test | xargs -I{} ssh {} rm x",
		"ssh nas.test ls; eval \"$X\"",
		"ssh nas.test ls && ssh nas.test 'rm x'",
		"ssh nas.test \"ls # it's\nrm x # '\"",
		"ssh nas.test \"cat <<K\n'\nK\nrm x\n'\"",
		"ssh nas.test 'sed -n 1p x -i'",
		"ssh nas.test 'sed -n \"1w y\" x'",
		"ssh nas.test \"awk '{print > \\\"y\\\"}' x\"",
		"ssh nas.test 'awk -f x.awk y'",
		"ssh nas.test 'sort --compress-program=rm x'",
		"ssh nas.test 'uniq a b'",
		"ssh nas.test 'ss -K'",
	]) expect([c, jenCte(c)]).toEqual([c, false]);
});

test("a note about a command never holds its arguments", () => {
	const p = popis("ssh jan@nas.test 'cat /x; mysql -pTajne1 db'", stroje);
	expect(p).toContain("nas.test ssh");
	expect(p.includes("Tajne1")).toBe(false);
	expect(popis("sshpass -p Tajne2 ssh nas.test ls", stroje).includes("Tajne2")).toBe(false);
	expect(popis("rsync -a x/ nas.test:/x/", stroje)).toBe("nas.test rsync");
});
