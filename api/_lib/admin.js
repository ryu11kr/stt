import { createClient } from "@supabase/supabase-js";

let lastAdminClientError = null;

export function cleanEnv(value) {
  return String(value || "")
    .trim()
    .replace(/^["']|["']$/g, "");
}

export function resolveSupabaseProjectUrl(raw) {
  const cleaned = cleanEnv(raw).replace(/\s+/g, "");
  if (!cleaned) {
    return { url: null, error: "SUPABASE_URL 이 비어 있습니다." };
  }

  if (/^postgres(ql)?:\/\//i.test(cleaned)) {
    return {
      url: null,
      error:
        "SUPABASE_URL 에 DB 접속 문자열을 넣으셨습니다. Supabase → Settings → API 의 Project URL(https://xxxx.supabase.co) 만 넣으세요.",
    };
  }

  let candidate = cleaned;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^[a-z0-9-]+\.supabase\.co/i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else if (/^[a-z0-9-]+$/i.test(candidate)) {
      candidate = `https://${candidate}.supabase.co`;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { url: null, error: "SUPABASE_URL 은 https:// 로 시작해야 합니다." };
    }
    return { url: parsed.origin, error: null };
  } catch {
    return {
      url: null,
      error: "SUPABASE_URL 형식 오류. 예: https://xxxx.supabase.co",
    };
  }
}

export function getLastAdminClientError() {
  return lastAdminClientError;
}

export async function getAdminClient() {
  lastAdminClientError = null;
  const { url, error: urlError } = resolveSupabaseProjectUrl(process.env.SUPABASE_URL || "");
  const key = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (urlError) {
    lastAdminClientError = urlError;
    return null;
  }
  if (!url || !key) {
    if (!key) lastAdminClientError = "SUPABASE_SERVICE_ROLE_KEY 가 비어 있습니다.";
    return null;
  }

  try {
    return createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } catch (err) {
    lastAdminClientError = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    console.error("getAdminClient failed", err);
    return null;
  }
}
