import {
  getSttGoogleClientId,
  getSttGoogleClientSecret,
  getSupabasePublicEnv,
} from "./_lib/stt-google-config.js";
import { getPublicOrigin, parseCookies } from "./_lib/request-origin.js";
import { resolveSupabaseProjectUrl } from "./_lib/admin.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "GET only" });
  }

  res.setHeader("Cache-Control", "no-store");

  const err = typeof req.query?.error === "string" ? req.query.error : "";
  if (err) {
    return res
      .status(400)
      .send(`Google 로그인이 취소되었거나 실패했습니다. (${err}) <a href="/">돌아가기</a>`);
  }

  const code = typeof req.query?.code === "string" ? req.query.code : "";
  const state = typeof req.query?.state === "string" ? req.query.state : "";
  const cookies = parseCookies(req);
  const expectedState = cookies.stt_google_oauth_state || "";

  const originForCookie = getPublicOrigin(req);
  const secureClear = originForCookie.startsWith("https") ? "; Secure" : "";
  const returnRaw = String(cookies.stt_google_oauth_return || "").trim();
  let returnPath = "/";
  if (returnRaw.startsWith("/") && !returnRaw.startsWith("//") && !returnRaw.includes("..")) {
    returnPath = returnRaw.slice(0, 512);
  }

  res.setHeader("Set-Cookie", [
    `stt_google_oauth_state=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureClear}`,
    `stt_google_oauth_return=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureClear}`,
  ]);

  if (!code || !state || !expectedState || state !== expectedState) {
    return res.status(400).send('로그인 상태가 올바르지 않습니다. <a href="/">다시 시도</a>');
  }

  const clientId = getSttGoogleClientId();
  const clientSecret = getSttGoogleClientSecret();
  const { url: supabaseUrlRaw, anonKey: supabaseAnonKey } = getSupabasePublicEnv();
  const { url: supabaseUrl, error: supabaseUrlError } = resolveSupabaseProjectUrl(supabaseUrlRaw);

  if (!clientId || !clientSecret) {
    return res
      .status(503)
      .send("서버에 GOOGLE_STT_CLIENT_SECRET 이 없습니다. Vercel 환경 변수를 확인해 주세요.");
  }
  if (!supabaseUrl || !supabaseAnonKey) {
    return res
      .status(503)
      .send(
        supabaseUrlError ||
          "SUPABASE_URL / SUPABASE_ANON_KEY 가 설정되지 않았습니다. Project URL(https://…supabase.co)인지 확인해 주세요."
      );
  }

  const origin = getPublicOrigin(req);
  const redirectUri = `${origin}/api/google-auth-callback`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  const tokenJson = await tokenRes.json();
  const idToken = tokenJson?.id_token;
  const googleAccessToken =
    typeof tokenJson?.access_token === "string" ? tokenJson.access_token : "";
  if (!idToken) {
    console.error("google token exchange failed", tokenJson);
    return res
      .status(502)
      .send("Google 토큰 교환에 실패했습니다. Redirect URI가 GCP에 등록됐는지 확인해 주세요.");
  }

  const safeIdToken = JSON.stringify(idToken);
  const safeGoogleAccess = JSON.stringify(googleAccessToken);
  const safeUrl = JSON.stringify(supabaseUrl);
  const safeAnon = JSON.stringify(supabaseAnonKey);

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(`<!DOCTYPE html>
<html lang="ko">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>받아첩 로그인</title>
  </head>
  <body style="background:#FAF9F3;color:#1B1C19;font-family:'Noto Sans KR',system-ui,sans-serif;">
    <p id="status" style="text-align:center;margin-top:3rem;">로그인을 마치는 중입니다…</p>
    <script type="module">
      function showFail(msg) {
        document.body.innerHTML =
          '<p style="padding:1.5rem;line-height:1.6;max-width:28rem;margin:2rem auto;">' +
          msg +
          '</p><p style="text-align:center"><a href="/" style="color:#005D24;font-weight:600;">받아첩으로 돌아가기</a></p>';
      }
      const failTimer = setTimeout(() => {
        showFail("로그인 처리가 지연되고 있습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.");
      }, 28000);
      try {
        const { finishSttGoogleOAuth } = await import("/js/stt-google-oauth-finish.js");
        await finishSttGoogleOAuth({
          supabaseUrl: ${safeUrl},
          supabaseAnonKey: ${safeAnon},
          idToken: ${safeIdToken},
          googleAccessToken: ${safeGoogleAccess},
        });
        clearTimeout(failTimer);
        location.replace(${JSON.stringify(returnPath)});
      } catch (err) {
        clearTimeout(failTimer);
        const msg = err && err.message ? err.message : String(err);
        showFail("로그인 실패: " + msg);
      }
    </script>
  </body>
</html>`);
}
