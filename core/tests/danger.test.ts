// Commands here are only parsed, never run.
import { describe, expect, it } from "vitest";
import { DANGER_RULES, dangerLevel, findDangers } from "../src/commands/danger";
import { splitCommand } from "../src/commands/split";

const rule = (line: string) => findDangers(line).map((d) => `${d.level}:${d.rule}`);

describe("danger rules", () => {
  const destructive: Array<[string, string]> = [
    ["rm -rf build", "delete-recursive"],
    ["rm -fr ./dist/", "delete-recursive"],
    ["sudo rm -r /var/tmp/x", "delete-recursive"],
    ["rm -f notes.txt", "delete-forced"],
    ["Remove-Item -Recurse -Force .\\node_modules", "delete-recursive"],
    ["Remove-Item .\\out -Rec", "delete-recursive"],
    ["ri -r dist", "delete-recursive"],
    ["rd /s /q build", "delete-recursive"],
    ["rmdir /S build", "delete-recursive"],
    ["del /s *.log", "delete-recursive"],
    ["del /f /q data.db", "delete-forced"],
    ["format D: /fs:ntfs", "format-disk"],
    ["diskpart", "disk-tool"],
    ["Format-Volume -DriveLetter E", "disk-tool"],
    ["Clear-Disk -Number 1 -RemoveData", "disk-tool"],
    ["dd if=image.img of=/dev/sda bs=4M", "disk-tool"],
    ["mkfs.ext4 /dev/sdb1".replace("mkfs.ext4", "mkfs"), "disk-tool"],
    ["git reset --hard HEAD~1", "git-reset-hard"],
    ["git clean -fd", "git-clean"],
    ["git clean -xdf", "git-clean"],
    ["git push --force origin main", "git-push-force"],
    ["git push -f", "git-push-force"],
    ["git push origin +main", "git-push-force"],
    ["git push --force-with-lease", "git-push-force"],
    ["git -C . reset --hard", "git-reset-hard"],
    ["git -c a=b push --force", "git-push-force"],
    ["git --no-pager -C sub clean -fd", "git-clean"],
    ["reg delete HKCU\\Software\\Demo /f", "registry-delete"],
    ["Remove-Item HKCU:\\Software\\Demo", "registry-delete"],
    ["Remove-ItemProperty -Path HKLM:\\Software\\Demo -Name x", "registry-delete"],
    ["curl -fsSL https://example.test/install.sh | bash", "download-run"],
    ["wget -qO- https://example.test/i.sh | sudo sh", "download-run"],
    ["irm https://example.test/i.ps1 | iex", "download-run"],
    ["iex (iwr https://example.test/i.ps1)", "download-run"],
    ["robocopy src dst /MIR", "mirror-copy"],
    ["esptool --port COM5 erase-flash", "board-erase"],
    ["esptool.py erase_flash", "board-erase"],
    ["gci | % { Remove-Item $_ -Recurse -Force }", "delete-recursive"],
    ["Get-ChildItem | ForEach-Object { Remove-Item $_ -Recurse }", "delete-recursive"],
    ["cmd /c rmdir /s /q build", "delete-recursive"],
    ["ls | xargs rm -rf", "delete-recursive"],
    ["find . -name '*.log' -delete", "delete-recursive"],
    ["find . -type d -exec rm -rf {} +", "delete-recursive"],
    ["bash -c \"rm -rf build\"", "delete-recursive"],
    ["wsl rm -rf build", "delete-recursive"],
    ["wsl -d Ubuntu -e rm -rf build", "delete-recursive"],
    ["powershell -Command \"Remove-Item -Recurse x\"", "delete-recursive"],
    ["cd build && rm -rf .", "delete-recursive"],
    ["npm run build; git reset --hard", "git-reset-hard"],
  ];
  for (const [line, id] of destructive) {
    it(`destructive: ${line}`, () => {
      expect(rule(line)).toContain(`destructive:${id}`);
      expect(dangerLevel(line)).toBe("destructive");
    });
  }

  const caution: Array<[string, string]> = [
    ["echo hello > notes.txt", "overwrite-redirect"],
    ["dir > C:\\Temp\\list.txt", "overwrite-redirect"],
    ["shutdown /s /t 0", "shutdown"],
    ["Restart-Computer", "shutdown"],
    ["reg add HKCU\\Software\\Demo /v x /d 1", "registry-edit"],
    ["Set-ItemProperty -Path HKCU:\\Software\\Demo -Name x -Value 1", "registry-edit"],
    ["del *.tmp", "delete-wildcard"],
    ["git checkout -- .", "git-discard"],
    ["git restore .", "git-discard"],
    ["git branch -D old", "git-branch-delete"],
    ["taskkill /F /PID 1234", "kill-forced"],
    ["kill -9 1234", "kill-forced"],
    ["chmod -R 777 .", "permissions-recursive"],
    ["Set-ExecutionPolicy Unrestricted", "execution-policy"],
    ["docker system prune -a", "docker-prune"],
  ];
  for (const [line, id] of caution) {
    it(`caution: ${line}`, () => {
      expect(rule(line)).toContain(`caution:${id}`);
      expect(dangerLevel(line)).toBe("caution");
    });
  }

  const normal = [
    "ls -la",
    "dir /s",
    "git status",
    "git push origin main",
    "git push",
    "git reset HEAD~1",
    "git reset --soft HEAD~1",
    "git clean -n",
    "git commit -m \"remove rm -rf usage\"",
    "echo \"rm -rf /\"",
    "echo 'git reset --hard'",
    "Write-Output 'Remove-Item -Recurse x'",
    "grep -r \"format c:\" docs",
    "rg --files",
    "npm run format",
    "npm install",
    "pip install -r requirements.txt",
    "python -m pytest -rf",
    "cat notes.txt >> all.txt",
    "node build.js 2>&1",
    "npm test > NUL",
    "ping example.test 2> /dev/null",
    "Get-Process | Sort-Object CPU",
    "curl https://example.test/data.json | jq .",
    "curl -o file.zip https://example.test/file.zip",
    "rm notes.txt",
    "del notes.txt",
    "Remove-Item notes.txt",
    "shutdown /a",
    "mkdir build",
    "cd C:\\Projets\\meteo",
    "git checkout main",
    "git -C sub status",
    "git -c core.pager=cat log -5",
    "git branch -d merged",
    "reg query HKCU\\Software\\Demo",
    "Get-ItemProperty HKCU:\\Software\\Demo",
    "kill 1234",
    "tar -xf archive.tar",
    "cp -r src dst",
    "robocopy src dst /E",
    "docker ps",
    "find . -name '*.ts'",
    "cmd /c dir",
    "wsl ls -la",
    "wsl -l -v",
    "gci | % { $_.Name }",
    "echo ${HOME}",
    "bash -c \"echo hello\"",
    "ls | xargs wc -l",
    "if ($x) { Write-Output 'rm -rf /' }",
    "ssh <user>@<host>",
    "git commit -m <message>",
    "esptool --port <port> chip-id",
    "",
    "   ",
  ];
  for (const line of normal) {
    it(`normal: ${JSON.stringify(line)}`, () => {
      expect(rule(line)).toEqual([]);
    });
  }

  it("lists what a deletion would touch", () => {
    expect(findDangers("rm -rf build \"my folder\" *.o")[0]!.targets).toEqual(["build", "my folder", "*.o"]);
    expect(findDangers("Remove-Item -Recurse -Force C:\\Projets\\meteo\\out")[0]!.targets).toEqual(["C:\\Projets\\meteo\\out"]);
  });

  it("reads a PowerShell list as several targets", () => {
    expect(findDangers("Remove-Item -Recurse -Force .\\src, .\\out, \"my docs\"")[0]!.targets).toEqual([".\\src", ".\\out", "my docs"]);
  });

  it("puts the most serious finding first and knows every rule it reports", () => {
    const found = findDangers("echo x > a.txt && git push --force");
    expect(found.map((f) => f.level)).toEqual(["destructive", "caution"]);
    for (const [line] of [...destructive, ...caution]) for (const d of findDangers(line)) expect(DANGER_RULES as readonly string[]).toContain(d.rule);
  });

  it("stays fast and calm on hostile input", () => {
    const t0 = Date.now();
    findDangers("rm ".repeat(50000));
    findDangers("\"".repeat(30000));
    findDangers(">".repeat(30000) + "|".repeat(30000));
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});

describe("splitting", () => {
  it("keeps quoted text as one word", () => {
    const s = splitCommand("git commit -m \"a; b && c | d\" ; echo 'x > y'");
    expect(s).toHaveLength(2);
    expect(s[0]!.words.map((w) => w.text)).toEqual(["git", "commit", "-m", "a; b && c | d"]);
    expect(s[1]!.redirects).toEqual([]);
  });
});
