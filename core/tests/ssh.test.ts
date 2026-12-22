import { describe, expect, it } from "vitest";
import { sshArgs, sshIntegrationCommand, validSshHost, validSshUser } from "../src/shell/ssh";

const target = { host: "raspberrypi.local", user: "pi", port: 22, keyFile: null };

describe("sshArgs", () => {
  it("builds an argument array", () => {
    expect(sshArgs(target)).toEqual(["-p", "22", "pi@raspberrypi.local"]);
    expect(sshArgs({ ...target, port: 2222, keyFile: "C:\\Cles\\id ed25519" })).toEqual(["-p", "2222", "-i", "C:\\Cles\\id ed25519", "pi@raspberrypi.local"]);
  });
  it("lets nothing become an option or a command", () => {
    for (const host of ["-oProxyCommand=calc", "a b", "a;b", "a@b", "$(x)", "", "a`b"]) expect(validSshHost(host)).toBe(false);
    for (const user of ["-l", "a b", "a@b", "", "a;b"]) expect(validSshUser(user)).toBe(false);
    for (const host of ["192.168.1.20", "fe80::1", "pi-4.lan", "nas_1"]) expect(validSshHost(host)).toBe(true);
    expect(sshArgs({ ...target, port: 0 })).toBeNull();
    expect(sshArgs({ ...target, keyFile: "-oProxyCommand=calc" })).toBeNull();
  });
});

describe("sshIntegrationCommand", () => {
  it("carries the script and the nonce, without comments", () => {
    const command = sshIntegrationCommand("# comment\r\n\r\necho 'é'\r\n", "0123456789abcdef");
    const encoded = /echo ([A-Za-z0-9+/=]+) \| base64 -d/.exec(command)![1]!;
    expect(Buffer.from(encoded, "base64").toString("utf8")).toBe("SZP_NONCE=0123456789abcdef\necho 'é'\n");
    expect(() => sshIntegrationCommand("", "a'b")).toThrow();
  });
});
