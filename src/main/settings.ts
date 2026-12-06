/**
 * 应用设置：语言、默认在线来源与 OAuth 凭据。
 *
 * 保存在 `%APPDATA%/ADOPLAY/settings.json`。首次运行时，如果安装程序写入了
 * `HKCU\Software\ADOPLAY\Language`，会用它作为默认语言，实现「安装时选语言，应用跟着变」。
 */
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { AppLanguage, AppSettings, OnlineProvider } from "../shared/types";
import { writeJsonAtomic } from "./files";

const LANGUAGES: AppLanguage[] = ["zh", "en", "lo", "vi", "th"];
const PROVIDERS: OnlineProvider[] = ["youtube", "bilibili", "soundcloud"];

const DEFAULTS: AppSettings = {
  language: "zh",
  defaultProvider: "youtube",
  googleClientId: "",
  googleClientSecret: "",
  githubClientId: "",
};

let settingsFile = "";
let cached: AppSettings | null = null;

export function initSettings(userData: string): void {
  settingsFile = path.join(userData, "settings.json");
  cached = null;
}

export function settingsPath(): string {
  return settingsFile;
}

/** 读取安装程序写入的 `install-language.txt`，例如 chinesesimplified / english / lao。 */
function readInstallerLanguage(): AppLanguage | "" {
  try {
    const file = path.join(path.dirname(settingsFile), "install-language.txt");
    const value = readFileSync(file, "utf8").trim().toLowerCase();
    if (value.includes("thai")) return "th";
    if (value.includes("vietnam")) return "vi";
    if (value.includes("lao")) return "lo";
    if (value.includes("english")) return "en";
    if (value.includes("chinese")) return "zh";
  } catch {
    // 未安装或安装程序没有写入。
  }
  return "";
}

function sanitize(raw: Partial<AppSettings>, seed: AppLanguage | ""): AppSettings {
  const language = LANGUAGES.includes(raw.language as AppLanguage)
    ? (raw.language as AppLanguage)
    : seed || DEFAULTS.language;

  const defaultProvider = PROVIDERS.includes(raw.defaultProvider as OnlineProvider)
    ? (raw.defaultProvider as OnlineProvider)
    : DEFAULTS.defaultProvider;

  return {
    language,
    defaultProvider,
    googleClientId: typeof raw.googleClientId === "string" ? raw.googleClientId.trim() : "",
    googleClientSecret:
      typeof raw.googleClientSecret === "string" ? raw.googleClientSecret.trim() : "",
    githubClientId: typeof raw.githubClientId === "string" ? raw.githubClientId.trim() : "",
  };
}

export async function loadSettings(): Promise<AppSettings> {
  if (cached) return cached;

  let raw: Partial<AppSettings> = {};
  try {
    raw = JSON.parse(await readFile(settingsFile, "utf8")) as Partial<AppSettings>;
  } catch {
    // 首次运行或文件损坏。
  }

  cached = sanitize(raw, readInstallerLanguage());
  return cached;
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await loadSettings();
  const next = sanitize({ ...current, ...patch }, "");
  cached = next;
  await writeJsonAtomic(settingsFile, next);
  return next;
}
