export function resolveSupabaseProjectUrl(raw) {
  const cleaned = String(raw || "").trim().replace(/^["']|["']$/g, "").replace(/\s+/g, "");
  if (!cleaned) {
    return { url: null, error: "SUPABASE_URL 이 비어 있습니다." };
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
    return { url: null, error: "SUPABASE_URL 형식이 올바르지 않습니다." };
  }
}
