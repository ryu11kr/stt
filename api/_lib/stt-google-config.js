import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

function loadCloudSyncConfig() {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(process.cwd(), "cloud-sync.config.json"),
    join(here, "../../cloud-sync.config.json"),
    join(here, "../cloud-sync.config.json"),
    join(here, "cloud-sync.config.json"),
  ];
  for (const path of candidates) {
    try {
      const raw = readFileSync(path, "utf8");
      return JSON.parse(raw);
    } catch {
      /* try next */
    }
  }
  return {};
}

export function getSttGoogleClientId() {
  const fromEnv = (
    process.env.GOOGLE_STT_CLIENT_ID ||
    process.env.GOOGLE_TODO_CLIENT_ID ||
    ""
  ).trim();
  if (fromEnv) return fromEnv;
  const cfg = loadCloudSyncConfig();
  return typeof cfg.googleWebClientId === "string" ? cfg.googleWebClientId.trim() : "";
}

export function getSttGoogleClientSecret() {
  return (
    process.env.GOOGLE_STT_CLIENT_SECRET ||
    process.env.GOOGLE_TODO_CLIENT_SECRET ||
    ""
  ).trim();
}

export function getSupabasePublicEnv() {
  return {
    url: (process.env.SUPABASE_URL || "").trim(),
    anonKey: (process.env.SUPABASE_ANON_KEY || "").trim(),
  };
}
