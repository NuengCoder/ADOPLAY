/**
 * 识曲：把 16kHz / 16bit / 单声道 PCM 交给 Shazam 的识别接口。
 *
 * 这里使用 `shazam-api` 在本地生成音频指纹并请求 Shazam，
 * 不需要用户申请 API Key；接口属于非官方公开端点，若上游变更会返回友好错误。
 */
import { Shazam, s16LEToSamplesArray } from "shazam-api";
import type { RecognitionProvider, RecognitionResult } from "../shared/types";
import { writeLog } from "./log";

const shazam = new Shazam();

interface ShazamAction {
  name?: string;
  type?: string;
  uri?: string;
}

interface ShazamProvider {
  name?: string;
  actions?: ShazamAction[];
}

interface ShazamSection {
  type?: string;
  metadata?: { title?: string; text?: string }[];
}

interface ShazamTrack {
  title?: string;
  subtitle?: string;
  url?: string;
  images?: { coverarthq?: string; coverart?: string; background?: string };
  genres?: { primary?: string };
  sections?: ShazamSection[];
  hub?: { providers?: ShazamProvider[] };
}

/** 识别一段 PCM；失败时返回可直接展示的中文错误。 */
export async function recognizePcm(buffer: Buffer): Promise<RecognitionResult> {
  // 至少 3 秒，Shazam 需要足够的指纹。
  if (buffer.length < 16000 * 2 * 3) {
    return { ok: false, error: "录音太短，请至少录制 5 秒" };
  }

  try {
    const samples = s16LEToSamplesArray(buffer);
    const data = (await shazam.fullRecognizeSong(samples)) as unknown as {
      track?: ShazamTrack;
    } | null;

    const track = data?.track;
    if (!track?.title) {
      return { ok: false, error: "没有识别到，请靠近音源再试一次" };
    }

    const metadata = track.sections?.find((section) => section.type === "SONG")?.metadata ?? [];
    const album = metadata.find((item) => item.title === "Album")?.text ?? "";
    const year = metadata.find((item) => item.title === "Released")?.text ?? "";

    const providers: RecognitionProvider[] = [];
    for (const provider of track.hub?.providers ?? []) {
      const action =
        provider.actions?.find((item) => item.type === "uri" && item.uri) ??
        provider.actions?.find((item) => item.uri);
      if (provider.name && action?.uri) {
        providers.push({ name: provider.name, url: action.uri });
      }
    }

    await writeLog("INFO", "识曲成功", `${track.title} — ${track.subtitle ?? ""}`);

    return {
      ok: true,
      title: track.title,
      artist: track.subtitle ?? "",
      album,
      year,
      cover: track.images?.coverarthq ?? track.images?.coverart ?? "",
      genre: track.genres?.primary ?? "",
      shazamUrl: track.url ?? "",
      providers,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await writeLog("ERROR", "识曲失败", message);
    return { ok: false, error: "识曲服务暂时不可用，请检查网络后重试" };
  }
}
