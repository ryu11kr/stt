(function () {
  "use strict";

  const UPDATE_PENDING_KEY = "badacheop_update_complete_pending";

  async function fetchBuildVersion() {
    try {
      const res = await fetch(`./version.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return null;
      const data = await res.json();
      if (data && data.build != null) return String(data.build);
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

  function initUpdater() {
    const banner = document.getElementById("pwa-update-banner");
    const reloadBtn = document.getElementById("pwa-update-reload-btn");
    const dismissBtn = document.getElementById("pwa-update-dismiss-btn");
    const completeModal = document.getElementById("update-complete-modal");
    const completeVersion = document.getElementById("update-complete-version");
    const completeOkBtn = document.getElementById("update-complete-ok-btn");

    if (completeOkBtn && completeModal) {
      completeOkBtn.addEventListener("click", () => {
        completeModal.hidden = true;
      });
      completeModal.addEventListener("click", (e) => {
        if (e.target === completeModal) completeModal.hidden = true;
      });
    }

    let swReg = null;
    let waitingWorker = null;
    let bannerShown = false;
    let refreshing = false;

    function showBanner(worker) {
      if (worker) waitingWorker = worker;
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
      showBanner(worker);
    }

    if (reloadBtn) {
      reloadBtn.addEventListener("click", () => {
        try {
          sessionStorage.setItem(UPDATE_PENDING_KEY, "1");
        } catch (_) {}
        if (banner) banner.hidden = true;
        if (waitingWorker) {
          waitingWorker.postMessage({ type: "SKIP_WAITING" });
          setTimeout(() => {
            if (!refreshing) {
              refreshing = true;
              window.location.reload();
            }
          }, 1500);
        } else {
          window.location.reload();
        }
      });
    }

    if (dismissBtn && banner) {
      dismissBtn.addEventListener("click", () => {
        banner.hidden = true;
      });
    }

    (async () => {
      const initialBuild = await fetchBuildVersion();
      let loadedBuild = initialBuild || "1";

      try {
        if (sessionStorage.getItem(UPDATE_PENDING_KEY) === "1") {
          sessionStorage.removeItem(UPDATE_PENDING_KEY);
          if (completeModal) {
            if (completeVersion) completeVersion.textContent = `빌드 ${loadedBuild}`;
            completeModal.hidden = false;
          }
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
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });

      try {
        swReg = await navigator.serviceWorker.register(
          `./sw.js?build=${encodeURIComponent(loadedBuild)}`
        );
        attachListeners(swReg);
      } catch (_) {}

      async function checkForUpdates() {
        const nextBuild = await fetchBuildVersion();
        if (!nextBuild) return;
        if (Number(nextBuild) > Number(loadedBuild)) {
          loadedBuild = nextBuild;
          showBanner(swReg && swReg.waiting ? swReg.waiting : null);
          try {
            swReg = await navigator.serviceWorker.register(
              `./sw.js?build=${encodeURIComponent(loadedBuild)}`
            );
            attachListeners(swReg);
            if (swReg.waiting) waitingWorker = swReg.waiting;
          } catch (_) {}
        }
      }

      setInterval(checkForUpdates, isLocalDev ? 3000 : 30000);
      window.addEventListener("focus", checkForUpdates);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") checkForUpdates();
      });
    })();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initUpdater);
  } else {
    initUpdater();
  }
})();
