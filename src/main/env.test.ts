import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadOAuthEnv } from "./env";

const touched: string[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const key of touched.splice(0)) delete process.env[key];
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function envFile(contents: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "adoplay-env-"));
  dirs.push(dir);
  const file = path.join(dir, ".env");
  await writeFile(file, contents, "utf8");
  return file;
}

describe("loadOAuthEnv", () => {
  test("加载 ADOPLAY_ 前缀的变量并去掉引号", async () => {
    const file = await envFile(
      [
        "# comment",
        "ADOPLAY_GOOGLE_CLIENT_ID=client-id",
        'ADOPLAY_GOOGLE_CLIENT_SECRET="secret"',
        "IGNORED_KEY=ignored",
      ].join("\n"),
    );

    touched.push("ADOPLAY_GOOGLE_CLIENT_ID", "ADOPLAY_GOOGLE_CLIENT_SECRET", "IGNORED_KEY");
    delete process.env.ADOPLAY_GOOGLE_CLIENT_ID;
    delete process.env.ADOPLAY_GOOGLE_CLIENT_SECRET;
    delete process.env.IGNORED_KEY;

    expect(loadOAuthEnv([file])).toBe(file);
    expect(process.env.ADOPLAY_GOOGLE_CLIENT_ID ?? "").toBe("client-id");
    expect(process.env.ADOPLAY_GOOGLE_CLIENT_SECRET ?? "").toBe("secret");
    expect(process.env.IGNORED_KEY).toBeUndefined();
  });

  test("真实环境变量优先，不被 .env 覆盖", async () => {
    const file = await envFile("ADOPLAY_GITHUB_CLIENT_ID=from-file\n");
    touched.push("ADOPLAY_GITHUB_CLIENT_ID");
    process.env.ADOPLAY_GITHUB_CLIENT_ID = "from-env";

    loadOAuthEnv([file]);
    expect(process.env.ADOPLAY_GITHUB_CLIENT_ID).toBe("from-env");
  });
});
