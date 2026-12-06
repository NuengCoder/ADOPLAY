/**
 * 从 `.env` 读取 OAuth 配置。
 *
 * 开发时读取项目根目录的 `.env`；打包时 `scripts/build.ts` 会把它复制到
 * `dist/.env`，随 asar 一起发布，因此终端用户不需要输入 Client ID / Secret。
 * 真实环境变量优先级最高，不会被 `.env` 覆盖。
 */
import { readFileSync } from "node:fs";

/** 依次尝试候选文件，返回实际加载的文件路径；没有加载到任何变量时返回空串。 */
export function loadOAuthEnv(files: string[]): string {
  const seen = new Set<string>();

  for (const file of files) {
    if (!file || seen.has(file)) continue;
    seen.add(file);

    try {
      const text = readFileSync(file, "utf8");
      let loaded = 0;

      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;

        const separator = trimmed.indexOf("=");
        if (separator <= 0) continue;

        const key = trimmed.slice(0, separator).trim();
        if (!key.startsWith("ADOPLAY_")) continue;

        let value = trimmed.slice(separator + 1).trim();
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1);
        }

        if (!process.env[key]) {
          process.env[key] = value;
          loaded += 1;
        }
      }

      if (loaded > 0) return file;
    } catch {
      // 文件不存在或不可读，继续尝试下一个。
    }
  }

  return "";
}
