(function () {
  "use strict";

  const UPDATE_PENDING_KEY = "badacheop_update_complete_pending";
  const UPDATE_TARGET_BUILD_KEY = "badacheop_update_target_build";
  const LAST_UPDATE_CHECK_KEY = "badacheop_last_update_check_at";
  const LAST_KNOWN_BUILD_KEY = "badacheop_last_known_build";
  const PROD_CHECK_COOLDOWN_MS = 24 * 60 * 60 * 1000;
  const LOCAL_POLL_INTERVAL_MS = 3000;

  const isLocalDev =
    location.hostname === "127.0.0.1" || location.hostname === "localhost";

  function readLastCheckAt() {
    try {
      const num = Number(localStorage.getItem(LAST_UPDATE_CHECK_KEY));
      return Number.isFinite(num) && num > 0 ? num : 0;
    } catch (_) {
      return 0;
    }
  }

  function writeLastCheckAt(ts = Date.now()) {
    try {
      localStorage.setItem(LAST_UPDATE_CHECK_KEY, String(ts));
    } catch (_) {}
  }

  function shouldRunAutoCheck() {
    if (isLocalDev) return true;
    return Date.now() - readLastCheckAt() >= PROD_CHECK_COOLDOWN_MS;
  }

  function readLastKnownBuild() {
    try {
      const parsed = parseBuildNumber(localStorage.getItem(LAST_KNOWN_BUILD_KEY));
      return parsed !== null ? String(parsed) : null;
    } catch (_) {
      return null;
    }
  }

  function writeLastKnownBuild(buildStr) {
    const parsed = parseBuildNumber(buildStr);
    if (parsed === null) return;
    try {
      localStorage.setItem(LAST_KNOWN_BUILD_KEY, String(parsed));
    } catch (_) {}
  }

  function parseBuildNumber(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
  }

  async function fetchBuildVersion() {
    try {
      const res = await fetch(`./version.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return null;
      const data = await res.json();
      const parsed = data ? parseBuildNumber(data.build) : null;
      if (parsed !== null) return String(parsed);
    } catch (_) {}
    return null;
  }

  function getBuildFromScriptUrl(scriptUrl) {
    try {
      return new URL(scriptUrl).searchParams.get("build");
    } catch (_) {
      return null;
    }
  }

  function setModalScrollLock(isOpen) {
    if (document.documentElement) {
      document.documentElement.classList.toggle("modal-open", Boolean(isOpen));
    }
  }

  function initUpdater() {
    const banner = document.getElementById("pwa-update-banner");
    const reloadBtn = document.getElementById("pwa-update-reload-btn");
    const dismissBtn = document.getElementById("pwa-update-dismiss-btn");
    const completeModal = document.getElementById("update-complete-modal");
    const completeVersion = document.getElementById("update-complete-version");
    const completeOkBtn = document.getElementById("update-complete-ok-btn");
    const checkBtn = document.getElementById("app-update-check-btn");
    const checkBtnLabel = document.getElementById("app-update-check-label");
    const checkStatus = document.getElementById("app-update-check-status");

    function closeCompleteModal() {
      if (completeModal) completeModal.hidden = true;
      setModalScrollLock(false);
    }

    function openCompleteModal(buildText) {
      if (!completeModal) return;
      if (completeVersion) {
        completeVersion.textContent = buildText ? `빌드 ${buildText}` : "";
      }
      completeModal.hidden = false;
      setModalScrollLock(true);
    }

    if (completeOkBtn && completeModal) {
      completeOkBtn.addEventListener("click", closeCompleteModal);
      completeModal.addEventListener("click", (e) => {
        if (e.target === completeModal) closeCompleteModal();
      });
    }

    let swReg = null;
    let waitingWorker = null;
    let loadedBuild = null;
    let latestKnownBuild = null;
    let dismissedBuild = null;
    let bannerShown = false;
    let refreshing = false;
    let userRequestedReload = false;
    let manualCheckInFlight = false;

    function getKnownBuildText() {
      if (loadedBuild) return loadedBuild;
      if ("serviceWorker" in navigator) {
        const ctrl = navigator.serviceWorker.controller;
        if (ctrl) {
          const ctrlBuild = parseBuildNumber(getBuildFromScriptUrl(ctrl.scriptURL));
          if (ctrlBuild !== null) return String(ctrlBuild);
        }
      }
      return readLastKnownBuild();
    }

    function updateCheckButtonLabel() {
      const buildText = getKnownBuildText();
      const labelText = buildText ? `현재 빌드 ${buildText} · 최신 버전 확인` : "최신 버전 확인";
      if (checkBtnLabel) {
        checkBtnLabel.textContent = labelText;
      } else if (checkBtn) {
        checkBtn.textContent = labelText;
      }
    }

    function setCheckStatus(message) {
      if (!checkStatus) return;
      if (!message) {
        checkStatus.textContent = "";
        checkStatus.hidden = true;
        return;
      }
      checkStatus.textContent = message;
      checkStatus.hidden = false;
    }

    function triggerReload() {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    }

    function showBanner(worker, build, force = false) {
      if (worker) waitingWorker = worker;
      const targetBuild = build || latestKnownBuild;
      if (!force && targetBuild && dismissedBuild && Number(targetBuild) <= Number(dismissedBuild)) {
        return;
      }
      if (bannerShown || !banner) return;
      bannerShown = true;
      banner.hidden = false;
    }

    function showBannerIfNewerWorker(worker) {
      if (!worker || !("serviceWorker" in navigator)) return;
      const ctrl = navigator.serviceWorker.controller;
      if (!ctrl) return;
      const ctrlBuild = getBuildFromScriptUrl(ctrl.scriptURL);
      const waitBuild = getBuildFromScriptUrl(worker.scriptURL);
      if (ctrlBuild && waitBuild && ctrlBuild === waitBuild) return;
      showBanner(worker, waitBuild || latestKnownBuild);
    }

    if (reloadBtn) {
      reloadBtn.addEventListener("click", () => {
        userRequestedReload = true;
        try {
          sessionStorage.setItem(UPDATE_PENDING_KEY, "1");
          const target = latestKnownBuild || loadedBuild;
          if (target) {
            sessionStorage.setItem(UPDATE_TARGET_BUILD_KEY, String(target));
          }
        } catch (_) {}
        if (banner) banner.hidden = true;
        bannerShown = false;
        const worker = waitingWorker || (swReg && swReg.waiting) || null;
        if (worker) {
          worker.postMessage({ type: "SKIP_WAITING" });
          setTimeout(triggerReload, 1500);
        } else {
          triggerReload();
        }
      });
    }

    if (dismissBtn && banner) {
      dismissBtn.addEventListener("click", () => {
        banner.hidden = true;
        bannerShown = false;
        dismissedBuild = latestKnownBuild || loadedBuild;
      });
    }

    (async () => {
      updateCheckButtonLabel();

      let initialBuild = null;
      if (shouldRunAutoCheck()) {
        if (!isLocalDev) writeLastCheckAt();
        initialBuild = await fetchBuildVersion();
        if (initialBuild) writeLastKnownBuild(initialBuild);
      } else {
        initialBuild = getKnownBuildText();
      }

      loadedBuild = initialBuild;
      latestKnownBuild = initialBuild;
      updateCheckButtonLabel();

      try {
        if (sessionStorage.getItem(UPDATE_PENDING_KEY) === "1") {
          const pendingBuild = sessionStorage.getItem(UPDATE_TARGET_BUILD_KEY);
          sessionStorage.removeItem(UPDATE_PENDING_KEY);
          sessionStorage.removeItem(UPDATE_TARGET_BUILD_KEY);
          const displayBuild = initialBuild || parseBuildNumber(pendingBuild);
          openCompleteModal(displayBuild ? String(displayBuild) : "");
        }
      } catch (_) {}

      if (!("serviceWorker" in navigator)) return;

      const watchedRegs = new WeakSet();
      const watchedWorkers = new WeakSet();

      function watchInstalling(reg, worker) {
        if (!worker || watchedWorkers.has(worker)) return;
        watchedWorkers.add(worker);
        worker.addEventListener("statechange", () => {
          if (worker.state === "installed") {
            showBannerIfNewerWorker(reg.waiting || worker);
          }
        });
      }

      function attachListeners(reg) {
        if (!reg) return;
        if (reg.waiting) showBannerIfNewerWorker(reg.waiting);
        if (reg.installing) watchInstalling(reg, reg.installing);
        if (watchedRegs.has(reg)) return;
        watchedRegs.add(reg);
        reg.addEventListener("updatefound", () => {
          watchInstalling(reg, reg.installing);
        });
      }

      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!userRequestedReload) return;
        triggerReload();
      });

      const registerBuild = loadedBuild || "1";
      try {
        if (!shouldRunAutoCheck()) {
          const existing = await navigator.serviceWorker.getRegistration("./");
          swReg = existing || (await navigator.serviceWorker.register(`./sw.js?build=${encodeURIComponent(registerBuild)}`));
        } else {
          swReg = await navigator.serviceWorker.register(
            `./sw.js?build=${encodeURIComponent(registerBuild)}`
          );
        }
        attachListeners(swReg);
      } catch (_) {}

      async function checkForUpdates(options = {}) {
        const manual = options.manual === true;
        if (!manual && !shouldRunAutoCheck()) return null;
        if (!isLocalDev) writeLastCheckAt();

        const nextBuild = await fetchBuildVersion();
        if (!nextBuild) return null;

        writeLastKnownBuild(nextBuild);

        if (loadedBuild === null) {
          loadedBuild = nextBuild;
          latestKnownBuild = nextBuild;
          updateCheckButtonLabel();
          return { status: "current", build: nextBuild };
        }

        const buildIncreased = Number(nextBuild) > Number(loadedBuild);
        if (!buildIncreased) {
          updateCheckButtonLabel();
          return { status: "current", build: nextBuild };
        }

        const isNewerThanLastSeen =
          latestKnownBuild === null || Number(nextBuild) > Number(latestKnownBuild);
        latestKnownBuild = nextBuild;

        showBanner(swReg && swReg.waiting ? swReg.waiting : null, nextBuild, manual);

        if (isNewerThanLastSeen || manual) {
          try {
            swReg = await navigator.serviceWorker.register(
              `./sw.js?build=${encodeURIComponent(nextBuild)}`
            );
            attachListeners(swReg);
            if (swReg.waiting) waitingWorker = swReg.waiting;
          } catch (_) {}
        }

        return { status: "update", build: nextBuild };
      }

      async function manualCheckForUpdates() {
        if (manualCheckInFlight) return;
        manualCheckInFlight = true;
        if (checkBtn) checkBtn.disabled = true;
        setCheckStatus("최신 버전을 확인하는 중...");

        try {
          writeLastCheckAt();
          const result = await checkForUpdates({ manual: true });
          if (!result) {
            setCheckStatus("버전 확인에 실패했습니다. 네트워크를 확인해 주세요.");
            return;
          }
          if (result.status === "update") {
            setCheckStatus(`새 버전(빌드 ${result.build})이 준비되었습니다. 위 배너에서 업데이트를 눌러 주세요.`);
            return;
          }
          setCheckStatus(`현재 최신 버전(빌드 ${result.build})을 사용 중입니다.`);
        } catch (_) {
          setCheckStatus("버전 확인에 실패했습니다. 네트워크를 확인해 주세요.");
        } finally {
          manualCheckInFlight = false;
          if (checkBtn) checkBtn.disabled = false;
        }
      }

      if (checkBtn) {
        checkBtn.addEventListener("click", () => {
          manualCheckForUpdates();
        });
      }

      if (isLocalDev) {
        const localCheck = () => {
          if (document.visibilityState !== "visible") return;
          checkForUpdates().catch(() => {});
        };
        setInterval(localCheck, LOCAL_POLL_INTERVAL_MS);
        window.addEventListener("focus", localCheck);
        document.addEventListener("visibilitychange", localCheck);
        window.addEventListener("pageshow", (event) => {
          if (event.persisted || document.visibilityState === "visible") localCheck();
        });
        window.addEventListener("online", localCheck);
      } else {
        const prodCheck = () => {
          if (document.visibilityState !== "visible") return;
          if (!shouldRunAutoCheck()) return;
          checkForUpdates().catch(() => {});
        };
        document.addEventListener("visibilitychange", prodCheck);
        window.addEventListener("online", prodCheck);
      }
    })();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initUpdater);
  } else {
    initUpdater();
  }
})();
