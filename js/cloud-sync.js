(function () {
  "use strict";

  const AUTH_MIRROR_PREFIX = "stt-auth-mirror:";
  const AUTH_SESSION_KEY = "stt-auth-session-v1";

  const cloudState = {
    initialized: false,
    config: {
      enabled: true,
      showGoogleLogin: true,
      loginMessage:
        "구글 로그인을 하면 메모·카테고리를 클라우드에 백업합니다. 로그인하지 않으면 이 기기에만 저장됩니다.",
    },
    configured: false,
    supabaseUrl: null,
    supabaseAnonKey: null,
    session: null,
    user: null,
    syncStatus: "",
    syncError: "",
  };

  function getStorageKey(url) {
    try {
      return `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
    } catch (_) {
      return null;
    }
  }

  function readStoredSession(url) {
    const key = getStorageKey(url);
    if (!key) return null;
    try {
      const raw =
        localStorage.getItem(key) || sessionStorage.getItem(`${AUTH_MIRROR_PREFIX}${key}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.access_token && parsed.user) {
        return parsed;
      }
    } catch (_) {}
    return null;
  }

  function saveStoredSession(url, session) {
    const key = getStorageKey(url);
    if (!key) return;
    const serialized = JSON.stringify(session);
    try {
      localStorage.setItem(key, serialized);
      sessionStorage.setItem(`${AUTH_MIRROR_PREFIX}${key}`, serialized);
    } catch (_) {}
  }

  function clearStoredSession(url) {
    const key = getStorageKey(url);
    if (key) {
      try {
        localStorage.removeItem(key);
        sessionStorage.removeItem(`${AUTH_MIRROR_PREFIX}${key}`);
      } catch (_) {}
    }
    try {
      localStorage.removeItem(AUTH_SESSION_KEY);
    } catch (_) {}
  }

  const SESSION_EXPIRED_MSG = "로그인 세션이 만료되었습니다. 다시 Google 로그인을 해주세요.";

  async function ensureFreshSession(forceRefresh = false) {
    if (!cloudState.configured || !cloudState.supabaseUrl || !cloudState.supabaseAnonKey) {
      return null;
    }
    let session = cloudState.session || readStoredSession(cloudState.supabaseUrl);
    if (!session) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    const shouldRefresh =
      Boolean(forceRefresh) ||
      !session.expires_at ||
      session.expires_at - nowSec < 60;

    if (shouldRefresh && session.refresh_token) {
      try {
        const res = await fetch(
          `${cloudState.supabaseUrl}/auth/v1/token?grant_type=refresh_token`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              apikey: cloudState.supabaseAnonKey,
              Authorization: `Bearer ${cloudState.supabaseAnonKey}`,
            },
            body: JSON.stringify({ refresh_token: session.refresh_token }),
          }
        );
        if (res.ok) {
          const refreshed = await res.json();
          if (refreshed && refreshed.access_token) {
            if (!refreshed.expires_at && typeof refreshed.expires_in === "number") {
              refreshed.expires_at = Math.round(Date.now() / 1000) + refreshed.expires_in;
            }
            session = refreshed;
            saveStoredSession(cloudState.supabaseUrl, session);
            cloudState.syncError = "";
          }
        } else if (res.status === 400 || res.status === 401) {
          clearStoredSession(cloudState.supabaseUrl);
          cloudState.session = null;
          cloudState.user = null;
          cloudState.syncStatus = "";
          cloudState.syncError = SESSION_EXPIRED_MSG;
          return null;
        }
      } catch (_) {}
    }

    cloudState.session = session;
    cloudState.user = session.user || null;
    return session;
  }

  async function init() {
    try {
      const cfgRes = await fetch("./cloud-sync.config.json", { cache: "no-store" });
      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        cloudState.config = Object.assign({}, cloudState.config, cfg);
      }
    } catch (_) {}

    try {
      const statusRes = await fetch("/api/sync-status", { cache: "no-store" });
      if (statusRes.ok) {
        const st = await statusRes.json();
        cloudState.configured = Boolean(st.configured && st.supabaseUrl && st.supabaseAnonKey);
        cloudState.supabaseUrl = st.supabaseUrl || null;
        cloudState.supabaseAnonKey = st.supabaseAnonKey || null;
      }
    } catch (_) {
      cloudState.configured = false;
    }

    if (cloudState.configured) {
      await ensureFreshSession();
    }
    cloudState.initialized = true;
    return getSnapshot();
  }

  function getSnapshot() {
    return {
      initialized: cloudState.initialized,
      enabled: Boolean(cloudState.config.enabled),
      showGoogleLogin: Boolean(cloudState.config.showGoogleLogin),
      loginMessage: cloudState.config.loginMessage,
      configured: cloudState.configured,
      signedIn: Boolean(cloudState.user && cloudState.session),
      user: cloudState.user,
      syncStatus: cloudState.syncStatus,
      syncError: cloudState.syncError,
    };
  }

  function startGoogleLogin() {
    window.location.href = "/api/google-auth?return=/";
  }

  async function logout() {
    const session = await ensureFreshSession();
    if (session && cloudState.supabaseUrl && cloudState.supabaseAnonKey) {
      try {
        await fetch(`${cloudState.supabaseUrl}/auth/v1/logout`, {
          method: "POST",
          headers: {
            apikey: cloudState.supabaseAnonKey,
            Authorization: `Bearer ${session.access_token}`,
          },
        });
      } catch (_) {}
    }
    if (cloudState.supabaseUrl) clearStoredSession(cloudState.supabaseUrl);
    cloudState.session = null;
    cloudState.user = null;
    cloudState.syncStatus = "";
    cloudState.syncError = "";
    return getSnapshot();
  }

  async function uploadPayload(payloadObj) {
    let session = await ensureFreshSession(false);
    if (!session || !session.user?.id) {
      throw new Error(cloudState.syncError || "Google 로그인이 필요합니다.");
    }
    const doRequest = (activeSession) =>
      fetch(`${cloudState.supabaseUrl}/rest/v1/stt_user_data`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: cloudState.supabaseAnonKey,
          Authorization: `Bearer ${activeSession.access_token}`,
          Prefer: "resolution=merge-duplicates,return=representation",
        },
        body: JSON.stringify({
          user_id: activeSession.user.id,
          payload: payloadObj,
          updated_at: new Date().toISOString(),
        }),
      });

    let res = await doRequest(session);
    if (res.status === 401) {
      session = await ensureFreshSession(true);
      if (!session || !session.user?.id) {
        throw new Error(cloudState.syncError || SESSION_EXPIRED_MSG);
      }
      res = await doRequest(session);
      if (res.status === 401) {
        clearStoredSession(cloudState.supabaseUrl);
        cloudState.session = null;
        cloudState.user = null;
        cloudState.syncError = SESSION_EXPIRED_MSG;
        throw new Error(SESSION_EXPIRED_MSG);
      }
    }
    if (!res.ok) {
      throw new Error(`클라우드 저장 실패 (HTTP ${res.status})`);
    }
    cloudState.syncError = "";
    cloudState.syncStatus = "방금 클라우드에 백업했습니다.";
    return getSnapshot();
  }

  async function downloadPayload() {
    let session = await ensureFreshSession(false);
    if (!session || !session.user?.id) {
      throw new Error(cloudState.syncError || "Google 로그인이 필요합니다.");
    }
    const doRequest = (activeSession) =>
      fetch(
        `${cloudState.supabaseUrl}/rest/v1/stt_user_data?user_id=eq.${encodeURIComponent(
          activeSession.user.id
        )}&select=payload,updated_at&limit=1`,
        {
          method: "GET",
          headers: {
            apikey: cloudState.supabaseAnonKey,
            Authorization: `Bearer ${activeSession.access_token}`,
          },
        }
      );

    let res = await doRequest(session);
    if (res.status === 401) {
      session = await ensureFreshSession(true);
      if (!session || !session.user?.id) {
        throw new Error(cloudState.syncError || SESSION_EXPIRED_MSG);
      }
      res = await doRequest(session);
      if (res.status === 401) {
        clearStoredSession(cloudState.supabaseUrl);
        cloudState.session = null;
        cloudState.user = null;
        cloudState.syncError = SESSION_EXPIRED_MSG;
        throw new Error(SESSION_EXPIRED_MSG);
      }
    }
    if (!res.ok) {
      throw new Error(`클라우드 불러오기 실패 (HTTP ${res.status})`);
    }
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0 || !rows[0]?.payload) {
      cloudState.syncStatus = "클라우드에 저장된 백업이 아직 없습니다.";
      return null;
    }
    cloudState.syncError = "";
    cloudState.syncStatus = "클라우드에서 데이터를 불러왔습니다.";
    return rows[0].payload;
  }

  async function withdrawAccount() {
    const session = await ensureFreshSession();
    if (!session) throw new Error("Google 로그인이 필요합니다.");
    const res = await fetch("/api/account-withdraw", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
    });
    if (!res.ok) {
      throw new Error(`탈퇴 처리 실패 (HTTP ${res.status})`);
    }
    if (cloudState.supabaseUrl) clearStoredSession(cloudState.supabaseUrl);
    cloudState.session = null;
    cloudState.user = null;
    cloudState.syncStatus = "";
    cloudState.syncError = "";
    return getSnapshot();
  }

  window.BadacheopCloudSync = {
    init,
    getSnapshot,
    startGoogleLogin,
    logout,
    uploadPayload,
    downloadPayload,
    withdrawAccount,
  };
})();
