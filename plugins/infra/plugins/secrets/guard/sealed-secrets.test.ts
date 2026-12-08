import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { judgeCommand } from "./sealed-secrets";

function verdict(command: string, cwd = "/tmp") {
  return { kind: judgeCommand(command, cwd) === undefined ? "allow" : "deny" };
}

describe("sealed-secrets guard", () => {
  test("refuses an HTTP client naming a sealed namespace", () => {
    const v = verdict(
      `curl -X POST http://localhost:1/api/secrets/get -d '{"namespace":"deploy-ssh","key":"srv-1"}'`,
    );
    expect(v.kind).toBe("deny");
  });

  test("refuses a call to central's agent-run endpoint", () => {
    const v = verdict(
      `curl -X POST http://localhost:1/api/secrets/agent/open -d '{}'`,
    );
    expect(v.kind).toBe("deny");
  });

  test("refuses an interpreter fed a heredoc naming it", () => {
    const v = verdict(
      "bun - <<'EOF'\nawait getSecret({ namespace: 'deploy-ssh', key: 'x' })\nEOF",
    );
    expect(v.kind).toBe("deny");
  });

  test("refuses a script run whose source names it", () => {
    const dir = mkdtempSync(join(tmpdir(), "sealed-guard-"));
    writeFileSync(join(dir, "boxlog.ts"), `const ns = "deploy-ssh";\n`);
    const v = verdict("./equin run boxlog.ts", dir);
    expect(v.kind).toBe("deny");
  });

  test("refuses the link key, an agent socket and the client calls", () => {
    for (const cmd of [
      `curl -H 'x-equin-secrets-caller: main' -d '{"namespace":"deploy-link"}' http://localhost:1/api/secrets/get`,
      "SSH_AUTH_SOCK=$HOME/.equin/services/secret-agents/sar-1/a.sock ssh root@box",
      `bun -e "import { withSecretAgent } from 'x'"`,
      "bun - <<'EOF'\nprovide(centralSecretStoreFor('main'))\nEOF",
    ]) {
      expect({ cmd, kind: verdict(cmd).kind }).toEqual({ cmd, kind: "deny" });
    }
  });

  test("lets an unrelated script run", () => {
    const dir = mkdtempSync(join(tmpdir(), "sealed-guard-"));
    writeFileSync(join(dir, "ok.ts"), `console.log("hi");\n`);
    const v = verdict("./equin run ok.ts", dir);
    expect(v.kind).toBe("allow");
  });

  test("never refuses reading code about it", () => {
    for (const cmd of [
      "rg -n deploy-ssh plugins",
      "git log --grep deploy-ssh",
      "grep -rn '/api/secrets/agent/open' plugins | head",
      `./equin push -m "seal deploy-ssh"`,
    ]) {
      expect(verdict(cmd).kind).toBe("allow");
    }
  });
});
