import { randomBytes } from "node:crypto";
import { getSttGoogleClientId } from "./_lib/stt-google-config.js";
import { getPublicOrigin } from "./_lib/request-origin.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "GET only" });
  }

  const clientId = getSttGoogleClientId();
  if (!clientId) {
    return res
      .status(503)
      .send("GOOGLE_STT_CLIENT_ID 또는 cloud-sync.config.json googleWebClientId 가 필요합니다.");
  }

  const origin = getPublicOrigin(req);
  const redirectUri = `${origin}/api/google-auth-callback`;
  const state = randomBytes(24).toString("hex");

  function safeReturnPath(raw) {
    const s = String(raw || "").trim();
    if (!s.startsWith("/") || s.startsWith("//")) return "/";
    if (s.includes("..")) return "/";
    return s.slice(0, 512);
  }

  const returnPath = safeReturnPath(req.query?.return);
  const secureCookie = origin.startsWith("https") ? "; Secure" : "";

  res.setHeader("Set-Cookie", [
    `stt_google_oauth_state=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secureCookie}`,
    `stt_google_oauth_return=${returnPath.replace(/;/g, "")}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secureCookie}`,
  ]);
  res.setHeader("Cache-Control", "no-store");

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "online",
    prompt: "select_account",
  });

  res.writeHead(302, { Location: `https://accounts.google.com/o/oauth2/v2/auth?${params}` });
  res.end();
}
