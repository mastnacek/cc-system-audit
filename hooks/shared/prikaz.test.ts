// What the guard understands of a shell command. When in doubt it is not reading.

import { expect, test } from "claude-code/testing";
import { jenCte, miriNa } from "./prikaz";

const stroje = ["nas.test", "192.0.2.10"];

test("only a remote command that names a watched machine concerns the guard", () => {
	expect(miriNa("ssh jan@nas.test 'ls'", stroje)).toBe(true);
	expect(miriNa("rsync -a x/ jan@192.0.2.10:/x/", stroje)).toBe(true);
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
		"cd /x && ssh nas.test 'timeout 5 du -sh /data'",
		"ssh nas.test \"awk -F: '{print $1}' /etc/passwd\"",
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
		"ssh nas.test < skript.sh",
		"scp x nas.test:/x",
		"rsync -a x/ nas.test:/x/",
		"ssh -o ProxyCommand='rm x' nas.test ls",
	]) expect([c, jenCte(c)]).toEqual([c, false]);
});
