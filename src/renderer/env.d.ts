import type { AdoplayApi } from "../shared/types";

declare global {
  interface Window {
    adoplay: AdoplayApi;
  }
}

export {};
