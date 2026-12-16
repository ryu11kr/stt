import { cleanEnv, resolveSupabaseProjectUrl } from "./admin.js";

function readBearerToken(req) {
  const header = String(req.headers.authorization || req.headers.Authorization || "").trim();
  const fromHeader = header.replace(/^Bearer\s+/i, "").trim();
  if (fromHeader) return fromHeader;
  const alt = String(req.headers["x-stt-access-token"] || "").trim();
  return alt || null;
}

export async function verifyAuthUser(req) {
  const { url, error: urlError } = resolveSupabaseProjectUrl(process.env.SUPABASE_URL || "");
  const anon = cleanEnv(process.env.SUPABASE_ANON_KEY);
  const token = readBearerToken(req);

  if (urlError) return { user: null, reason: "supabase_url", detail: urlError };
  if (!url || !anon) return { user: null, reason: "supabase_env" };
  if (!token) return { user: null, reason: "missing_token" };

  try {
    const res = await fetch(`${url}/auth/v1/user`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: anon,
      },
    });
    if (!res.ok) {
      return { user: null, reason: "invalid_token", detail: `http_${res.status}` };
    }
    const user = await res.json();
    if (!user?.id) {
      return { user: null, reason: "invalid_token", detail: "no_user_id" };
    }
    return { user };
  } catch (err) {
    return {
      user: null,
      reason: "auth_fetch_failed",
      detail: err instanceof Error ? err.message.slice(0, 120) : String(err),
    };
  }
}

export async function getAuthUser(req) {
  const { user } = await verifyAuthUser(req);
  return user;
}

export async function probeSupabaseAuthApi() {
  const { url, error: urlError } = resolveSupabaseProjectUrl(process.env.SUPABASE_URL || "");
  const anon = cleanEnv(process.env.SUPABASE_ANON_KEY);
  if (urlError || !url || !anon) {
    return { ok: false, error: urlError || "env_missing" };
  }
  try {
    const res = await fetch(`${url}/auth/v1/user`, {
      method: "GET",
      headers: { apikey: anon, Authorization: "Bearer invalid.probe" },
    });
    const ok = res.status === 401 || res.status === 403;
    return { ok, status: res.status };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
