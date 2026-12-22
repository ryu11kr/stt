(function () {
  "use strict";

  const UPDATE_PENDING_KEY = "badacheop_update_complete_pending";
  const UPDATE_TARGET_BUILD_KEY = "badacheop_update_target_build";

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

    function triggerReload() {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    }

    function showBanner(worker, build) {
      if (worker) waitingWorker = worker;
      const targetBuild = build || latestKnownBuild;
      if (targetBuild && dismissedBuild && Number(targetBuild) <= Number(dismissedBuild)) {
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
      const initialBuild = await fetchBuildVersion();
      loadedBuild = initialBuild;
      latestKnownBuild = initialBuild;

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

      const isLocalDev =
        location.hostname === "127.0.0.1" || location.hostname === "localhost";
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
        swReg = await navigator.serviceWorker.register(
          `./sw.js?build=${encodeURIComponent(registerBuild)}`
        );
        attachListeners(swReg);
      } catch (_) {}

      async function checkForUpdates() {
        const nextBuild = await fetchBuildVersion();
        if (!nextBuild) return;

        if (loadedBuild === null) {
          loadedBuild = nextBuild;
          latestKnownBuild = nextBuild;
          return;
        }

        const buildIncreased = Number(nextBuild) > Number(loadedBuild);
        if (!buildIncreased) return;

        const isNewerThanLastSeen =
          latestKnownBuild === null || Number(nextBuild) > Number(latestKnownBuild);
        latestKnownBuild = nextBuild;

        showBanner(swReg && swReg.waiting ? swReg.waiting : null, nextBuild);

        if (isNewerThanLastSeen) {
          try {
            swReg = await navigator.serviceWorker.register(
              `./sw.js?build=${encodeURIComponent(nextBuild)}`
            );
            attachListeners(swReg);
            if (swReg.waiting) waitingWorker = swReg.waiting;
          } catch (_) {}
        }
      }

      const MIN_CHECK_GAP_MS = 60 * 1000;
      let lastCheckAt = 0;
      const gatedCheck = () => {
        if (document.visibilityState !== "visible") return;
        if (!isLocalDev && Date.now() - lastCheckAt < MIN_CHECK_GAP_MS) return;
        lastCheckAt = Date.now();
        checkForUpdates().catch(() => {});
      };

      setInterval(gatedCheck, isLocalDev ? 3000 : 5 * 60 * 1000);
      window.addEventListener("focus", gatedCheck);
      document.addEventListener("visibilitychange", gatedCheck);
      window.addEventListener("pageshow", (event) => {
        if (event.persisted || document.visibilityState === "visible") gatedCheck();
      });
      window.addEventListener("online", gatedCheck);
    })();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initUpdater);
  } else {
    initUpdater();
  }
})();
