import { resolveSupabaseProjectUrl } from "./supabase-url.js";

const AUTH_MIRROR_PREFIX = "stt-auth-mirror:";
const AUTH_SESSION_KEY = "stt-auth-session-v1";

export async function finishSttGoogleOAuth(opts) {
  const { url, error: urlError } = resolveSupabaseProjectUrl(opts.supabaseUrl || "");
  const anonKey = String(opts.supabaseAnonKey || "").trim();
  const idToken = String(opts.idToken || "").trim();
  if (!url || !anonKey) {
    throw new Error(urlError || "Supabase URL·키가 올바르지 않습니다.");
  }
  if (!idToken) throw new Error("Google ID 토큰이 없습니다.");

  const storageKey = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
  const body = {
    provider: "google",
    id_token: idToken,
  };
  const googleAccessToken = String(opts.googleAccessToken || "").trim();
  if (googleAccessToken) body.access_token = googleAccessToken;

  const res = await fetch(`${url}/auth/v1/token?grant_type=id_token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
    },
    body: JSON.stringify(body),
  });

  const raw = await res.json();
  if (!res.ok) {
    const msg =
      raw.msg || raw.error_description || raw.error || `Supabase 로그인 실패 (HTTP ${res.status})`;
    throw new Error(`${msg}. Supabase Google Provider Client IDs 설정을 확인해 주세요.`);
  }

  const session = { ...raw };
  if (!session.expires_at && typeof session.expires_in === "number") {
    session.expires_at = Math.round(Date.now() / 1000) + session.expires_in;
  }

  const serialized = JSON.stringify(session);
  try {
    localStorage.setItem(storageKey, serialized);
  } catch {
    throw new Error("브라우저 저장소에 로그인 정보를 저장하지 못했습니다.");
  }
  try {
    sessionStorage.setItem(`${AUTH_MIRROR_PREFIX}${storageKey}`, serialized);
  } catch (_) {}

  const user = raw.user;
  if (user && typeof user === "object") {
    try {
      localStorage.setItem(
        AUTH_SESSION_KEY,
        JSON.stringify({
          loggedIn: true,
          provider: "google",
          email: user.email ? String(user.email) : null,
        })
      );
    } catch (_) {}
  }
}
