import {
  getAdminClient,
  getLastAdminClientError,
  resolveSupabaseProjectUrl,
  cleanEnv,
} from "./_lib/admin.js";
import { getSttGoogleClientId } from "./_lib/stt-google-config.js";
import { getPublicOrigin } from "./_lib/request-origin.js";
import { probeSupabaseAuthApi } from "./_lib/auth.js";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  if (req.method !== "GET") {
    return res.status(405).json({ error: "GET only" });
  }

  const oauthOnly = String(req.query?.oauth || "").trim() === "1";
  if (oauthOnly) {
    const origin = getPublicOrigin(req);
    const redirectUri = `${origin}/api/google-auth-callback`;
    const clientId = getSttGoogleClientId();
    const hasSecret = Boolean(
      (process.env.GOOGLE_STT_CLIENT_SECRET || process.env.GOOGLE_TODO_CLIENT_SECRET || "").trim()
    );
    return res.status(200).json({
      clientId: clientId || null,
      redirectUri,
      origin,
      hasClientId: Boolean(clientId),
      hasClientSecret: hasSecret,
    });
  }

  const supabaseUrlRaw = (process.env.SUPABASE_URL || "").trim();
  const supabaseAnonKey = cleanEnv(process.env.SUPABASE_ANON_KEY);
  const urlResolved = resolveSupabaseProjectUrl(supabaseUrlRaw);
  const configured = Boolean(supabaseAnonKey && urlResolved.url);

  const hasServiceRole = Boolean((process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim());
  let sttDataTableReady = false;
  let adminClientReady = false;
  let supabaseProbeError = null;

  try {
    const admin = await getAdminClient();
    adminClientReady = Boolean(admin);
    if (!admin) {
      const initErr = getLastAdminClientError();
      if (initErr) supabaseProbeError = initErr;
    } else {
      const { error } = await admin.from("stt_user_data").select("user_id").limit(1);
      sttDataTableReady = !error;
      if (error) supabaseProbeError = error.message;
    }
  } catch (err) {
    supabaseProbeError = err instanceof Error ? err.message : String(err);
  }

  const authApiProbe = await probeSupabaseAuthApi();

  return res.status(200).json({
    configured,
    supabaseUrl: configured ? urlResolved.url : null,
    supabaseAnonKey: configured ? supabaseAnonKey : null,
    hasUrl: Boolean(supabaseUrlRaw),
    supabaseProjectUrlValid: Boolean(urlResolved.url),
    supabaseUrlError: urlResolved.error,
    hasAnonKey: Boolean(supabaseAnonKey),
    hasServiceRole,
    adminClientReady,
    sttDataTableReady,
    supabaseProbeError,
    supabaseAuthApiOk: Boolean(authApiProbe.ok),
  });
}
