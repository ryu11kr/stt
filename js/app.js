(function () {
  "use strict";

  const STORAGE_KEYS = {
    notes: "badacheop_notes_v1",
    categories: "badacheop_categories",
    voiceCommands: "badacheop_voice_commands",
    prefs: "badacheop_prefs_v1",
    whisperEndpoint: "badacheop_whisper_endpoint_v1",
  };

  const DEFAULT_CATEGORIES = ["아이디어", "개발·업무", "가사·창작", "학습 메모"];

  const DEFAULT_VOICE_COMMANDS = {
    enabled: true,
    pause: "일시정지",
    resume: "계속하기",
    stop: "저장하고 종료",
    cancel: "녹음 취소",
    newline: "줄바꿈",
    paragraph: "문단 나누기",
    period: "마침표",
    comma: "쉼표",
    question: "물음표",
    undoLine: "방금 지워",
    clearAll: "전체 지우기",
    nextCat: "카테고리 전환",
  };

  const VOICE_CMD_META = [
    {
      group: "문장·편집",
      items: [
        { key: "newline", label: "줄바꿈" },
        { key: "paragraph", label: "문단 나누기" },
        { key: "period", label: "마침표 (.)" },
        { key: "comma", label: "쉼표 (,)" },
        { key: "question", label: "물음표 (?)" },
        { key: "undoLine", label: "마지막 줄 지우기" },
        { key: "clearAll", label: "전체 지우기" },
      ],
    },
    {
      group: "녹음·분류 제어",
      items: [
        { key: "pause", label: "일시정지" },
        { key: "resume", label: "계속하기" },
        { key: "stop", label: "저장하고 종료" },
        { key: "cancel", label: "녹음 취소" },
        { key: "nextCat", label: "다음 카테고리 전환" },
      ],
    },
  ];

  const EXTRA_CMD_KEYS = [
    "paragraph",
    "period",
    "comma",
    "question",
    "resume",
    "cancel",
    "undoLine",
    "clearAll",
    "nextCat",
  ];

  function createSeedNotes() {
    const now = Date.now();
    return [
      {
        id: "seed-1",
        title: "새벽 산책 중 떠오른 후렴구 가사",
        body: "젖은 아스팔트 위로 번지는 가로등 불빛처럼, 멈춰 선 순간에도 시간은 조용히 흘러가네. 2절 브릿지는 어쿠스틱 기타 아르페지오로 전환하기.\n\n후렴 전에는 한 박자 쉬고 들어가서 보컬 숨소리가 먼저 들리게 배치하면 여운이 더 길게 남을 것 같다.",
        category: "가사·창작",
        createdAt: now - 1000 * 60 * 35,
        durationSec: 48,
      },
      {
        id: "seed-2",
        title: "음성 인식 PWA 오프라인 캐시 점검",
        body: "서비스 워커 앱 셸에 CSS와 JS를 모두 포함해 두고, 오프라인 상태에서도 로컬 저장소 기록이 즉시 열리도록 유지한다.",
        category: "개발·업무",
        createdAt: now - 1000 * 60 * 60 * 4,
        durationSec: 65,
      },
      {
        id: "seed-3",
        title: "한국 근현대사 4강 핵심 요약",
        body: "개항기 조약 체결 과정과 근대 교육 제도의 변화 흐름을 중심으로 시험 출제 포인트를 받아적음.",
        category: "학습 메모",
        createdAt: now - 1000 * 60 * 60 * 26,
        durationSec: 272,
      },
    ];
  }

  /* ---------- Storage Helpers ---------- */
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) return JSON.parse(raw);
    } catch (_) {}
    return fallback;
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  function loadCategories() {
    const parsed = loadJSON(STORAGE_KEYS.categories, null);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    return DEFAULT_CATEGORIES.slice();
  }

  function loadVoiceCommands() {
    const base = Object.assign({}, DEFAULT_VOICE_COMMANDS);
    const parsed = loadJSON(STORAGE_KEYS.voiceCommands, null);
    if (parsed && typeof parsed === "object") {
      Object.keys(DEFAULT_VOICE_COMMANDS).forEach((k) => {
        if (k === "enabled") {
          base.enabled = parsed.enabled !== false;
        } else {
          base[k] = String(parsed[k] || "").trim() || DEFAULT_VOICE_COMMANDS[k];
        }
      });
    }
    return base;
  }

  function loadPrefs() {
    const parsed = loadJSON(STORAGE_KEYS.prefs, null);
    return {
      autoSave: parsed && typeof parsed.autoSave === "boolean" ? parsed.autoSave : true,
      wakeLock: parsed && typeof parsed.wakeLock === "boolean" ? parsed.wakeLock : true,
      darkMode: parsed && typeof parsed.darkMode === "boolean" ? parsed.darkMode : false,
    };
  }

  function loadNotes() {
    const parsed = loadJSON(STORAGE_KEYS.notes, null);
    if (Array.isArray(parsed)) return parsed;
    const seeded = createSeedNotes();
    saveJSON(STORAGE_KEYS.notes, seeded);
    return seeded;
  }

  /* ---------- App State ---------- */
  const state = {
    view: "home",
    notes: loadNotes(),
    categories: loadCategories(),
    voiceCommands: loadVoiceCommands(),
    prefs: loadPrefs(),
    recordCategory: "",
    filterCategory: "전체",
    searchQuery: "",
    selectedNoteId: null,
    modalNoteId: null,
    dictation: {
      status: "idle", // idle | recording | paused
      committedText: "",
      interimText: "",
      elapsedSec: 0,
      timerId: null,
      recognition: null,
      wakeLockSentinel: null,
      mediaRecorder: null,
      mediaStream: null,
      audioChunks: [],
      audioMimeType: "",
      // 단일 파이프라인: "whisper" | "speech" | "speech+rec"
      pipeline: "",
      sessionId: 0,
      segmentTimer: null,
      segmentStopWaiters: [],
      segmentPeak: 1,
      segments: [],
      transcribeQueue: Promise.resolve(),
      pendingTranscribes: 0,
      finalizing: false,
      audioCtx: null,
      analyser: null,
      waveSource: null,
      waveRaf: null,
    },
    playback: {
      audioEl: null,
      objectUrl: null,
      noteId: null,
    },
    deferredInstallPrompt: null,
    swWaiting: null,
  };

  state.recordCategory = state.categories[0] || "아이디어";
  if (state.notes.length > 0) {
    state.selectedNoteId = state.notes[0].id;
  }

  /* ---------- DOM References ---------- */
  const el = {
    html: document.documentElement,
    themeMeta: document.querySelector('meta[name="theme-color"]'),
    appHeader: document.querySelector(".app-header"),
    brandHomeBtn: document.getElementById("brand-home-btn"),
    headerBackHomeBtn: document.getElementById("header-back-home-btn"),
    headerSubtitle: document.getElementById("header-subtitle"),
    syncBadge: document.getElementById("sync-badge"),
    syncBadgeText: document.getElementById("sync-badge-text"),
    themeToggleBtn: document.getElementById("theme-toggle-btn"),
    themeToggleIcon: document.getElementById("theme-toggle-icon"),
    toggleSearchBtn: document.getElementById("toggle-search-btn"),
    mobileSearchContainer: document.getElementById("mobile-search-container"),
    mobileSearchForm: document.getElementById("mobile-search-form"),
    mobileSearchInput: document.getElementById("mobile-search-input"),
    desktopSearchForm: document.getElementById("desktop-search-form"),
    desktopSearchInput: document.getElementById("desktop-search-input"),
    desktopSettingsBtn: document.getElementById("desktop-settings-btn"),
    settingsBackBtn: document.getElementById("settings-back-btn"),

    viewHome: document.getElementById("view-home"),
    viewSettings: document.getElementById("view-settings"),
    viewDetail: document.getElementById("view-detail"),
    bottomNav: document.getElementById("bottom-nav"),
    navHomeBtn: document.getElementById("nav-home-btn"),
    navSettingsBtn: document.getElementById("nav-settings-btn"),

    dictationPad: document.getElementById("dictation-pad"),
    statusBadge: document.getElementById("dictation-status-badge"),
    statusText: document.getElementById("dictation-status-text"),
    wakelockBadge: document.getElementById("wakelock-badge"),
    liveWaveform: document.getElementById("live-waveform"),
    recordingTimer: document.getElementById("recording-timer"),
    padCatSettingsLink: document.getElementById("pad-cat-settings-link"),
    speechNotice: document.getElementById("speech-notice"),
    transcriptInput: document.getElementById("live-transcript-input"),
    voiceCmdBar: document.getElementById("voice-cmd-bar"),
    toggleAllCmdsBtn: document.getElementById("toggle-all-cmds-btn"),
    allCmdsDrawer: document.getElementById("all-voice-cmds-drawer"),
    saveToast: document.getElementById("save-toast"),
    saveToastText: document.getElementById("save-toast-text"),
    recordCatGroup: document.getElementById("record-cat-group"),
    idleActions: document.getElementById("idle-actions"),
    activeActions: document.getElementById("active-actions"),
    manualSaveBtn: document.getElementById("manual-save-btn"),
    startDictationBtn: document.getElementById("start-dictation-btn"),
    cancelDictationBtn: document.getElementById("cancel-dictation-btn"),
    pauseDictationBtn: document.getElementById("pause-dictation-btn"),
    pauseBtnIcon: document.getElementById("pause-btn-icon"),
    pauseBtnLabel: document.getElementById("pause-btn-label"),
    stopSaveBtn: document.getElementById("stop-save-btn"),

    filterChipGroup: document.getElementById("filter-chip-group"),
    notesCount: document.getElementById("notes-count"),
    notesList: document.getElementById("notes-list"),
    emptyState: document.getElementById("empty-state"),

    // Desktop editor
    editorCategory: document.getElementById("editor-category"),
    editorMeta: document.getElementById("editor-meta"),
    editorStatusBadge: document.getElementById("editor-status-badge"),
    editorStatusText: document.getElementById("editor-status-text"),
    editorCatGroup: document.getElementById("editor-cat-group"),
    editorTitle: document.getElementById("editor-title"),
    editorBody: document.getElementById("editor-body"),
    editorCharCount: document.getElementById("editor-char-count"),
    editorFields: document.getElementById("editor-fields"),
    editorEmptyState: document.getElementById("editor-empty-state"),
    editorToast: document.getElementById("editor-toast"),
    editorToastText: document.getElementById("editor-toast-text"),
    saveEditorBtn: document.getElementById("save-editor-btn"),
    copyEditorBtn: document.getElementById("copy-editor-btn"),
    copyEditorLabel: document.getElementById("copy-editor-label"),
    exportTxtEditorBtn: document.getElementById("export-txt-editor-btn"),
    exportMdEditorBtn: document.getElementById("export-md-editor-btn"),
    deleteEditorBtn: document.getElementById("delete-editor-btn"),
    editorDeleteConfirm: document.getElementById("editor-delete-confirm"),
    editorDeleteCancelBtn: document.getElementById("editor-delete-cancel-btn"),
    editorDeleteConfirmBtn: document.getElementById("editor-delete-confirm-btn"),
    editorAudioBar: document.getElementById("editor-audio-bar"),
    editorAudioPlayBtn: document.getElementById("editor-audio-play-btn"),
    editorAudioPlayIcon: document.getElementById("editor-audio-play-icon"),
    editorAudioPlayLabel: document.getElementById("editor-audio-play-label"),
    editorAudioTime: document.getElementById("editor-audio-time"),
    editorAudioProgress: document.getElementById("editor-audio-progress"),

    // Dedicated Detail View
    detailBackHomeBtn: document.getElementById("detail-back-home-btn"),
    detailSelectedCat: document.getElementById("detail-selected-cat"),
    modalMeta: document.getElementById("modal-meta"),
    modalAudioBar: document.getElementById("modal-audio-bar"),
    modalAudioPlayBtn: document.getElementById("modal-audio-play-btn"),
    modalAudioPlayIcon: document.getElementById("modal-audio-play-icon"),
    modalAudioPlayLabel: document.getElementById("modal-audio-play-label"),
    modalAudioTime: document.getElementById("modal-audio-time"),
    modalAudioProgress: document.getElementById("modal-audio-progress"),
    modalCatGroup: document.getElementById("modal-cat-group"),
    modalTitleInput: document.getElementById("modal-title-input"),
    modalBodyInput: document.getElementById("modal-body-input"),
    modalCharCount: document.getElementById("modal-char-count"),
    modalExportTxtBtn: document.getElementById("modal-export-txt-btn"),
    modalExportMdBtn: document.getElementById("modal-export-md-btn"),
    modalToast: document.getElementById("modal-toast"),
    modalToastText: document.getElementById("modal-toast-text"),
    modalDeleteConfirm: document.getElementById("modal-delete-confirm"),
    modalDeleteCancelBtn: document.getElementById("modal-delete-cancel-btn"),
    modalDeleteConfirmBtn: document.getElementById("modal-delete-confirm-btn"),
    deleteNoteBtn: document.getElementById("delete-note-btn"),
    copyTranscriptBtn: document.getElementById("copy-transcript-btn"),
    copyModalLabel: document.getElementById("copy-modal-label"),
    saveNoteEditBtn: document.getElementById("save-note-edit-btn"),

    // Settings
    whisperConnBadge: document.getElementById("whisper-conn-badge"),
    whisperEndpointForm: document.getElementById("whisper-endpoint-form"),
    whisperEndpointInput: document.getElementById("whisper-endpoint-input"),
    whisperStatusNote: document.getElementById("whisper-status-note"),
    backupStats: document.getElementById("backup-stats"),
    exportBackupBtn: document.getElementById("export-backup-btn"),
    importBackupInput: document.getElementById("import-backup-input"),
    backupToast: document.getElementById("backup-toast"),
    backupToastText: document.getElementById("backup-toast-text"),
    addCatForm: document.getElementById("add-cat-form"),
    newCatInput: document.getElementById("new-cat-input"),
    catChipList: document.getElementById("cat-chip-list"),
    resetCatsBtn: document.getElementById("reset-cats-btn"),
    prefAutosaveToggle: document.getElementById("pref-autosave-toggle"),
    prefWakelockToggle: document.getElementById("pref-wakelock-toggle"),
    wakelockDesc: document.getElementById("wakelock-desc"),
    prefDarkmodeToggle: document.getElementById("pref-darkmode-toggle"),
    voiceCmdToggle: document.getElementById("voice-cmd-toggle"),
    voiceCmdEditor: document.getElementById("voice-commands-editor"),
    voiceCmdGroups: document.getElementById("voice-cmd-groups"),
    voiceCmdSavedMsg: document.getElementById("voice-cmd-saved-msg"),
    resetVoiceCmdsBtn: document.getElementById("reset-voice-cmds-btn"),
    pwaInstallBtn: document.getElementById("pwa-install-btn"),
    pwaInstallGuide: document.getElementById("pwa-install-guide"),
    localResetPromptBtn: document.getElementById("local-reset-prompt-btn"),
    localResetConfirm: document.getElementById("local-reset-confirm"),
    localResetCancelBtn: document.getElementById("local-reset-cancel-btn"),
    localResetConfirmBtn: document.getElementById("local-reset-confirm-btn"),
    localResetToast: document.getElementById("local-reset-toast"),
    localResetToastText: document.getElementById("local-reset-toast-text"),

    // PWA Update Banner
    pwaUpdateBanner: document.getElementById("pwa-update-banner"),
    pwaUpdateReloadBtn: document.getElementById("pwa-update-reload-btn"),
    pwaUpdateDismissBtn: document.getElementById("pwa-update-dismiss-btn"),

    // Browser Environment Banner
    browserEnvBanner: document.getElementById("browser-env-banner"),
    browserEnvMsg: document.getElementById("browser-env-msg"),
    browserEnvActionBtn: document.getElementById("browser-env-action-btn"),
    browserEnvDismissBtn: document.getElementById("browser-env-dismiss-btn"),

    // Update Complete Modal
    updateCompleteModal: document.getElementById("update-complete-modal"),
    updateCompleteVersion: document.getElementById("update-complete-version"),
    updateCompleteOkBtn: document.getElementById("update-complete-ok-btn"),

    // Google Cloud Sync UI
    cloudConnBadge: document.getElementById("cloud-conn-badge"),
    cloudSignedOut: document.getElementById("cloud-signed-out"),
    cloudLoginNote: document.getElementById("cloud-login-note"),
    cloudGoogleLoginBtn: document.getElementById("cloud-google-login-btn"),
    cloudNotConfigured: document.getElementById("cloud-not-configured"),
    cloudSignedIn: document.getElementById("cloud-signed-in"),
    cloudUserEmail: document.getElementById("cloud-user-email"),
    cloudLogoutBtn: document.getElementById("cloud-logout-btn"),
    cloudUploadBtn: document.getElementById("cloud-upload-btn"),
    cloudDownloadBtn: document.getElementById("cloud-download-btn"),
    cloudWithdrawPromptBtn: document.getElementById("cloud-withdraw-prompt-btn"),
    cloudWithdrawConfirm: document.getElementById("cloud-withdraw-confirm"),
    cloudWithdrawCancelBtn: document.getElementById("cloud-withdraw-cancel-btn"),
    cloudWithdrawConfirmBtn: document.getElementById("cloud-withdraw-confirm-btn"),
    cloudSyncMsg: document.getElementById("cloud-sync-msg"),
  };

  /* ---------- Utilities ---------- */
  function formatDuration(totalSec) {
    const sec = Math.max(0, Math.floor(totalSec || 0));
    const m = String(Math.floor(sec / 60)).padStart(2, "0");
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  function formatTimestamp(ts) {
    const d = new Date(ts);
    const now = new Date();
    const isToday =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();

    const hours = d.getHours();
    const ampm = hours < 12 ? "오전" : "오후";
    const h12 = String(hours % 12 || 12).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");

    if (isToday) {
      return `오늘 ${ampm} ${h12}:${min}`;
    }
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${mm}.${dd} ${ampm} ${h12}:${min}`;
  }

  function deriveTitle(text) {
    const firstLine = String(text || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean);
    if (!firstLine) return "제목 없는 메모";
    return firstLine.length > 28 ? firstLine.slice(0, 28) + "…" : firstLine;
  }

  function showToast(toastEl, textEl, message, durationMs) {
    if (!toastEl) return;
    if (textEl && message) textEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastEl._hideTimer);
    toastEl._hideTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, durationMs || 2600);
  }

  function isDesktopViewport() {
    return window.matchMedia("(min-width: 1024px)").matches;
  }

  /* ---------- Theme & Network ---------- */
  function applyTheme() {
    const dark = Boolean(state.prefs.darkMode);
    el.html.classList.toggle("dark", dark);
    if (el.themeMeta) {
      el.themeMeta.setAttribute("content", dark ? "#121411" : "#FAF9F3");
    }
    if (el.themeToggleIcon) {
      el.themeToggleIcon.textContent = dark ? "light_mode" : "dark_mode";
    }
    if (el.prefDarkmodeToggle) {
      el.prefDarkmodeToggle.classList.toggle("is-on", dark);
      el.prefDarkmodeToggle.setAttribute("aria-checked", String(dark));
    }
  }

  function updateNetworkBadge() {
    const online = navigator.onLine;
    el.syncBadge.classList.toggle("is-offline", !online);
    const icon = el.syncBadge.querySelector(".material-symbols-outlined");
    if (icon) icon.textContent = online ? "cloud_done" : "cloud_off";
    el.syncBadgeText.textContent = online ? "로컬 저장" : "오프라인";
  }

  function detectAndShowBrowserBanner() {
    if (!el.browserEnvBanner) return;
    try {
      if (sessionStorage.getItem("badacheop_env_dismissed") === "1") return;
    } catch (_) {}

    const ua = navigator.userAgent || "";
    const isSamsung = /SamsungBrowser/i.test(ua);
    const isInApp = /KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line|BAND|BytedanceWebview|TikTok|\bwv\b/i.test(ua);
    if (!isSamsung && !isInApp) return;

    const isIOS = /iPhone|iPad|iPod/i.test(ua);
    const isAndroid = /Android/i.test(ua);

    if (isIOS) {
      el.browserEnvMsg.textContent =
        "인앱 브라우저에서는 음성 인식이 제한될 수 있습니다. Safari로 열어 홈 화면에 추가해 보세요.";
      el.browserEnvActionBtn.textContent = "주소 복사";
    } else if (isSamsung) {
      el.browserEnvMsg.textContent =
        "삼성 인터넷에서는 음성 인식이 제한될 수 있습니다. Chrome 브라우저로 열어 이용해 주세요.";
      el.browserEnvActionBtn.textContent = isAndroid ? "Chrome으로 열기" : "주소 복사";
    } else {
      el.browserEnvMsg.textContent =
        "인앱 브라우저에서는 음성 인식이 제한될 수 있습니다. Chrome 브라우저로 열어 이용해 주세요.";
      el.browserEnvActionBtn.textContent = isAndroid ? "Chrome으로 열기" : "주소 복사";
    }

    el.browserEnvActionBtn.onclick = () => {
      if (isAndroid && !isIOS) {
        const scheme = window.location.protocol.replace(":", "") || "https";
        const intentUrl = `intent://${window.location.host}${window.location.pathname}${window.location.search}#Intent;scheme=${scheme};package=com.android.chrome;end`;
        window.location.href = intentUrl;
        return;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(window.location.href).catch(() => {});
      }
      el.browserEnvActionBtn.textContent = "복사 완료";
      setTimeout(() => {
        el.browserEnvActionBtn.textContent = "주소 복사";
      }, 1800);
    };

    el.browserEnvDismissBtn.onclick = () => {
      el.browserEnvBanner.hidden = true;
      try {
        sessionStorage.setItem("badacheop_env_dismissed", "1");
      } catch (_) {}
    };

    el.browserEnvBanner.hidden = false;
  }

  /* ---------- View Navigation ---------- */
  function switchView(viewName) {
    state.view = viewName;
    const isHome = viewName === "home";
    const isSettings = viewName === "settings";
    const isDetail = viewName === "detail";

    el.viewHome.hidden = !isHome;
    el.viewSettings.hidden = !isSettings;
    if (el.viewDetail) el.viewDetail.hidden = !isDetail;
    if (el.bottomNav) el.bottomNav.hidden = isDetail;

    el.navHomeBtn.classList.toggle("is-active", isHome);
    el.navSettingsBtn.classList.toggle("is-active", isSettings);
    el.navHomeBtn.setAttribute("aria-current", isHome ? "page" : "false");
    el.navSettingsBtn.setAttribute("aria-current", isSettings ? "page" : "false");

    const homeIcon = el.navHomeBtn.querySelector(".material-symbols-outlined");
    const settingsIcon = el.navSettingsBtn.querySelector(".material-symbols-outlined");
    if (homeIcon) homeIcon.classList.toggle("icon-filled", isHome);
    if (settingsIcon) settingsIcon.classList.toggle("icon-filled", isSettings);

    if (el.appHeader) el.appHeader.classList.toggle("is-subview", !isHome);
    if (el.headerBackHomeBtn) el.headerBackHomeBtn.hidden = isHome;
    if (el.desktopSettingsBtn) el.desktopSettingsBtn.hidden = !isHome;

    if (isHome) {
      el.headerSubtitle.textContent = "실시간 음성 받아쓰기";
    } else if (isSettings) {
      el.headerSubtitle.textContent = "카테고리 및 앱 설정";
      renderSettings();
    } else {
      el.headerSubtitle.textContent = "기록 상세·수정";
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  /* ---------- Category Rendering ---------- */
  function renderRecordCategories() {
    if (state.categories.indexOf(state.recordCategory) === -1) {
      state.recordCategory = state.categories[0] || "아이디어";
    }
    el.recordCatGroup.innerHTML = "";
    state.categories.forEach((cat) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const selected = cat === state.recordCategory;
      btn.className = "chip" + (selected ? " is-selected" : "");
      btn.setAttribute("aria-pressed", String(selected));
      btn.textContent = cat;
      btn.addEventListener("click", () => {
        state.recordCategory = cat;
        renderRecordCategories();
      });
      el.recordCatGroup.appendChild(btn);
    });
  }

  function renderFilterChips() {
    const items = ["전체"].concat(state.categories);
    if (items.indexOf(state.filterCategory) === -1) {
      state.filterCategory = "전체";
    }
    el.filterChipGroup.innerHTML = "";
    items.forEach((cat) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const selected = cat === state.filterCategory;
      btn.className = "chip" + (selected ? " is-selected" : "");
      btn.setAttribute("aria-pressed", String(selected));
      btn.textContent = cat === "전체" ? "전체 메모" : cat;
      btn.addEventListener("click", () => {
        state.filterCategory = cat;
        renderFilterChips();
        renderNotesList();
      });
      el.filterChipGroup.appendChild(btn);
    });
  }

  /* ---------- Notes List & Editor ---------- */
  function getFilteredNotes() {
    const q = state.searchQuery.trim().toLowerCase();
    return state.notes.filter((n) => {
      const catMatch = state.filterCategory === "전체" || n.category === state.filterCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.body.toLowerCase().includes(q) ||
        n.category.toLowerCase().includes(q)
      );
    });
  }

  function renderNotesList() {
    const filtered = getFilteredNotes();
    el.notesCount.textContent = `${filtered.length}건`;
    el.notesList.innerHTML = "";

    if (filtered.length === 0) {
      el.emptyState.hidden = false;
      return;
    }
    el.emptyState.hidden = true;

    filtered.forEach((note) => {
      const card = document.createElement("button");
      card.type = "button";
      const isSelected = note.id === state.selectedNoteId;
      card.className = "note-card" + (isSelected ? " is-active" : "");

      const head = document.createElement("div");
      head.className = "note-card-head";

      const titleWrap = document.createElement("div");
      titleWrap.className = "min-w-0";

      const h3 = document.createElement("h3");
      h3.className = "note-card-title";
      h3.textContent = note.title;

      const meta = document.createElement("p");
      meta.className = "note-card-meta";
      meta.textContent = `${formatTimestamp(note.createdAt)} · ${formatDuration(note.durationSec)}`;

      titleWrap.appendChild(h3);
      titleWrap.appendChild(meta);

      const badge = document.createElement("span");
      badge.className = "badge-category";
      badge.textContent = note.category;

      head.appendChild(titleWrap);
      head.appendChild(badge);

      const body = document.createElement("p");
      body.className = "note-card-body";
      body.textContent = note.body;

      card.appendChild(head);
      card.appendChild(body);
      if (note.hasAudio) {
        const audioChip = document.createElement("span");
        audioChip.className = "note-audio-chip";
        audioChip.innerHTML =
          '<span class="material-symbols-outlined icon-xs" aria-hidden="true">graphic_eq</span><span>음성 포함</span>';
        card.appendChild(audioChip);
      }

      card.addEventListener("click", () => {
        state.selectedNoteId = note.id;
        renderNotesList();
        if (isDesktopViewport()) {
          renderDesktopEditor();
        } else {
          openNoteModal(note.id);
        }
      });

      el.notesList.appendChild(card);
    });
  }

  function renderEditorCatChips(container, activeCat, onSelect) {
    container.innerHTML = "";
    state.categories.forEach((cat) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const selected = cat === activeCat;
      btn.className = "chip" + (selected ? " is-selected" : "");
      btn.setAttribute("aria-pressed", String(selected));
      btn.textContent = cat;
      btn.addEventListener("click", () => onSelect(cat));
      container.appendChild(btn);
    });
  }

  function setDesktopEditorDirty(dirty) {
    el.editorStatusBadge.classList.toggle("is-dirty", dirty);
    el.editorStatusText.textContent = dirty ? "수정 중" : "저장됨";
  }

  function renderDesktopEditor() {
    const note = state.notes.find((n) => n.id === state.selectedNoteId);
    el.editorDeleteConfirm.hidden = true;

    if (!note) {
      el.editorFields.hidden = true;
      el.editorEmptyState.hidden = false;
      el.editorCategory.textContent = "-";
      el.editorMeta.textContent = "";
      return;
    }

    el.editorFields.hidden = false;
    el.editorEmptyState.hidden = true;
    el.editorCategory.textContent = note.category;
    el.editorMeta.textContent = `${formatTimestamp(note.createdAt)} · ${formatDuration(note.durationSec)}`;
    el.editorTitle.value = note.title;
    el.editorBody.value = note.body;
    el.editorCharCount.textContent = `${note.body.length}자`;
    setDesktopEditorDirty(false);
    refreshAudioBarForNote(
      note.id,
      el.editorAudioBar,
      el.editorAudioPlayIcon,
      el.editorAudioPlayLabel,
      el.editorAudioTime,
      el.editorAudioProgress
    );

    renderEditorCatChips(el.editorCatGroup, note.category, (newCat) => {
      note.category = newCat;
      el.editorCategory.textContent = newCat;
      saveJSON(STORAGE_KEYS.notes, state.notes);
      renderEditorCatChips(el.editorCatGroup, newCat, arguments.callee);
      renderNotesList();
      showToast(el.editorToast, el.editorToastText, "카테고리가 변경되었습니다.");
    });
  }

  function autoResizeDetailBody() {
    if (!el.modalBodyInput) return;
    el.modalBodyInput.style.height = "auto";
    el.modalBodyInput.style.height = `${Math.max(180, el.modalBodyInput.scrollHeight)}px`;
  }

  /* ---------- Dedicated Detail View & History (popstate) ---------- */
  function openNoteModal(noteId, fromPopstate) {
    const note = state.notes.find((n) => n.id === noteId);
    if (!note) return;
    state.modalNoteId = note.id;
    state.modalCategoryDraft = note.category;
    if (el.detailSelectedCat) el.detailSelectedCat.textContent = note.category;
    el.modalMeta.textContent = `${formatTimestamp(note.createdAt)} · ${formatDuration(note.durationSec)}`;
    el.modalTitleInput.value = note.title;
    el.modalBodyInput.value = note.body;
    el.modalCharCount.textContent = `${note.body.length}자`;
    el.modalDeleteConfirm.hidden = true;
    el.modalToast.hidden = true;
    refreshAudioBarForNote(
      note.id,
      el.modalAudioBar,
      el.modalAudioPlayIcon,
      el.modalAudioPlayLabel,
      el.modalAudioTime,
      el.modalAudioProgress
    );

    const selectModalCat = (cat) => {
      state.modalCategoryDraft = cat;
      if (el.detailSelectedCat) el.detailSelectedCat.textContent = cat;
      renderEditorCatChips(el.modalCatGroup, state.modalCategoryDraft, selectModalCat);
    };
    renderEditorCatChips(el.modalCatGroup, state.modalCategoryDraft, selectModalCat);
    switchView("detail");
    autoResizeDetailBody();
    requestAnimationFrame(autoResizeDetailBody);

    if (!fromPopstate && window.history && typeof window.history.pushState === "function") {
      const nextState = { view: "detail", noteId: note.id };
      if (window.history.state && window.history.state.view === "detail") {
        window.history.replaceState(nextState, "", "#detail");
      } else {
        window.history.pushState(nextState, "", "#detail");
      }
    }
  }

  function closeNoteModal(fromPopstate) {
    stopAudioPlayback();
    state.modalNoteId = null;
    if (
      !fromPopstate &&
      window.history &&
      window.history.state &&
      window.history.state.view === "detail"
    ) {
      window.history.back();
      return;
    }
    switchView("home");
  }

  /* ---------- Local Audio Recording & Playback (IndexedDB only) ---------- */
  function stopAudioPlayback() {
    if (state.playback.audioEl) {
      try {
        state.playback.audioEl.pause();
      } catch (_) {}
      state.playback.audioEl = null;
    }
    if (state.playback.objectUrl) {
      URL.revokeObjectURL(state.playback.objectUrl);
      state.playback.objectUrl = null;
    }
    state.playback.noteId = null;
    [
      [el.editorAudioPlayIcon, el.editorAudioPlayLabel, el.editorAudioProgress],
      [el.modalAudioPlayIcon, el.modalAudioPlayLabel, el.modalAudioProgress],
    ].forEach(([iconEl, labelEl, progressEl]) => {
      if (iconEl) iconEl.textContent = "play_arrow";
      if (labelEl) labelEl.textContent = "음성 듣기";
      if (progressEl) progressEl.style.width = "0%";
    });
  }

  async function refreshAudioBarForNote(noteId, barEl, iconEl, labelEl, timeEl, progressEl) {
    if (!barEl) return;
    stopAudioPlayback();
    barEl.hidden = true;
    if (!window.BadacheopAudioStore || !noteId) return;
    try {
      const rec = await window.BadacheopAudioStore.getAudio(noteId);
      if (!rec || !rec.blob) return;
      if (iconEl) iconEl.textContent = "play_arrow";
      if (labelEl) labelEl.textContent = "음성 듣기";
      if (timeEl) timeEl.textContent = `00:00 / ${formatDuration(rec.durationSec || 0)}`;
      if (progressEl) progressEl.style.width = "0%";
      barEl.hidden = false;
    } catch (_) {}
  }

  async function toggleAudioPlayback(noteId, iconEl, labelEl, timeEl, progressEl) {
    if (!window.BadacheopAudioStore || !noteId) return;

    if (state.playback.audioEl && state.playback.noteId === noteId) {
      if (state.playback.audioEl.paused) {
        state.playback.audioEl.play().catch(() => {});
        if (iconEl) iconEl.textContent = "pause";
        if (labelEl) labelEl.textContent = "일시정지";
      } else {
        state.playback.audioEl.pause();
        if (iconEl) iconEl.textContent = "play_arrow";
        if (labelEl) labelEl.textContent = "이어 듣기";
      }
      return;
    }

    stopAudioPlayback();
    try {
      const rec = await window.BadacheopAudioStore.getAudio(noteId);
      if (!rec || !rec.blob) return;
      const url = URL.createObjectURL(rec.blob);
      const audio = new Audio(url);
      state.playback.audioEl = audio;
      state.playback.objectUrl = url;
      state.playback.noteId = noteId;

      audio.addEventListener("timeupdate", () => {
        const totSec =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : rec.durationSec || 0;
        const curSec = audio.currentTime || 0;
        if (timeEl) {
          timeEl.textContent = `${formatDuration(curSec)} / ${formatDuration(totSec)}`;
        }
        if (progressEl && totSec > 0) {
          const pct = Math.max(0, Math.min(100, (curSec / totSec) * 100));
          progressEl.style.width = `${pct.toFixed(1)}%`;
        }
      });

      audio.addEventListener("ended", () => {
        if (iconEl) iconEl.textContent = "play_arrow";
        if (labelEl) labelEl.textContent = "다시 듣기";
        if (timeEl) timeEl.textContent = `00:00 / ${formatDuration(rec.durationSec || 0)}`;
        if (progressEl) progressEl.style.width = "0%";
      });

      await audio.play();
      if (iconEl) iconEl.textContent = "pause";
      if (labelEl) labelEl.textContent = "일시정지";
    } catch (_) {
      stopAudioPlayback();
    }
  }

  function releaseMediaStream() {
    if (state.dictation.mediaStream) {
      state.dictation.mediaStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch (_) {}
      });
      state.dictation.mediaStream = null;
    }
  }

  /* ---------- Whisper 단일 파이프라인 (getUserMedia 1회 → 녹음·파형·전송 공용) ---------- */
  const IS_IOS =
    /iPhone|iPad|iPod/i.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  const sttConfig = {
    whisperEndpoint: "",
    fileEndpoint: "",
    serverProxyReady: false,
    whisperModel: "whisper-1",
    language: "ko",
    segmentMs: 3000,
    silenceRms: 0,
  };

  function resolveEffectiveWhisperEndpoint() {
    if (
      typeof window.BADACHEOP_WHISPER_ENDPOINT === "string" &&
      window.BADACHEOP_WHISPER_ENDPOINT.trim()
    ) {
      return window.BADACHEOP_WHISPER_ENDPOINT.trim();
    }
    try {
      const saved = (localStorage.getItem(STORAGE_KEYS.whisperEndpoint) || "").trim();
      if (saved) return saved;
    } catch (_) {}
    if (sttConfig.fileEndpoint) return sttConfig.fileEndpoint;
    if (sttConfig.serverProxyReady) return "./api/transcribe";
    return "";
  }

  function renderWhisperSettingsUI() {
    if (!el.whisperConnBadge) return;
    let saved = "";
    try {
      saved = (localStorage.getItem(STORAGE_KEYS.whisperEndpoint) || "").trim();
    } catch (_) {}
    if (el.whisperEndpointInput && document.activeElement !== el.whisperEndpointInput) {
      el.whisperEndpointInput.value = saved;
    }
    const active = useWhisper();
    el.whisperConnBadge.classList.toggle("is-connected", active);
    el.whisperConnBadge.textContent = active ? "Whisper 활성" : "브라우저 폴백";
    if (el.whisperStatusNote) {
      if (active) {
        const label =
          sttConfig.whisperEndpoint === "./api/transcribe"
            ? "서버 프록시 (/api/transcribe)"
            : sttConfig.whisperEndpoint;
        el.whisperStatusNote.textContent = `연결됨: ${label} · 3초 단위 단일 마이크 파이프라인`;
      } else {
        el.whisperStatusNote.textContent =
          "현재 Whisper URL이 비어 있어 브라우저 기본 음성 인식(단일 파이프라인)으로 동작합니다.";
      }
    }
  }

  async function loadSttConfig() {
    // 로컬 저장값·전역 설정은 네트워크 응답 전에도 즉시 반영 (오프라인·즉시 시작 대응)
    sttConfig.whisperEndpoint = resolveEffectiveWhisperEndpoint();
    renderWhisperSettingsUI();

    try {
      const res = await fetch("./stt.config.json", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data === "object") {
          if (typeof data.whisperEndpoint === "string") {
            sttConfig.fileEndpoint = data.whisperEndpoint.trim();
          }
          if (data.whisperModel) sttConfig.whisperModel = String(data.whisperModel);
          if (data.language) sttConfig.language = String(data.language);
          if (data.segmentMs !== undefined) sttConfig.segmentMs = Number(data.segmentMs);
          if (data.silenceRms !== undefined) sttConfig.silenceRms = Number(data.silenceRms);
        }
      }
    } catch (_) {}

    try {
      const probe = await fetch("./api/transcribe", { cache: "no-store" });
      const ct = (probe.headers.get("content-type") || "").toLowerCase();
      if (probe.ok && ct.includes("application/json")) {
        const info = await probe.json();
        sttConfig.serverProxyReady = Boolean(info && info.configured);
        if (info && info.model) sttConfig.whisperModel = String(info.model);
      }
    } catch (_) {}

    sttConfig.whisperEndpoint = resolveEffectiveWhisperEndpoint();
    sttConfig.segmentMs = Math.max(1500, Number(sttConfig.segmentMs) || 3000);
    sttConfig.silenceRms = Math.max(0, Number(sttConfig.silenceRms) || 0);
    renderWhisperSettingsUI();
  }

  function useWhisper() {
    return (
      Boolean(sttConfig.whisperEndpoint) &&
      Boolean(navigator.mediaDevices) &&
      typeof navigator.mediaDevices.getUserMedia === "function" &&
      typeof MediaRecorder !== "undefined"
    );
  }

  function setSpeechNotice(message, variant) {
    if (!el.speechNotice) return;
    el.speechNotice.hidden = !message;
    el.speechNotice.textContent = message || "";
    el.speechNotice.classList.toggle("is-error", Boolean(message) && variant === "error");
    el.speechNotice.classList.toggle("is-warning", Boolean(message) && variant === "warning");
  }

  function pickRecorderMime() {
    if (typeof MediaRecorder.isTypeSupported !== "function") return "";
    const candidates = IS_IOS
      ? ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"]
      : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
    return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";
  }

  function isStreamLive(stream) {
    return Boolean(
      stream && stream.getAudioTracks().some((t) => t.readyState === "live")
    );
  }

  /** 세션당 getUserMedia 1회. 살아 있는 스트림이 있으면 그대로 재사용 */
  async function acquireMicStream() {
    const d = state.dictation;
    if (isStreamLive(d.mediaStream)) return d.mediaStream;
    releaseMediaStream();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    d.mediaStream = stream;
    return stream;
  }

  /** 사용자 탭(제스처) 안에서 AudioContext 를 깨워 둔다 (iOS 필수) */
  function primeAudioContext() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      if (!state.dictation.audioCtx || state.dictation.audioCtx.state === "closed") {
        state.dictation.audioCtx = new Ctx();
      }
      if (state.dictation.audioCtx.state !== "running") {
        state.dictation.audioCtx.resume().catch(() => {});
      }
    } catch (_) {
      state.dictation.audioCtx = null;
    }
  }

  function attachWaveform(stream) {
    stopWaveform();
    const d = state.dictation;
    const ctx = d.audioCtx;
    if (!ctx || !stream) return;
    try {
      if (ctx.state !== "running") ctx.resume().catch(() => {});
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);
      d.waveSource = source;
      d.analyser = analyser;

      const bars = el.liveWaveform.querySelectorAll(".wave-bar");
      const weights = [0.6, 0.85, 1, 0.8, 0.65];
      const data = new Uint8Array(analyser.fftSize);
      el.liveWaveform.classList.add("is-live");

      const tick = () => {
        if (!d.analyser) return;
        d.analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        if (rms > d.segmentPeak) d.segmentPeak = rms;
        const level = Math.min(1, rms * 6);
        bars.forEach((bar, i) => {
          const scale = 0.3 + level * 1.2 * weights[i % weights.length];
          bar.style.transform = `scaleY(${scale.toFixed(3)})`;
        });
        d.waveRaf = requestAnimationFrame(tick);
      };
      tick();
    } catch (_) {
      stopWaveform();
    }
  }

  function stopWaveform() {
    const d = state.dictation;
    if (d.waveRaf) {
      cancelAnimationFrame(d.waveRaf);
      d.waveRaf = null;
    }
    if (d.waveSource) {
      try {
        d.waveSource.disconnect();
      } catch (_) {}
      d.waveSource = null;
    }
    d.analyser = null;
    if (el.liveWaveform) {
      el.liveWaveform.classList.remove("is-live");
      el.liveWaveform.querySelectorAll(".wave-bar").forEach((bar) => {
        bar.style.transform = "";
      });
    }
  }

  function closeAudioContext() {
    stopWaveform();
    const ctx = state.dictation.audioCtx;
    state.dictation.audioCtx = null;
    if (ctx && ctx.state !== "closed") ctx.close().catch(() => {});
  }

  /**
   * 세그먼트 녹음: 같은 MediaStream 으로 start() → segmentMs 후 stop()
   * → onstop 에서 완전한 파일(헤더 포함) 1개를 Whisper 로 전송 → 즉시 다음 start().
   * (iOS audio/mp4 는 timeslice 연속 청크 시 2번째 조각부터 헤더가 없어 디코딩 실패)
   */
  function startSegment() {
    const d = state.dictation;
    const stream = d.mediaStream;
    if (!isStreamLive(stream) || d.status !== "recording" || d.mediaRecorder) return;

    let recorder;
    try {
      recorder = d.audioMimeType
        ? new MediaRecorder(stream, { mimeType: d.audioMimeType })
        : new MediaRecorder(stream);
    } catch (_) {
      try {
        recorder = new MediaRecorder(stream);
      } catch (err) {
        setSpeechNotice("이 브라우저에서는 녹음을 시작할 수 없습니다.");
        return;
      }
    }

    const session = d.sessionId;
    const segmentPipeline = d.pipeline;
    const chunks = [];
    d.segmentPeak = d.analyser ? 0 : 1;

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      const peak = d.segmentPeak;
      if (d.mediaRecorder === recorder) d.mediaRecorder = null;
      if (d.segmentTimer) {
        clearTimeout(d.segmentTimer);
        d.segmentTimer = null;
      }
      if (chunks.length > 0 && session === d.sessionId) {
        const type = recorder.mimeType || d.audioMimeType || (IS_IOS ? "audio/mp4" : "audio/webm");
        const blob = new Blob(chunks, { type });
        d.segments.push(blob);
        const minRms = Number(sttConfig.silenceRms) || 0;
        const canTrustRms =
          minRms > 0 && d.audioCtx && d.audioCtx.state === "running" && peak > 0;
        if (segmentPipeline === "whisper" && !d.skipFinalTranscribe && (!canTrustRms || peak >= minRms)) {
          enqueueTranscription(blob, session);
        }
      }
      const waiters = d.segmentStopWaiters.splice(0);
      waiters.forEach((fn) => fn());
      if (session === d.sessionId && d.status === "recording") {
        startSegment();
      }
    };
    recorder.onerror = () => {
      try {
        if (recorder.state !== "inactive") recorder.stop();
      } catch (_) {}
    };

    d.mediaRecorder = recorder;
    try {
      recorder.start(); // timeslice 없이 → stop() 시 완전한 파일 1개
    } catch (_) {
      d.mediaRecorder = null;
      return;
    }
    d.segmentTimer = setTimeout(() => {
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch (_) {}
      }
    }, sttConfig.segmentMs);
  }

  /** 현재 세그먼트를 끊고 onstop(전송까지) 처리될 때까지 기다린다 */
  function stopCurrentSegment() {
    const d = state.dictation;
    if (d.segmentTimer) {
      clearTimeout(d.segmentTimer);
      d.segmentTimer = null;
    }
    const rec = d.mediaRecorder;
    if (!rec || rec.state === "inactive") {
      d.mediaRecorder = null;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      d.segmentStopWaiters.push(resolve);
      try {
        rec.stop();
      } catch (_) {
        d.mediaRecorder = null;
        resolve();
      }
    });
  }

  function extForMime(type) {
    if (/mp4|m4a|aac/i.test(type)) return "mp4";
    if (/ogg/i.test(type)) return "ogg";
    if (/wav/i.test(type)) return "wav";
    return "webm";
  }

  async function transcribeSegment(blob) {
    const fd = new FormData();
    fd.append("file", blob, `segment-${Date.now()}.${extForMime(blob.type)}`);
    if (sttConfig.whisperModel) fd.append("model", sttConfig.whisperModel);
    if (sttConfig.language) fd.append("language", sttConfig.language);
    fd.append("response_format", "json");
    let res;
    try {
      res = await fetch(sttConfig.whisperEndpoint, { method: "POST", body: fd });
    } catch (netErr) {
      const err = new Error(
        `네트워크 오류 · ${(netErr && netErr.message) || "서버에 연결할 수 없습니다"}`
      );
      err.status = 0;
      throw err;
    }
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    const rawText = await res.text().catch(() => "");
    if (!res.ok) {
      let detail = "";
      if (ct.includes("json") && rawText) {
        try {
          const parsed = JSON.parse(rawText);
          detail =
            (parsed && (parsed.detail || parsed.message || (parsed.error && parsed.error.message) || parsed.error)) ||
            "";
        } catch (_) {}
      }
      if (!detail && rawText) detail = rawText.replace(/\s+/g, " ").trim().slice(0, 120);
      const err = new Error(
        `HTTP ${res.status}${detail ? ` · ${detail}` : res.statusText ? ` · ${res.statusText}` : ""}`
      );
      err.status = res.status;
      throw err;
    }
    if (ct.includes("json")) {
      let data = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch (_) {
        const err = new Error(`HTTP ${res.status} · JSON 응답 파싱 실패`);
        err.status = res.status;
        throw err;
      }
      const text =
        (data && (data.text || data.transcript || (data.result && data.result.text))) || "";
      return { status: res.status, text: String(text).trim() };
    }
    return { status: res.status, text: rawText.trim() };
  }

  function enqueueTranscription(blob, session) {
    const d = state.dictation;
    d.pendingTranscribes += 1;
    d.transcribeQueue = d.transcribeQueue
      .then(() => transcribeSegment(blob))
      .then((result) => {
        if (session !== d.sessionId) return;
        const text = result && result.text ? result.text : "";
        if (!text) {
          if (!d.finalizing) {
            setSpeechNotice(
              `음성 변환 응답이 비어 있습니다 (HTTP ${(result && result.status) || 200} · 인식된 텍스트 없음). 마이크 입력이나 Whisper 서버 상태를 확인해 주세요.`,
              "warning"
            );
          }
          return;
        }
        if (!d.finalizing) setSpeechNotice("");
        appendFinalTranscript(text);
      })
      .catch((err) => {
        if (session !== d.sessionId) return;
        setSpeechNotice(
          `음성 변환 실패 (${(err && err.message) || "네트워크 오류"}). 녹음은 계속 저장됩니다.`,
          "error"
        );
      })
      .finally(() => {
        d.pendingTranscribes = Math.max(0, d.pendingTranscribes - 1);
      });
  }

  async function startWhisperPipeline() {
    const d = state.dictation;
    const session = d.sessionId;
    try {
      const stream = await acquireMicStream();
      if (session !== d.sessionId || d.status === "idle") {
        releaseMediaStream();
        return;
      }
      d.audioMimeType = pickRecorderMime();
      attachWaveform(stream);
      if (d.status === "recording") startSegment();
    } catch (err) {
      if (session !== d.sessionId) return;
      if (d.pipeline === "speech") return;
      const denied = err && (err.name === "NotAllowedError" || err.name === "SecurityError");
      setSpeechNotice(
        denied
          ? "마이크 권한이 거부되었습니다. 설정 > 브라우저 > 마이크에서 허용해 주세요."
          : "마이크를 시작하지 못했습니다. 다른 앱이 마이크를 쓰고 있는지 확인해 주세요.",
        "error"
      );
      if (d.status === "recording") pauseDictation();
    }
  }

  function decodeAudio(ctx, arrayBuffer) {
    return new Promise((resolve, reject) => {
      const p = ctx.decodeAudioData(arrayBuffer, resolve, reject);
      if (p && typeof p.then === "function") p.then(resolve, reject);
    });
  }

  function encodeWav(samples, sampleRate) {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const writeStr = (off, s) => {
      for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + samples.length * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, samples.length * 2, true);
    let off = 44;
    for (let i = 0; i < samples.length; i += 1, off += 2) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  /** 세그먼트(각각 완전한 파일)를 하나의 재생 가능한 음성(16kHz 모노 WAV)으로 합친다 */
  async function mergeSegmentsToBlob(segments) {
    if (!segments || segments.length === 0) return null;
    if (segments.length === 1) return segments[0];
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return segments[0];
    const targetRate = 16000;
    let ctx;
    try {
      ctx = new Ctx();
      const parts = [];
      let total = 0;
      for (let i = 0; i < segments.length; i += 1) {
        try {
          const buf = await decodeAudio(ctx, await segments[i].arrayBuffer());
          const len = buf.length;
          const mono = new Float32Array(len);
          for (let ch = 0; ch < buf.numberOfChannels; ch += 1) {
            const data = buf.getChannelData(ch);
            for (let j = 0; j < len; j += 1) mono[j] += data[j] / buf.numberOfChannels;
          }
          const ratio = buf.sampleRate / targetRate;
          const outLen = Math.floor(len / ratio);
          const out = new Float32Array(outLen);
          for (let j = 0; j < outLen; j += 1) {
            const pos = j * ratio;
            const idx = Math.floor(pos);
            const frac = pos - idx;
            const a = mono[idx] || 0;
            const b = mono[idx + 1] !== undefined ? mono[idx + 1] : a;
            out[j] = a + (b - a) * frac;
          }
          parts.push(out);
          total += outLen;
        } catch (_) {}
      }
      if (total === 0) return segments[0];
      const merged = new Float32Array(total);
      let offset = 0;
      parts.forEach((p) => {
        merged.set(p, offset);
        offset += p.length;
      });
      return encodeWav(merged, targetRate);
    } catch (_) {
      return segments[0];
    } finally {
      if (ctx && ctx.state !== "closed") ctx.close().catch(() => {});
    }
  }

  async function finishWhisperAndSave(durationSec, transcribeEnabled) {
    const d = state.dictation;
    d.finalizing = true;
    if (transcribeEnabled) {
      setSpeechNotice("남은 음성을 텍스트로 바꾸는 중입니다…");
    }
    await stopCurrentSegment();
    releaseMediaStream();
    closeAudioContext();
    if (transcribeEnabled) {
      await Promise.race([
        d.transcribeQueue,
        new Promise((resolve) => setTimeout(resolve, 20000)),
      ]);
    }
    const segments = d.segments.splice(0);
    d.finalizing = false;
    setSpeechNotice("");
    if (state.prefs.autoSave || el.transcriptInput.value.trim().length > 0 || segments.length > 0) {
      await saveCurrentPadNote(durationSec, mergeSegmentsToBlob(segments));
    }
  }

  /* ---------- Export & Clipboard ---------- */
  function exportNoteText(title, category, meta, body, format) {
    const cleanTitle = (title || "").trim() || "제목 없는 메모";
    const cleanBody = (body || "").trim();
    const formatted =
      format === "md"
        ? `# ${cleanTitle}\n\n- **카테고리**: ${category}\n- **기록 시각**: ${meta}\n\n---\n\n${cleanBody}\n`
        : `[${category}] ${cleanTitle}\n${meta}\n\n${cleanBody}\n`;

    const filename = `${cleanTitle.replace(/[\\/:*?"<>|]/g, "_")}.${format}`;
    const blob = new Blob([formatted], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(formatted).catch(() => {});
    }
  }

  /* ---------- Speech Recognition & Voice Commands ---------- */
  const SpeechRecognitionAPI =
    window.SpeechRecognition || window.webkitSpeechRecognition || null;

  function renderVoiceCommandBar() {
    el.voiceCmdBar.hidden = !state.voiceCommands.enabled;
    const quickBtns = el.voiceCmdBar.querySelectorAll(".voice-cmd-chip[data-voice-action]");
    quickBtns.forEach((btn) => {
      const action = btn.getAttribute("data-voice-action");
      if (state.voiceCommands[action]) {
        btn.textContent = `"${state.voiceCommands[action]}"`;
      }
    });

    el.allCmdsDrawer.innerHTML = "";
    EXTRA_CMD_KEYS.forEach((key) => {
      const phrase = state.voiceCommands[key];
      if (!phrase) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "voice-cmd-chip";
      btn.setAttribute("data-voice-action", key);
      btn.textContent = `"${phrase}"`;
      btn.addEventListener("click", () => executeVoiceAction(key));
      el.allCmdsDrawer.appendChild(btn);
    });
  }

  function insertTextAtPad(addition) {
    const current = el.transcriptInput.value;
    el.transcriptInput.value = current + addition;
    state.dictation.committedText = el.transcriptInput.value;
    updateManualSaveVisibility();
  }

  function executeVoiceAction(action) {
    switch (action) {
      case "newline":
        insertTextAtPad("\n");
        break;
      case "paragraph":
        insertTextAtPad("\n\n");
        break;
      case "period":
        insertTextAtPad(". ");
        break;
      case "comma":
        insertTextAtPad(", ");
        break;
      case "question":
        insertTextAtPad("? ");
        break;
      case "undoLine": {
        const lines = el.transcriptInput.value.split(/\r?\n/);
        lines.pop();
        el.transcriptInput.value = lines.join("\n");
        state.dictation.committedText = el.transcriptInput.value;
        updateManualSaveVisibility();
        break;
      }
      case "clearAll":
        el.transcriptInput.value = "";
        state.dictation.committedText = "";
        state.dictation.interimText = "";
        updateManualSaveVisibility();
        break;
      case "nextCat": {
        const idx = state.categories.indexOf(state.recordCategory);
        const nextIdx = (idx + 1) % state.categories.length;
        state.recordCategory = state.categories[nextIdx];
        renderRecordCategories();
        break;
      }
      case "pause":
        if (state.dictation.status === "recording") pauseDictation();
        break;
      case "resume":
        if (state.dictation.status === "paused") resumeDictation();
        break;
      case "stop":
        if (state.dictation.status !== "idle") {
          state.dictation.skipFinalTranscribe = true;
          stopAndSaveDictation();
        }
        break;
      case "cancel":
        if (state.dictation.status !== "idle") cancelDictation();
        break;
      default:
        break;
    }
  }

  function matchVoiceCommand(transcript) {
    if (!state.voiceCommands.enabled) return null;
    // 끝부분 공백 및 문장부호(.,?!~ 등) 제거
    const cleaned = String(transcript || "").replace(/[\s.,?!~…·。，！？]+$/g, "").trim();
    if (!cleaned) return null;

    // 띄어쓰기를 무시한 비교용 문자열 + 원본 인덱스 매핑
    let compact = "";
    const origIdx = [];
    for (let i = 0; i < cleaned.length; i += 1) {
      const ch = cleaned[i];
      if (!/\s/.test(ch)) {
        compact += ch;
        origIdx.push(i);
      }
    }
    if (!compact) return null;

    const candidates = Object.keys(DEFAULT_VOICE_COMMANDS)
      .filter((k) => k !== "enabled")
      .map((k) => {
        const triggerRaw = (state.voiceCommands[k] || "").trim();
        const compactTrigger = triggerRaw.replace(/[\s.,?!~…·。，！？]+/g, "");
        return { key: k, compactTrigger };
      })
      .filter((c) => c.compactTrigger.length > 0)
      .sort((a, b) => b.compactTrigger.length - a.compactTrigger.length);

    for (let i = 0; i < candidates.length; i += 1) {
      const { key, compactTrigger } = candidates[i];
      if (compact.endsWith(compactTrigger)) {
        const startCompactPos = compact.length - compactTrigger.length;
        const cutOrigPos = startCompactPos === 0 ? 0 : origIdx[startCompactPos];
        const prefix = cleaned
          .slice(0, cutOrigPos)
          .replace(/[\s,·]+$/g, "")
          .trim();
        return { action: key, prefix };
      }
    }
    return null;
  }

  function updateDictationUI() {
    const status = state.dictation.status;
    el.dictationPad.classList.toggle("is-recording", status === "recording");
    el.statusBadge.classList.toggle("is-recording", status === "recording");
    el.statusBadge.classList.toggle("is-paused", status === "paused");

    el.liveWaveform.hidden = status !== "recording";
    el.idleActions.hidden = status !== "idle";
    el.activeActions.hidden = status === "idle";

    if (status === "idle") {
      el.statusText.textContent = "받아쓰기 대기";
    } else if (status === "recording") {
      el.statusText.textContent = "듣고 있습니다";
      el.pauseBtnIcon.textContent = "pause";
      el.pauseBtnLabel.textContent = "일시정지";
    } else {
      el.statusText.textContent = "일시정지됨";
      el.pauseBtnIcon.textContent = "play_arrow";
      el.pauseBtnLabel.textContent = "계속하기";
    }

    el.recordingTimer.textContent = formatDuration(state.dictation.elapsedSec);
    updateManualSaveVisibility();
  }

  function updateManualSaveVisibility() {
    const hasText = el.transcriptInput.value.trim().length > 0;
    el.manualSaveBtn.hidden = !(state.dictation.status === "idle" && hasText);
  }

  function startTimer() {
    stopTimer();
    state.dictation.timerId = setInterval(() => {
      if (state.dictation.status === "recording") {
        state.dictation.elapsedSec += 1;
        el.recordingTimer.textContent = formatDuration(state.dictation.elapsedSec);
      }
    }, 1000);
  }

  function stopTimer() {
    if (state.dictation.timerId) {
      clearInterval(state.dictation.timerId);
      state.dictation.timerId = null;
    }
  }

  function startRecognitionInstance() {
    if (!SpeechRecognitionAPI) {
      el.speechNotice.hidden = false;
      el.speechNotice.textContent =
        "현재 브라우저는 실시간 음성 인식을 지원하지 않습니다. 직접 타이핑하거나 Chrome/Edge에서 사용해 주세요.";
      return;
    }

    el.speechNotice.hidden = true;
    const rec = new SpeechRecognitionAPI();
    rec.lang = "ko-KR";
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const piece = res[0] ? res[0].transcript : "";
        if (res.isFinal) {
          commitFinalPiece(piece);
        } else {
          interim += piece;
        }
      }
      state.dictation.interimText = interim;
      const sep =
        interim &&
        state.dictation.committedText &&
        !/[\s\n]$/.test(state.dictation.committedText)
          ? " "
          : "";
      el.transcriptInput.value = state.dictation.committedText + sep + interim;
      el.transcriptInput.scrollTop = el.transcriptInput.scrollHeight;
    };

    rec.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        el.speechNotice.hidden = false;
        el.speechNotice.textContent =
          "마이크 권한이 거부되었습니다. 브라우저 설정에서 마이크 권한을 허용해 주세요.";
        pauseDictation();
      }
    };

    rec.onend = () => {
      if (state.dictation.recognition !== rec) return;
      if (state.dictation.status !== "recording") return;
      if (IS_IOS) {
        // iOS: onend 안에서 start() 자동 재호출 금지 (권한 재요청·오디오 세션 충돌)
        state.dictation.recognition = null;
        pauseDictation();
        setSpeechNotice("음성 인식이 멈췄습니다. '계속하기'를 눌러 이어서 받아쓰세요.");
        return;
      }
      try {
        rec.start();
      } catch (_) {}
    };

    state.dictation.recognition = rec;
    try {
      rec.start();
    } catch (_) {}
  }

  /** 확정된 문장 한 조각을 메모장에 반영 (음성 명령 포함) */
  function commitFinalPiece(piece, fromQueue) {
    const cmd = matchVoiceCommand(piece);
    if (cmd) {
      if (cmd.prefix) {
        const sep =
          state.dictation.committedText && !/[\s\n]$/.test(state.dictation.committedText)
            ? " "
            : "";
        state.dictation.committedText += sep + cmd.prefix;
        el.transcriptInput.value = state.dictation.committedText;
      }
      // Whisper 큐 내부에서 stop/cancel 호출 시 자기 자신의 Promise 대기를 피하기 위해 다음 틱에 실행
      if (fromQueue && (cmd.action === "stop" || cmd.action === "cancel")) {
        setTimeout(() => executeVoiceAction(cmd.action), 0);
      } else {
        executeVoiceAction(cmd.action);
      }
      return true;
    }
    const trimmed = piece.trim();
    if (trimmed) {
      const sep =
        state.dictation.committedText && !/[\s\n]$/.test(state.dictation.committedText)
          ? " "
          : "";
      state.dictation.committedText += sep + trimmed;
    }
    return false;
  }

  /** Whisper 세그먼트 결과 반영 (녹음 중 직접 고친 내용 유지, 명령어 즉시 실행) */
  function appendFinalTranscript(text) {
    state.dictation.committedText = el.transcriptInput.value;
    const ranCommand = commitFinalPiece(text, true);
    if (!ranCommand) {
      el.transcriptInput.value = state.dictation.committedText;
    }
    el.transcriptInput.scrollTop = el.transcriptInput.scrollHeight;
    updateManualSaveVisibility();
  }

  function stopRecognitionInstance() {
    if (state.dictation.recognition) {
      const rec = state.dictation.recognition;
      state.dictation.recognition = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch (_) {}
    }
  }

  function updateWakeLockBadge() {
    if (!el.wakelockBadge) return;
    const active =
      state.dictation.status === "recording" &&
      Boolean(state.dictation.wakeLockSentinel);
    el.wakelockBadge.hidden = !active;
  }

  async function requestWakeLock() {
    if (!state.prefs.wakeLock) return;
    if (!("wakeLock" in navigator) || typeof navigator.wakeLock.request !== "function") {
      return;
    }
    const existing = state.dictation.wakeLockSentinel;
    if (existing && !existing.released) return;
    state.dictation.wakeLockSentinel = null;
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      if (state.dictation.status !== "recording") {
        sentinel.release().catch(() => {});
        return;
      }
      state.dictation.wakeLockSentinel = sentinel;
      sentinel.addEventListener("release", () => {
        if (state.dictation.wakeLockSentinel === sentinel) {
          state.dictation.wakeLockSentinel = null;
          updateWakeLockBadge();
        }
      });
      updateWakeLockBadge();
    } catch (_) {
      state.dictation.wakeLockSentinel = null;
      updateWakeLockBadge();
    }
  }

  async function releaseWakeLock() {
    const sentinel = state.dictation.wakeLockSentinel;
    state.dictation.wakeLockSentinel = null;
    updateWakeLockBadge();
    if (sentinel) {
      try {
        await sentinel.release();
      } catch (_) {}
    }
  }

  function startDictation() {
    const d = state.dictation;
    if (d.finalizing) {
      showToast(el.saveToast, el.saveToastText, "이전 녹음을 마무리하는 중입니다. 잠시 후 다시 눌러 주세요.");
      return;
    }
    stopAudioPlayback();
    d.sessionId += 1;
    d.segments = [];
    d.transcribeQueue = Promise.resolve();
    d.pendingTranscribes = 0;
    d.skipFinalTranscribe = false;
    d.committedText = el.transcriptInput.value;
    d.interimText = "";
    d.elapsedSec = 0;
    d.status = "recording";
    setSpeechNotice("");
    updateDictationUI();
    startTimer();

    // 단일 파이프라인: SpeechRecognition 과 getUserMedia 를 절대 동시 실행하지 않는다
    if (useWhisper()) {
      d.pipeline = "whisper";
      primeAudioContext();
      startWhisperPipeline();
    } else if (SpeechRecognitionAPI) {
      d.pipeline = "speech";
      startRecognitionInstance();
    } else {
      d.pipeline = "record-only";
      primeAudioContext();
      startWhisperPipeline();
      setSpeechNotice("현재 브라우저는 음성 변환을 지원하지 않아 음성 녹음만 진행합니다.");
    }
    requestWakeLock();
  }

  function pauseDictation() {
    const d = state.dictation;
    d.status = "paused";
    d.committedText = el.transcriptInput.value;
    d.interimText = "";
    if (d.pipeline === "whisper" || d.pipeline === "record-only") {
      stopCurrentSegment(); // 진행 중 조각은 마무리하고 다음 start() 는 하지 않음
      stopWaveform();
    } else {
      stopRecognitionInstance();
    }
    releaseWakeLock();
    updateDictationUI();
  }

  function resumeDictation() {
    const d = state.dictation;
    d.status = "recording";
    d.committedText = el.transcriptInput.value;
    setSpeechNotice("");
    updateDictationUI();
    if (d.pipeline === "whisper" || d.pipeline === "record-only") {
      primeAudioContext();
      startWhisperPipeline(); // 살아 있는 스트림은 재사용 (권한 재요청 없음)
    } else {
      startRecognitionInstance();
    }
    requestWakeLock();
  }

  function cancelDictation() {
    const d = state.dictation;
    const pipeline = d.pipeline;
    d.sessionId += 1; // 대기 중인 변환 결과 버림
    d.status = "idle";
    stopRecognitionInstance();
    if (pipeline === "whisper" || pipeline === "record-only") {
      stopCurrentSegment().then(releaseMediaStream);
      closeAudioContext();
      d.segments = [];
    } else {
      releaseMediaStream();
    }
    d.pipeline = "";
    stopTimer();
    releaseWakeLock();
    d.committedText = "";
    d.interimText = "";
    d.elapsedSec = 0;
    el.transcriptInput.value = "";
    setSpeechNotice("");
    updateDictationUI();
  }

  async function saveCurrentPadNote(durationSec, audioBlobPromise) {
    const body = el.transcriptInput.value.trim();
    const audioBlob = audioBlobPromise ? await audioBlobPromise : null;
    if (!body && !audioBlob) {
      showToast(el.saveToast, el.saveToastText, "저장할 텍스트가 없습니다.");
      return;
    }

    const noteId = "note-" + Date.now();
    let hasAudio = false;
    if (audioBlob && window.BadacheopAudioStore) {
      try {
        await window.BadacheopAudioStore.saveAudio(
          noteId,
          audioBlob,
          audioBlob.type,
          durationSec || 0
        );
        hasAudio = true;
      } catch (_) {}
    }

    const newNote = {
      id: noteId,
      title: deriveTitle(body || "음성 메모"),
      body: body || "(음성 녹음만 저장됨)",
      category: state.recordCategory,
      createdAt: Date.now(),
      durationSec: durationSec || 0,
      hasAudio,
    };

    state.notes.unshift(newNote);
    state.selectedNoteId = newNote.id;
    saveJSON(STORAGE_KEYS.notes, state.notes);

    el.transcriptInput.value = "";
    state.dictation.committedText = "";
    state.dictation.interimText = "";
    updateManualSaveVisibility();
    renderNotesList();
    if (isDesktopViewport()) renderDesktopEditor();
    showToast(
      el.saveToast,
      el.saveToastText,
      hasAudio
        ? "저장됨 · 텍스트와 기기 내 음성 녹음이 저장되었습니다."
        : "저장됨 · 기기 보관함에 안전하게 기록되었습니다."
    );
  }

  function stopAndSaveDictation() {
    const d = state.dictation;
    const duration = d.elapsedSec;
    const pipeline = d.pipeline;
    d.status = "idle";
    d.pipeline = "";
    stopRecognitionInstance();
    stopTimer();
    releaseWakeLock();
    d.elapsedSec = 0;
    setSpeechNotice("");
    updateDictationUI();

    if (pipeline === "whisper" || pipeline === "record-only") {
      finishWhisperAndSave(duration, pipeline === "whisper");
      return;
    }

    releaseMediaStream();
    if (state.prefs.autoSave || el.transcriptInput.value.trim().length > 0) {
      saveCurrentPadNote(duration, null);
    }
  }

  /* ---------- Settings Rendering & Handlers ---------- */
  function renderSettings() {
    el.backupStats.textContent = `저장된 메모 ${state.notes.length}건 · 카테고리 ${state.categories.length}개`;

    el.prefAutosaveToggle.classList.toggle("is-on", state.prefs.autoSave);
    el.prefAutosaveToggle.setAttribute("aria-checked", String(state.prefs.autoSave));

    el.prefWakelockToggle.classList.toggle("is-on", state.prefs.wakeLock);
    el.prefWakelockToggle.setAttribute("aria-checked", String(state.prefs.wakeLock));
    if (el.wakelockDesc && !("wakeLock" in navigator)) {
      el.wakelockDesc.textContent =
        "현재 브라우저는 Screen Wake Lock API를 지원하지 않아 화면 유지가 제한될 수 있습니다.";
    }

    el.prefDarkmodeToggle.classList.toggle("is-on", state.prefs.darkMode);
    el.prefDarkmodeToggle.setAttribute("aria-checked", String(state.prefs.darkMode));

    el.voiceCmdToggle.classList.toggle("is-on", state.voiceCommands.enabled);
    el.voiceCmdToggle.setAttribute("aria-checked", String(state.voiceCommands.enabled));
    el.voiceCmdEditor.hidden = !state.voiceCommands.enabled;

    renderSettingsCategories();
    renderVoiceCmdGroups();
    renderWhisperSettingsUI();
  }

  function renderSettingsCategories() {
    el.catChipList.innerHTML = "";
    state.categories.forEach((cat) => {
      const chip = document.createElement("span");
      chip.className = "chip-removable";

      const label = document.createElement("span");
      label.textContent = cat;
      chip.appendChild(label);

      if (state.categories.length > 1) {
        const rm = document.createElement("button");
        rm.type = "button";
        rm.className = "chip-remove-btn";
        rm.setAttribute("aria-label", `${cat} 카테고리 삭제`);
        rm.innerHTML = '<span class="material-symbols-outlined icon-sm" aria-hidden="true">close</span>';
        rm.addEventListener("click", () => {
          state.categories = state.categories.filter((c) => c !== cat);
          saveJSON(STORAGE_KEYS.categories, state.categories);
          renderSettingsCategories();
          renderRecordCategories();
          renderFilterChips();
        });
        chip.appendChild(rm);
      }
      el.catChipList.appendChild(chip);
    });
  }

  function addCategory(name) {
    const trimmed = String(name || "").trim();
    if (!trimmed) return;
    if (state.categories.indexOf(trimmed) === -1) {
      state.categories.push(trimmed);
      saveJSON(STORAGE_KEYS.categories, state.categories);
      renderSettingsCategories();
      renderRecordCategories();
      renderFilterChips();
      renderSettings();
    }
  }

  function renderVoiceCmdGroups() {
    el.voiceCmdGroups.innerHTML = "";
    VOICE_CMD_META.forEach((grp) => {
      const box = document.createElement("div");
      box.className = "voice-cmd-group";

      const title = document.createElement("span");
      title.className = "label-sm muted";
      title.textContent = grp.group;
      box.appendChild(title);

      const grid = document.createElement("div");
      grid.className = "voice-cmd-grid";

      grp.items.forEach((item) => {
        const row = document.createElement("label");
        row.className = "voice-cmd-item";

        const lbl = document.createElement("span");
        lbl.className = "label-md";
        lbl.textContent = item.label;

        const input = document.createElement("input");
        input.type = "text";
        input.maxLength = 16;
        input.className = "voice-cmd-input";
        input.value = state.voiceCommands[item.key] || DEFAULT_VOICE_COMMANDS[item.key];
        input.addEventListener("change", () => {
          const val = input.value.trim() || DEFAULT_VOICE_COMMANDS[item.key];
          input.value = val;
          state.voiceCommands[item.key] = val;
          saveJSON(STORAGE_KEYS.voiceCommands, state.voiceCommands);
          renderVoiceCommandBar();
          el.voiceCmdSavedMsg.hidden = false;
          clearTimeout(el.voiceCmdSavedMsg._t);
          el.voiceCmdSavedMsg._t = setTimeout(() => {
            el.voiceCmdSavedMsg.hidden = true;
          }, 1800);
        });

        row.appendChild(lbl);
        row.appendChild(input);
        grid.appendChild(row);
      });

      box.appendChild(grid);
      el.voiceCmdGroups.appendChild(box);
    });
  }

  /* ---------- Event Binding ---------- */
  function bindEvents() {
    // Theme toggle
    el.themeToggleBtn.addEventListener("click", () => {
      state.prefs.darkMode = !state.prefs.darkMode;
      saveJSON(STORAGE_KEYS.prefs, state.prefs);
      applyTheme();
      if (state.view === "settings") renderSettings();
    });

    // View switches
    function navigateHomeFromHeader() {
      if (state.view === "detail") {
        closeNoteModal(false);
        return;
      }
      if (state.view !== "home") {
        switchView("home");
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }

    if (el.brandHomeBtn) {
      el.brandHomeBtn.addEventListener("click", navigateHomeFromHeader);
    }
    if (el.headerBackHomeBtn) {
      el.headerBackHomeBtn.addEventListener("click", navigateHomeFromHeader);
    }
    el.navHomeBtn.addEventListener("click", () => switchView("home"));
    el.navSettingsBtn.addEventListener("click", () => switchView("settings"));
    el.desktopSettingsBtn.addEventListener("click", () => switchView("settings"));
    el.settingsBackBtn.addEventListener("click", () => switchView("home"));
    el.padCatSettingsLink.addEventListener("click", () => switchView("settings"));

    // Search
    el.toggleSearchBtn.addEventListener("click", () => {
      const opening = el.mobileSearchContainer.hidden;
      el.mobileSearchContainer.hidden = !opening;
      el.toggleSearchBtn.setAttribute("aria-expanded", String(opening));
      if (opening) el.mobileSearchInput.focus();
    });

    function syncSearch(val) {
      state.searchQuery = val;
      if (el.mobileSearchInput.value !== val) el.mobileSearchInput.value = val;
      if (el.desktopSearchInput.value !== val) el.desktopSearchInput.value = val;
      renderNotesList();
    }

    el.mobileSearchInput.addEventListener("input", (e) => syncSearch(e.target.value));
    el.desktopSearchInput.addEventListener("input", (e) => syncSearch(e.target.value));
    el.mobileSearchForm.addEventListener("submit", (e) => {
      e.preventDefault();
      syncSearch(el.mobileSearchInput.value);
    });
    el.desktopSearchForm.addEventListener("submit", (e) => {
      e.preventDefault();
      syncSearch(el.desktopSearchInput.value);
    });

    // Dictation pad
    el.transcriptInput.addEventListener("input", () => {
      state.dictation.committedText = el.transcriptInput.value;
      updateManualSaveVisibility();
    });

    el.startDictationBtn.addEventListener("click", startDictation);
    el.pauseDictationBtn.addEventListener("click", () => {
      if (state.dictation.status === "recording") pauseDictation();
      else if (state.dictation.status === "paused") resumeDictation();
    });
    el.cancelDictationBtn.addEventListener("click", cancelDictation);
    el.stopSaveBtn.addEventListener("click", stopAndSaveDictation);
    el.manualSaveBtn.addEventListener("click", () => saveCurrentPadNote(0));

    // Voice command quick chips & drawer
    el.voiceCmdBar.querySelectorAll(".voice-cmd-chip[data-voice-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        executeVoiceAction(btn.getAttribute("data-voice-action"));
      });
    });

    el.toggleAllCmdsBtn.addEventListener("click", () => {
      const opening = el.allCmdsDrawer.hidden;
      el.allCmdsDrawer.hidden = !opening;
      el.toggleAllCmdsBtn.setAttribute("aria-expanded", String(opening));
      el.toggleAllCmdsBtn.textContent = opening ? "접기" : "전체 (12)";
    });

    // Desktop editor events
    el.editorTitle.addEventListener("input", () => setDesktopEditorDirty(true));
    el.editorBody.addEventListener("input", () => {
      el.editorCharCount.textContent = `${el.editorBody.value.length}자`;
      setDesktopEditorDirty(true);
    });

    el.saveEditorBtn.addEventListener("click", () => {
      const note = state.notes.find((n) => n.id === state.selectedNoteId);
      if (!note) return;
      note.title = el.editorTitle.value.trim() || deriveTitle(el.editorBody.value);
      note.body = el.editorBody.value;
      saveJSON(STORAGE_KEYS.notes, state.notes);
      setDesktopEditorDirty(false);
      renderNotesList();
      showToast(el.editorToast, el.editorToastText, "수정 내용이 기기에 저장되었습니다.");
    });

    el.copyEditorBtn.addEventListener("click", () => {
      const text = `${el.editorTitle.value.trim()}\n\n${el.editorBody.value.trim()}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
      el.copyEditorLabel.textContent = "복사 완료";
      setTimeout(() => {
        el.copyEditorLabel.textContent = "복사";
      }, 1600);
    });

    el.exportTxtEditorBtn.addEventListener("click", () => {
      exportNoteText(
        el.editorTitle.value,
        el.editorCategory.textContent,
        el.editorMeta.textContent,
        el.editorBody.value,
        "txt"
      );
      showToast(el.editorToast, el.editorToastText, "TXT 파일로 내보냈습니다.");
    });

    el.exportMdEditorBtn.addEventListener("click", () => {
      exportNoteText(
        el.editorTitle.value,
        el.editorCategory.textContent,
        el.editorMeta.textContent,
        el.editorBody.value,
        "md"
      );
      showToast(el.editorToast, el.editorToastText, "마크다운(.md) 파일로 내보냈습니다.");
    });

    el.deleteEditorBtn.addEventListener("click", () => {
      el.editorDeleteConfirm.hidden = false;
    });
    el.editorDeleteCancelBtn.addEventListener("click", () => {
      el.editorDeleteConfirm.hidden = true;
    });
    el.editorDeleteConfirmBtn.addEventListener("click", () => {
      const deletedId = state.selectedNoteId;
      stopAudioPlayback();
      if (window.BadacheopAudioStore && deletedId) {
        window.BadacheopAudioStore.deleteAudio(deletedId);
      }
      state.notes = state.notes.filter((n) => n.id !== deletedId);
      state.selectedNoteId = state.notes[0] ? state.notes[0].id : null;
      saveJSON(STORAGE_KEYS.notes, state.notes);
      renderNotesList();
      renderDesktopEditor();
    });

    if (el.editorAudioPlayBtn) {
      el.editorAudioPlayBtn.addEventListener("click", () => {
        toggleAudioPlayback(
          state.selectedNoteId,
          el.editorAudioPlayIcon,
          el.editorAudioPlayLabel,
          el.editorAudioTime,
          el.editorAudioProgress
        );
      });
    }

    if (el.modalAudioPlayBtn) {
      el.modalAudioPlayBtn.addEventListener("click", () => {
        toggleAudioPlayback(
          state.modalNoteId,
          el.modalAudioPlayIcon,
          el.modalAudioPlayLabel,
          el.modalAudioTime,
          el.modalAudioProgress
        );
      });
    }

    // Dedicated detail view events + Android/Browser back (popstate)
    if (el.detailBackHomeBtn) {
      el.detailBackHomeBtn.addEventListener("click", () => closeNoteModal(false));
    }
    window.addEventListener("popstate", (e) => {
      const st = e.state;
      if (st && st.view === "detail" && st.noteId) {
        const exists = state.notes.some((n) => n.id === st.noteId);
        if (exists) {
          openNoteModal(st.noteId, true);
          return;
        }
      }
      if (state.view === "detail") {
        closeNoteModal(true);
      }
    });
    el.modalBodyInput.addEventListener("input", () => {
      el.modalCharCount.textContent = `${el.modalBodyInput.value.length}자`;
      autoResizeDetailBody();
    });

    el.saveNoteEditBtn.addEventListener("click", () => {
      const note = state.notes.find((n) => n.id === state.modalNoteId);
      if (!note) return;
      note.title = el.modalTitleInput.value.trim() || deriveTitle(el.modalBodyInput.value);
      note.body = el.modalBodyInput.value;
      note.category = state.modalCategoryDraft || note.category;
      saveJSON(STORAGE_KEYS.notes, state.notes);
      renderNotesList();
      renderDesktopEditor();
      showToast(el.modalToast, el.modalToastText, "수정 내용이 기기에 저장되었습니다.");
    });

    el.copyTranscriptBtn.addEventListener("click", () => {
      const text = `${el.modalTitleInput.value.trim()}\n\n${el.modalBodyInput.value.trim()}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
      el.copyModalLabel.textContent = "복사 완료";
      setTimeout(() => {
        el.copyModalLabel.textContent = "텍스트 복사";
      }, 1600);
    });

    el.modalExportTxtBtn.addEventListener("click", () => {
      exportNoteText(
        el.modalTitleInput.value,
        state.modalCategoryDraft,
        el.modalMeta.textContent,
        el.modalBodyInput.value,
        "txt"
      );
      showToast(el.modalToast, el.modalToastText, "TXT 파일로 내보냈습니다.");
    });

    el.modalExportMdBtn.addEventListener("click", () => {
      exportNoteText(
        el.modalTitleInput.value,
        state.modalCategoryDraft,
        el.modalMeta.textContent,
        el.modalBodyInput.value,
        "md"
      );
      showToast(el.modalToast, el.modalToastText, "마크다운(.md) 파일로 내보냈습니다.");
    });

    el.deleteNoteBtn.addEventListener("click", () => {
      el.modalDeleteConfirm.hidden = false;
    });
    el.modalDeleteCancelBtn.addEventListener("click", () => {
      el.modalDeleteConfirm.hidden = true;
    });
    el.modalDeleteConfirmBtn.addEventListener("click", () => {
      const deletedId = state.modalNoteId;
      stopAudioPlayback();
      if (window.BadacheopAudioStore && deletedId) {
        window.BadacheopAudioStore.deleteAudio(deletedId);
      }
      state.notes = state.notes.filter((n) => n.id !== deletedId);
      if (state.selectedNoteId === deletedId) {
        state.selectedNoteId = state.notes[0] ? state.notes[0].id : null;
      }
      saveJSON(STORAGE_KEYS.notes, state.notes);
      closeNoteModal();
      renderNotesList();
      renderDesktopEditor();
    });

    // Settings events
    if (el.whisperEndpointForm) {
      el.whisperEndpointForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const raw = (el.whisperEndpointInput.value || "").trim();
        try {
          if (raw) {
            localStorage.setItem(STORAGE_KEYS.whisperEndpoint, raw);
          } else {
            localStorage.removeItem(STORAGE_KEYS.whisperEndpoint);
          }
        } catch (_) {}
        sttConfig.whisperEndpoint = resolveEffectiveWhisperEndpoint();
        renderWhisperSettingsUI();
      });
    }

    el.addCatForm.addEventListener("submit", (e) => {
      e.preventDefault();
      addCategory(el.newCatInput.value);
      el.newCatInput.value = "";
    });

    document.querySelectorAll(".btn-suggest[data-suggest]").forEach((btn) => {
      btn.addEventListener("click", () => {
        addCategory(btn.getAttribute("data-suggest"));
      });
    });

    el.resetCatsBtn.addEventListener("click", () => {
      state.categories = DEFAULT_CATEGORIES.slice();
      saveJSON(STORAGE_KEYS.categories, state.categories);
      renderSettingsCategories();
      renderRecordCategories();
      renderFilterChips();
      renderSettings();
    });

    el.prefAutosaveToggle.addEventListener("click", () => {
      state.prefs.autoSave = !state.prefs.autoSave;
      saveJSON(STORAGE_KEYS.prefs, state.prefs);
      renderSettings();
    });

    el.prefWakelockToggle.addEventListener("click", () => {
      state.prefs.wakeLock = !state.prefs.wakeLock;
      saveJSON(STORAGE_KEYS.prefs, state.prefs);
      if (state.prefs.wakeLock && state.dictation.status === "recording") {
        requestWakeLock();
      } else if (!state.prefs.wakeLock) {
        releaseWakeLock();
      }
      renderSettings();
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      const d = state.dictation;
      if (d.status !== "recording") return;
      // iOS 가 백그라운드에서 마이크를 끊었으면 일시정지 후 안내 (자동 권한 재요청 안 함)
      if (
        (d.pipeline === "whisper" || d.pipeline === "record-only") &&
        d.mediaStream &&
        !isStreamLive(d.mediaStream)
      ) {
        pauseDictation();
        setSpeechNotice("다른 앱으로 전환되어 마이크가 멈췄습니다. '계속하기'를 눌러 이어서 녹음하세요.");
        return;
      }
      if (d.audioCtx && d.audioCtx.state !== "running") {
        d.audioCtx.resume().catch(() => {});
      }
      requestWakeLock();
    });

    el.prefDarkmodeToggle.addEventListener("click", () => {
      state.prefs.darkMode = !state.prefs.darkMode;
      saveJSON(STORAGE_KEYS.prefs, state.prefs);
      applyTheme();
      renderSettings();
    });

    el.voiceCmdToggle.addEventListener("click", () => {
      state.voiceCommands.enabled = !state.voiceCommands.enabled;
      saveJSON(STORAGE_KEYS.voiceCommands, state.voiceCommands);
      renderVoiceCommandBar();
      renderSettings();
    });

    el.resetVoiceCmdsBtn.addEventListener("click", () => {
      const wasEnabled = state.voiceCommands.enabled;
      state.voiceCommands = Object.assign({}, DEFAULT_VOICE_COMMANDS, { enabled: wasEnabled });
      saveJSON(STORAGE_KEYS.voiceCommands, state.voiceCommands);
      renderVoiceCommandBar();
      renderVoiceCmdGroups();
    });

    // Backup export / import
    el.exportBackupBtn.addEventListener("click", () => {
      const payload = {
        app: "받아첩",
        exportedAt: new Date().toISOString(),
        notes: state.notes,
        categories: state.categories,
        voiceCommands: state.voiceCommands,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `badacheop-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(el.backupToast, el.backupToastText, "백업 파일(.json)을 내려받았습니다.");
    });

    el.importBackupInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result || "{}"));
          if (Array.isArray(data.notes)) {
            state.notes = data.notes;
            state.selectedNoteId = state.notes[0] ? state.notes[0].id : null;
            saveJSON(STORAGE_KEYS.notes, state.notes);
          }
          if (Array.isArray(data.categories) && data.categories.length > 0) {
            state.categories = data.categories;
            saveJSON(STORAGE_KEYS.categories, state.categories);
          }
          renderRecordCategories();
          renderFilterChips();
          renderNotesList();
          renderDesktopEditor();
          renderSettings();
          showToast(el.backupToast, el.backupToastText, "백업 데이터를 복원했습니다.");
        } catch (_) {
          showToast(el.backupToast, el.backupToastText, "올바른 백업 JSON 파일이 아닙니다.");
        }
      };
      reader.readAsText(file, "UTF-8");
      e.target.value = "";
    });

    // PWA install guide / prompt
    if (el.localResetPromptBtn) {
      el.localResetPromptBtn.addEventListener("click", () => {
        el.localResetConfirm.hidden = false;
      });
    }
    if (el.localResetCancelBtn) {
      el.localResetCancelBtn.addEventListener("click", () => {
        el.localResetConfirm.hidden = true;
      });
    }
    if (el.localResetConfirmBtn) {
      el.localResetConfirmBtn.addEventListener("click", async () => {
        stopAudioPlayback();
        if (window.BadacheopAudioStore && typeof window.BadacheopAudioStore.clearAllAudio === "function") {
          try {
            await window.BadacheopAudioStore.clearAllAudio();
          } catch (_) {}
        }
        try {
          Object.keys(STORAGE_KEYS).forEach((k) => {
            localStorage.removeItem(STORAGE_KEYS[k]);
          });
        } catch (_) {}

        state.notes = [];
        saveJSON(STORAGE_KEYS.notes, []);
        state.categories = DEFAULT_CATEGORIES.slice();
        state.recordCategory = state.categories[0] || "아이디어";
        state.filterCategory = "전체";
        state.searchQuery = "";
        state.selectedNoteId = null;
        state.modalNoteId = null;
        state.voiceCommands = Object.assign({}, DEFAULT_VOICE_COMMANDS);
        state.prefs = { autoSave: true, wakeLock: true, darkMode: false };
        sttConfig.whisperEndpoint = resolveEffectiveWhisperEndpoint();

        el.transcriptInput.value = "";
        if (el.mobileSearchInput) el.mobileSearchInput.value = "";
        if (el.desktopSearchInput) el.desktopSearchInput.value = "";

        applyTheme();
        renderRecordCategories();
        renderFilterChips();
        renderVoiceCommandBar();
        renderNotesList();
        renderDesktopEditor();
        renderSettings();

        el.localResetConfirm.hidden = true;
        showToast(
          el.localResetToast,
          el.localResetToastText,
          "이 기기의 모든 데이터가 초기화되었습니다."
        );
      });
    }

    el.pwaInstallBtn.addEventListener("click", async () => {
      if (state.deferredInstallPrompt) {
        state.deferredInstallPrompt.prompt();
        await state.deferredInstallPrompt.userChoice;
        state.deferredInstallPrompt = null;
        return;
      }
      el.pwaInstallGuide.hidden = !el.pwaInstallGuide.hidden;
    });

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      el.pwaInstallBtn.querySelector("span:last-child").textContent = "홈 화면에 바로 설치";
    });

    // PWA update banner: waiting 워커가 있으면 SKIP_WAITING 전송 → controllerchange 시 1회만 리로드
    el.pwaUpdateReloadBtn.addEventListener("click", () => {
      try {
        sessionStorage.setItem("badacheop_update_complete_pending", "1");
      } catch (_) {}
      el.pwaUpdateBanner.hidden = true;
      const waiting = state.swWaiting;
      if (waiting) {
        waiting.postMessage({ type: "SKIP_WAITING" });
      } else {
        window.location.reload();
      }
    });
    el.pwaUpdateDismissBtn.addEventListener("click", () => {
      el.pwaUpdateBanner.hidden = true;
    });

    if (el.updateCompleteOkBtn) {
      el.updateCompleteOkBtn.addEventListener("click", () => {
        el.updateCompleteModal.hidden = true;
      });
      el.updateCompleteModal.addEventListener("click", (e) => {
        if (e.target === el.updateCompleteModal) {
          el.updateCompleteModal.hidden = true;
        }
      });
    }

    window.addEventListener("online", updateNetworkBadge);
    window.addEventListener("offline", updateNetworkBadge);
  }

  /* ---------- Service Worker & Live Update Detection ---------- */
  async function fetchBuildVersion() {
    try {
      const res = await fetch(`./version.json?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const v = await res.json();
        if (v && v.build) return String(v.build);
      }
    } catch (_) {}
    return "1";
  }

  async function registerServiceWorker() {
    let currentBuild = await fetchBuildVersion();
    try {
      if (sessionStorage.getItem("badacheop_update_complete_pending") === "1") {
        sessionStorage.removeItem("badacheop_update_complete_pending");
        if (el.updateCompleteModal) {
          if (el.updateCompleteVersion) {
            el.updateCompleteVersion.textContent = `빌드 ${currentBuild}`;
          }
          el.updateCompleteModal.hidden = false;
        }
      }
    } catch (_) {}

    if (!("serviceWorker" in navigator)) return;

    const isLocalDev =
      location.hostname === "127.0.0.1" || location.hostname === "localhost";
    let swReg = null;
    let bannerShown = false;
    let refreshing = false;
    const watchedRegs = new WeakSet();
    const watchedWorkers = new WeakSet();

    function showUpdateBanner(waitingWorker) {
      if (waitingWorker) state.swWaiting = waitingWorker;
      if (bannerShown) return;
      bannerShown = true;
      el.pwaUpdateBanner.hidden = false;
    }

    function showUpdateBannerIfWaiting(waitingWorker) {
      if (!navigator.serviceWorker.controller || !waitingWorker) return;
      showUpdateBanner(waitingWorker);
    }

    function watchInstallingWorker(reg, worker) {
      if (!worker || watchedWorkers.has(worker)) return;
      watchedWorkers.add(worker);
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed") {
          showUpdateBannerIfWaiting(reg.waiting || worker);
        }
      });
    }

    function attachWaitingListener(reg) {
      if (!reg) return;
      if (reg.waiting) {
        showUpdateBannerIfWaiting(reg.waiting);
      }
      if (reg.installing) {
        watchInstallingWorker(reg, reg.installing);
      }
      if (watchedRegs.has(reg)) return;
      watchedRegs.add(reg);
      reg.addEventListener("updatefound", () => {
        watchInstallingWorker(reg, reg.installing);
      });
    }

    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    async function checkForUpdates() {
      if (!swReg) return;
      try {
        const nextBuild = await fetchBuildVersion();
        if (Number(nextBuild) > Number(currentBuild) || nextBuild !== currentBuild) {
          const buildIncreased = Number(nextBuild) > Number(currentBuild);
          currentBuild = nextBuild;
          swReg = await navigator.serviceWorker.register(
            `./sw.js?build=${encodeURIComponent(currentBuild)}`
          );
          attachWaitingListener(swReg);
          if (isLocalDev && buildIncreased) {
            showUpdateBanner(swReg.waiting || null);
          }
        } else {
          await swReg.update();
        }
        if (swReg.waiting) {
          showUpdateBannerIfWaiting(swReg.waiting);
        }
      } catch (_) {}
    }

    try {
      swReg = await navigator.serviceWorker.register(
        `./sw.js?build=${encodeURIComponent(currentBuild)}`
      );
      attachWaitingListener(swReg);
    } catch (_) {}

    // 로컬(serve.ps1)은 3초마다 version.json 확인, 배포는 30초 + 포커스/복귀 시 확인
    setInterval(checkForUpdates, isLocalDev ? 3000 : 30000);
    window.addEventListener("focus", checkForUpdates);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") checkForUpdates();
    });
  }

  /* ---------- Mobile Pinch / Gesture Zoom Guard (iOS Safari) ---------- */
  function setupTouchZoomGuard() {
    ["gesturestart", "gesturechange", "gestureend"].forEach((evt) => {
      document.addEventListener(evt, (e) => e.preventDefault(), { passive: false });
    });
    document.addEventListener(
      "touchmove",
      (e) => {
        if (e.touches && e.touches.length > 1) {
          e.preventDefault();
        }
      },
      { passive: false }
    );
  }

  function renderCloudSyncUI(snap) {
    if (!snap || !el.cloudConnBadge) return;
    const connected = Boolean(snap.signedIn);
    el.cloudConnBadge.textContent = connected ? "연결됨" : "미연결";
    el.cloudConnBadge.classList.toggle("is-connected", connected);

    if (navigator.onLine && el.syncBadgeText) {
      el.syncBadgeText.textContent = connected ? "클라우드 연결" : "로컬 저장";
    }

    if (!snap.configured || !snap.enabled || !snap.showGoogleLogin) {
      el.cloudSignedOut.hidden = true;
      el.cloudSignedIn.hidden = true;
      el.cloudNotConfigured.hidden = false;
      el.cloudNotConfigured.textContent = snap.configured
        ? "Google 로그인이 꺼져 있습니다."
        : "클라우드가 아직 설정되지 않았습니다. Vercel에 SUPABASE_URL(https://…supabase.co)·ANON_KEY를 넣고 Redeploy 해 주세요.";
      return;
    }

    el.cloudNotConfigured.hidden = true;
    el.cloudSignedOut.hidden = connected;
    el.cloudSignedIn.hidden = !connected;

    if (el.cloudLoginNote && snap.loginMessage) {
      el.cloudLoginNote.textContent = snap.loginMessage;
    }

    if (connected) {
      el.cloudUserEmail.textContent = snap.user?.email || "로그인됨";
      el.cloudWithdrawConfirm.hidden = true;
    }

    const msg = snap.syncError || snap.syncStatus;
    if (msg) {
      el.cloudSyncMsg.textContent = msg;
      el.cloudSyncMsg.classList.toggle("error-text", Boolean(snap.syncError));
      el.cloudSyncMsg.hidden = false;
    } else {
      el.cloudSyncMsg.hidden = true;
    }
  }

  async function initCloudSync() {
    if (!window.BadacheopCloudSync) return;
    const snap = await window.BadacheopCloudSync.init();
    renderCloudSyncUI(snap);

    if (el.cloudGoogleLoginBtn) {
      el.cloudGoogleLoginBtn.addEventListener("click", () => {
        window.BadacheopCloudSync.startGoogleLogin();
      });
    }

    if (el.cloudLogoutBtn) {
      el.cloudLogoutBtn.addEventListener("click", async () => {
        const next = await window.BadacheopCloudSync.logout();
        renderCloudSyncUI(next);
      });
    }

    if (el.cloudUploadBtn) {
      el.cloudUploadBtn.addEventListener("click", async () => {
        try {
          const next = await window.BadacheopCloudSync.uploadPayload({
            notes: state.notes,
            categories: state.categories,
            voiceCommands: state.voiceCommands,
          });
          renderCloudSyncUI(next);
        } catch (err) {
          el.cloudSyncMsg.textContent = err instanceof Error ? err.message : String(err);
          el.cloudSyncMsg.classList.add("error-text");
          el.cloudSyncMsg.hidden = false;
        }
      });
    }

    if (el.cloudDownloadBtn) {
      el.cloudDownloadBtn.addEventListener("click", async () => {
        try {
          const payload = await window.BadacheopCloudSync.downloadPayload();
          if (payload && typeof payload === "object") {
            if (Array.isArray(payload.notes)) {
              state.notes = payload.notes;
              state.selectedNoteId = state.notes[0] ? state.notes[0].id : null;
              saveJSON(STORAGE_KEYS.notes, state.notes);
            }
            if (Array.isArray(payload.categories) && payload.categories.length > 0) {
              state.categories = payload.categories;
              saveJSON(STORAGE_KEYS.categories, state.categories);
            }
            renderRecordCategories();
            renderFilterChips();
            renderNotesList();
            renderDesktopEditor();
            renderSettings();
          }
          renderCloudSyncUI(window.BadacheopCloudSync.getSnapshot());
        } catch (err) {
          el.cloudSyncMsg.textContent = err instanceof Error ? err.message : String(err);
          el.cloudSyncMsg.classList.add("error-text");
          el.cloudSyncMsg.hidden = false;
        }
      });
    }

    if (el.cloudWithdrawPromptBtn) {
      el.cloudWithdrawPromptBtn.addEventListener("click", () => {
        el.cloudWithdrawConfirm.hidden = false;
      });
      el.cloudWithdrawCancelBtn.addEventListener("click", () => {
        el.cloudWithdrawConfirm.hidden = true;
      });
      el.cloudWithdrawConfirmBtn.addEventListener("click", async () => {
        try {
          const next = await window.BadacheopCloudSync.withdrawAccount();
          renderCloudSyncUI(next);
        } catch (err) {
          el.cloudSyncMsg.textContent = err instanceof Error ? err.message : String(err);
          el.cloudSyncMsg.classList.add("error-text");
          el.cloudSyncMsg.hidden = false;
        }
      });
    }
  }

  /* ---------- Init ---------- */
  function initApp() {
    setupTouchZoomGuard();
    applyTheme();
    updateNetworkBadge();
    detectAndShowBrowserBanner();
    renderRecordCategories();
    renderFilterChips();
    renderVoiceCommandBar();
    updateDictationUI();
    renderNotesList();
    renderDesktopEditor();
    bindEvents();
    registerServiceWorker();
    initCloudSync();
    loadSttConfig();
  }

  initApp();
})();
