(function () {
  "use strict";

  const STORAGE_KEYS = {
    notes: "badacheop_notes_v1",
    deletedNoteIds: "badacheop_deleted_note_ids_v1",
    deletedReplacementIds: "badacheop_deleted_replacement_ids_v1",
    deletedCustomCommandIds: "badacheop_deleted_custom_command_ids_v1",
    deletedCategories: "badacheop_deleted_categories_v1",
    categoriesResetAt: "badacheop_categories_reset_at_v1",
    categories: "badacheop_categories",
    voiceCommands: "badacheop_voice_commands",
    customCommands: "badacheop_custom_commands",
    prefs: "badacheop_prefs_v1",
  };

  const ENV_GUIDE_SEEN_KEY = "badacheop_env_guide_seen";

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
    const base = Object.assign({}, DEFAULT_VOICE_COMMANDS, { updatedAt: 0 });
    const parsed = loadJSON(STORAGE_KEYS.voiceCommands, null);
    if (parsed && typeof parsed === "object") {
      Object.keys(DEFAULT_VOICE_COMMANDS).forEach((k) => {
        if (k === "enabled") {
          base.enabled = parsed.enabled !== false;
        } else {
          base[k] = String(parsed[k] || "").trim() || DEFAULT_VOICE_COMMANDS[k];
        }
      });
      base.updatedAt = Number(parsed.updatedAt || 0) || 0;
    }
    return base;
  }

  function loadPrefs() {
    const parsed = loadJSON(STORAGE_KEYS.prefs, null);
    return {
      autoSave: parsed && typeof parsed.autoSave === "boolean" ? parsed.autoSave : false,
      wakeLock: parsed && typeof parsed.wakeLock === "boolean" ? parsed.wakeLock : true,
      darkMode: parsed && typeof parsed.darkMode === "boolean" ? parsed.darkMode : false,
      updatedAt: parsed ? Number(parsed.updatedAt || 0) || 0 : 0,
    };
  }

  function loadNotes() {
    const parsed = loadJSON(STORAGE_KEYS.notes, null);
    if (Array.isArray(parsed)) return parsed;
    return [];
  }

  function loadCustomCommands() {
    const parsed = loadJSON(STORAGE_KEYS.customCommands, null);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.trigger === "string" && typeof item.output === "string")
      .map((item) => ({
        id: String(item.id || "ccmd-" + Math.random().toString(36).slice(2, 8)),
        trigger: item.trigger.trim(),
        output: item.output,
        updatedAt: Number(item.updatedAt || 0) || 0,
      }))
      .filter((item) => item.trigger.length > 0 && item.output.length > 0);
  }

  /* ---------- App State ---------- */
  const state = {
    view: "home",
    notes: loadNotes(),
    categories: loadCategories(),
    voiceCommands: loadVoiceCommands(),
    customCommands: loadCustomCommands(),
    prefs: loadPrefs(),
    replacements: window.BadacheopTextCorrector ? window.BadacheopTextCorrector.loadReplacements() : [],
    deletedNoteIds: loadJSON(STORAGE_KEYS.deletedNoteIds, []),
    deletedReplacementIds: loadJSON(STORAGE_KEYS.deletedReplacementIds, []),
    deletedCustomCommandIds: loadJSON(STORAGE_KEYS.deletedCustomCommandIds, []),
    deletedCategories: loadJSON(STORAGE_KEYS.deletedCategories, []),
    categoriesResetAt: Number(loadJSON(STORAGE_KEYS.categoriesResetAt, 0)) || 0,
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
    },
    deferredInstallPrompt: null,
    pendingSaveDurationSec: 0,
    saveModalCategoryDraft: "",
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
    desktopGuideBtn: document.getElementById("desktop-guide-btn"),
    desktopSettingsBtn: document.getElementById("desktop-settings-btn"),
    settingsBackBtn: document.getElementById("settings-back-btn"),
    guideBackBtn: document.getElementById("guide-back-btn"),

    viewHome: document.getElementById("view-home"),
    viewSettings: document.getElementById("view-settings"),
    viewGuide: document.getElementById("view-guide"),
    viewDetail: document.getElementById("view-detail"),
    bottomNav: document.getElementById("bottom-nav"),
    navHomeBtn: document.getElementById("nav-home-btn"),
    navGuideBtn: document.getElementById("nav-guide-btn"),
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
    padAutosaveToggle: document.getElementById("pad-autosave-toggle"),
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

    // Dedicated Detail View
    detailBackHomeBtn: document.getElementById("detail-back-home-btn"),
    detailToListBtn: document.getElementById("detail-to-list-btn"),
    detailSelectedCat: document.getElementById("detail-selected-cat"),
    modalMeta: document.getElementById("modal-meta"),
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
    customCmdSection: document.getElementById("custom-voice-commands-section"),
    customCmdAddForm: document.getElementById("custom-cmd-add-form"),
    customCmdTriggerInput: document.getElementById("custom-cmd-trigger-input"),
    customCmdOutputInput: document.getElementById("custom-cmd-output-input"),
    customCmdList: document.getElementById("custom-cmd-list"),
    customCmdSavedMsg: document.getElementById("custom-cmd-saved-msg"),
    settingsOpenGuideBtn: document.getElementById("settings-open-guide-btn"),
    replacementAddForm: document.getElementById("replacement-add-form"),
    replacementFromInput: document.getElementById("replacement-from-input"),
    replacementToInput: document.getElementById("replacement-to-input"),
    replacementList: document.getElementById("replacement-list"),
    pwaInstallBtn: document.getElementById("pwa-install-btn"),
    pwaInstallGuide: document.getElementById("pwa-install-guide"),
    localResetPromptBtn: document.getElementById("local-reset-prompt-btn"),
    localResetConfirm: document.getElementById("local-reset-confirm"),
    localResetCancelBtn: document.getElementById("local-reset-cancel-btn"),
    localResetConfirmBtn: document.getElementById("local-reset-confirm-btn"),
    localResetToast: document.getElementById("local-reset-toast"),
    localResetToastText: document.getElementById("local-reset-toast-text"),

    // Browser Environment Banner
    browserEnvBanner: document.getElementById("browser-env-banner"),
    browserEnvMsg: document.getElementById("browser-env-msg"),
    browserEnvActionBtn: document.getElementById("browser-env-action-btn"),
    browserEnvDismissBtn: document.getElementById("browser-env-dismiss-btn"),

    // Device Environment Guide Modal
    envGuideBtn: document.getElementById("env-guide-btn"),
    envGuideModal: document.getElementById("env-guide-modal"),
    envGuideCloseBtn: document.getElementById("env-guide-close-btn"),
    envGuideOkBtn: document.getElementById("env-guide-ok-btn"),
    envGuideDeviceLabel: document.getElementById("env-guide-device-label"),
    envGuideStatusBox: document.getElementById("env-guide-status-box"),
    envGuideStatusPill: document.getElementById("env-guide-status-pill"),
    envGuidePrimaryMsg: document.getElementById("env-guide-primary-msg"),
    envGuideActionBtn: document.getElementById("env-guide-action-btn"),
    autosaveNoticeModal: document.getElementById("autosave-notice-modal"),
    autosaveNoticeOkBtn: document.getElementById("autosave-notice-ok-btn"),

    // App Share Modal (QR Code & Public Link)
    appShareOpenBtn: document.getElementById("app-share-open-btn"),
    appShareModal: document.getElementById("app-share-modal"),
    appShareCloseBtn: document.getElementById("app-share-close-btn"),
    appShareOkBtn: document.getElementById("app-share-ok-btn"),
    appShareQrImg: document.getElementById("app-share-qr-img"),
    appShareLinkBtn: document.getElementById("app-share-link-btn"),
    appShareHostLabel: document.getElementById("app-share-host-label"),
    appShareStatus: document.getElementById("app-share-status"),
    appShareStatusText: document.getElementById("app-share-status-text"),

    // Save Title & Category Modal
    saveNoteModal: document.getElementById("save-note-modal"),
    saveNoteForm: document.getElementById("save-note-form"),
    saveNoteTitleInput: document.getElementById("save-note-title-input"),
    saveNoteCatGroup: document.getElementById("save-note-cat-group"),
    saveNoteCancelBtn: document.getElementById("save-note-cancel-btn"),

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

  function getBrowserEnvInfo() {
    const ua = navigator.userAgent || "";
    const isIOS =
      /iPhone|iPad|iPod/i.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isSamsung = /SamsungBrowser/i.test(ua);
    const isInApp =
      /KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line|BAND|BytedanceWebview|TikTok|\bwv\b/i.test(ua);
    const isOtherChromium = /Edg|OPR|Whale|UCBrowser/i.test(ua);
    const isRealChrome = /Chrome\//i.test(ua) && !isSamsung && !isInApp && !isOtherChromium;
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;
    return { isIOS, isAndroid, isSamsung, isInApp, isRealChrome, isStandalone };
  }

  function openInAndroidChrome() {
    const scheme = window.location.protocol.replace(":", "") || "https";
    const intentUrl = `intent://${window.location.host}${window.location.pathname}${window.location.search}#Intent;scheme=${scheme};package=com.android.chrome;end`;
    window.location.href = intentUrl;
  }

  function copyCurrentUrlWithFeedback(btnEl, defaultLabel) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(window.location.href).catch(() => {});
    }
    if (!btnEl) return;
    btnEl.textContent = "복사 완료";
    setTimeout(() => {
      btnEl.textContent = defaultLabel;
    }, 1800);
  }

  async function triggerPwaInstallPrompt() {
    if (!state.deferredInstallPrompt) return false;
    const promptEvent = state.deferredInstallPrompt;
    promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    state.deferredInstallPrompt = null;
    if (choice && choice.outcome === "accepted" && el.browserEnvBanner) {
      el.browserEnvBanner.hidden = true;
    }
    return true;
  }

  function renderEnvGuideModal() {
    if (!el.envGuideModal || !el.envGuideStatusBox) return;
    const env = getBrowserEnvInfo();

    el.envGuideStatusBox.classList.remove("is-optimal", "is-warn");
    if (el.envGuideActionBtn) {
      el.envGuideActionBtn.hidden = true;
      el.envGuideActionBtn.onclick = null;
    }

    let deviceLabel = "PC · 웹 브라우저";
    let pill = "권장 환경 안내";
    let statusClass = "";
    let msg =
      "PC에서는 Chrome 또는 Edge에서 바로 사용하거나 주소창의 설치 아이콘으로 앱을 설치해 사용할 수 있습니다.";
    let actionLabel = "";
    let actionHandler = null;

    if (env.isIOS) {
      deviceLabel = "아이폰 · iOS 환경";
      if (env.isInApp) {
        pill = "Safari 웹 이동 권장";
        statusClass = "is-warn";
        msg =
          "인앱 브라우저에서는 마이크·음성 인식이 제한될 수 있습니다. 아래 버튼으로 주소를 복사해 일반 Safari 웹 탭에서 열어 주세요.";
        actionLabel = "주소 복사하기";
        actionHandler = () => copyCurrentUrlWithFeedback(el.envGuideActionBtn, "주소 복사하기");
      } else if (env.isStandalone) {
        pill = "Safari 웹 탭 권장";
        statusClass = "is-warn";
        msg =
          "아이폰은 홈 화면에 추가한 앱보다 일반 Safari 웹 탭에서 열 때 음성 인식이 훨씬 안정적입니다. Safari 앱에서 주소로 직접 열어 사용하세요.";
        actionLabel = "주소 복사하기";
        actionHandler = () => copyCurrentUrlWithFeedback(el.envGuideActionBtn, "주소 복사하기");
      } else {
        pill = "최적 환경 (Safari 웹)";
        statusClass = "is-optimal";
        msg =
          "현재 가장 안정적인 환경입니다! 아이폰에서는 홈 화면에 앱으로 추가하지 않고 지금처럼 Safari 웹 탭(또는 즐겨찾기)으로 사용하는 것이 가장 원활합니다.";
      }
    } else if (env.isAndroid) {
      deviceLabel = "갤럭시 · 안드로이드 환경";
      if (env.isStandalone) {
        pill = "최적 환경 (앱 설치 완료)";
        statusClass = "is-optimal";
        msg =
          "Chrome 앱(PWA)으로 설치되어 있어 전체 화면에서 가장 안정적으로 음성 받아쓰기를 사용할 수 있습니다.";
      } else if (env.isSamsung || env.isInApp) {
        pill = "Chrome 열기 권장";
        statusClass = "is-warn";
        msg =
          "삼성 인터넷이나 인앱 브라우저에서는 음성 인식이 제한될 수 있습니다. Chrome 브라우저로 연 뒤 앱을 설치해 사용하세요.";
        actionLabel = "Chrome으로 열기";
        actionHandler = openInAndroidChrome;
      } else {
        pill = "Chrome 앱 설치 권장";
        msg =
          "갤럭시·안드로이드에서는 Chrome 브라우저에서 '앱 설치'를 해두면 전체 화면으로 더 빠르고 안정적으로 사용할 수 있습니다.";
        if (state.deferredInstallPrompt) {
          actionLabel = "Chrome 앱 설치하기";
          actionHandler = async () => {
            await triggerPwaInstallPrompt();
            renderEnvGuideModal();
          };
        }
      }
    } else if (state.deferredInstallPrompt) {
      actionLabel = "앱 설치하기";
      actionHandler = async () => {
        await triggerPwaInstallPrompt();
        renderEnvGuideModal();
      };
    }

    if (statusClass) el.envGuideStatusBox.classList.add(statusClass);
    if (el.envGuideDeviceLabel) el.envGuideDeviceLabel.textContent = deviceLabel;
    if (el.envGuideStatusPill) el.envGuideStatusPill.textContent = pill;
    if (el.envGuidePrimaryMsg) el.envGuidePrimaryMsg.textContent = msg;
    if (el.envGuideActionBtn && actionLabel && actionHandler) {
      el.envGuideActionBtn.textContent = actionLabel;
      el.envGuideActionBtn.onclick = actionHandler;
      el.envGuideActionBtn.hidden = false;
    }
  }

  function syncModalScrollLock() {
    const updateCompleteModal = document.getElementById("update-complete-modal");
    const hasOpenModal = [
      el.envGuideModal,
      el.appShareModal,
      el.saveNoteModal,
      el.autosaveNoticeModal,
      updateCompleteModal,
    ].some((modal) => modal && !modal.hidden);
    if (el.html) {
      el.html.classList.toggle("modal-open", hasOpenModal);
    }
  }

  function openAutosaveNoticeModal() {
    if (!el.autosaveNoticeModal) return;
    el.autosaveNoticeModal.hidden = false;
    syncModalScrollLock();
  }

  function closeAutosaveNoticeModal() {
    if (!el.autosaveNoticeModal) return;
    el.autosaveNoticeModal.hidden = true;
    syncModalScrollLock();
  }

  function openEnvGuideModal() {
    if (!el.envGuideModal) return;
    renderEnvGuideModal();
    el.envGuideModal.hidden = false;
    syncModalScrollLock();
  }

  function closeEnvGuideModal() {
    if (!el.envGuideModal) return;
    el.envGuideModal.hidden = true;
    syncModalScrollLock();
    try {
      localStorage.setItem(ENV_GUIDE_SEEN_KEY, "1");
    } catch (_) {}
  }

  /* ---------- App Share Modal (QR · Link) ---------- */
  function getAppPublicShareUrl() {
    try {
      const u = new URL(window.location.href);
      u.search = "";
      u.hash = "";
      u.pathname = "/";
      return u.href;
    } catch (_) {
      return window.location.origin + "/";
    }
  }

  function formatAppShareUrlDisplay(absoluteUrl) {
    try {
      const host = new URL(absoluteUrl).hostname;
      if (host) return host;
    } catch (_) {}
    return String(absoluteUrl || "").replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  }

  function qrCodeImageUrl(text, size = 512) {
    return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=14&data=${encodeURIComponent(
      text
    )}`;
  }

  function setAppShareStatus(message) {
    if (!el.appShareStatus || !el.appShareStatusText) return;
    const msg = String(message || "").trim();
    if (!msg) {
      el.appShareStatus.hidden = true;
      el.appShareStatusText.textContent = "";
      return;
    }
    el.appShareStatusText.textContent = msg;
    el.appShareStatus.hidden = false;
  }

  function openAppShareModal() {
    if (!el.appShareModal) return;
    const shareUrl = getAppPublicShareUrl();
    const displayHost = formatAppShareUrlDisplay(shareUrl);
    if (el.appShareHostLabel) {
      el.appShareHostLabel.textContent = displayHost;
    }
    if (el.appShareLinkBtn) {
      el.appShareLinkBtn.setAttribute("aria-label", `${displayHost} 주소 링크 공유`);
    }
    if (el.appShareQrImg) {
      const nextSrc = qrCodeImageUrl(shareUrl);
      if (el.appShareQrImg.getAttribute("src") !== nextSrc) {
        el.appShareQrImg.src = nextSrc;
      }
    }
    setAppShareStatus("");
    el.appShareModal.hidden = false;
    syncModalScrollLock();
  }

  function closeAppShareModal() {
    if (!el.appShareModal) return;
    el.appShareModal.hidden = true;
    syncModalScrollLock();
  }

  async function shareAppPublicLink() {
    const url = getAppPublicShareUrl();
    const title = "받아첩 — 소리 내어 말하면, 바로 정리되는 메모";
    const text = "별도 설치 없이 말만 하면 실시간으로 받아쓰고 정리해 주는 무료 음성 메모장입니다.";
    setAppShareStatus("");
    try {
      if (navigator.share) {
        await navigator.share({ title, text, url });
        return;
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement("textarea");
        ta.value = url;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      setAppShareStatus("앱 주소 링크를 복사했습니다. 카톡 등에 붙여 넣으세요.");
    } catch (_) {
      setAppShareStatus("주소 복사에 실패했습니다. 주소를 길게 눌러 직접 복사해 주세요.");
    }
  }

  const BANNER_COOKIE_DAYS = 365;

  function getCookie(name) {
    try {
      const target = `${encodeURIComponent(name)}=`;
      const parts = document.cookie ? document.cookie.split("; ") : [];
      for (const part of parts) {
        if (part.startsWith(target)) {
          return decodeURIComponent(part.slice(target.length));
        }
      }
    } catch (_) {}
    return null;
  }

  function setDismissCookie(name, days = BANNER_COOKIE_DAYS) {
    try {
      const maxAge = Math.max(1, Math.floor(days * 86400));
      const secure = location.protocol === "https:" ? "; Secure" : "";
      document.cookie = `${encodeURIComponent(name)}=1; max-age=${maxAge}; path=/; SameSite=Lax${secure}`;
    } catch (_) {}
  }

  function detectAndShowBrowserBanner() {
    if (!el.browserEnvBanner || !el.browserEnvMsg || !el.browserEnvActionBtn || !el.browserEnvDismissBtn) return;
    if (getCookie("badacheop_env_dismissed") === "1") return;

    const { isIOS, isAndroid, isSamsung, isInApp } = getBrowserEnvInfo();
    if (!isSamsung && !isInApp) return;

    if (isIOS) {
      el.browserEnvMsg.textContent =
        "인앱 브라우저에서는 음성 인식이 제한될 수 있습니다. 일반 Safari 웹 탭에서 바로 열어 사용해 주세요.";
      el.browserEnvActionBtn.textContent = "주소 복사";
    } else if (isSamsung) {
      el.browserEnvMsg.textContent =
        "삼성 인터넷에서는 음성 인식이 제한될 수 있습니다. Chrome 브라우저로 열어 앱 설치(PWA)로 이용해 주세요.";
      el.browserEnvActionBtn.textContent = isAndroid ? "Chrome으로 열기" : "주소 복사";
    } else {
      el.browserEnvMsg.textContent =
        "인앱 브라우저에서는 음성 인식이 제한될 수 있습니다. Chrome 브라우저로 열어 앱 설치(PWA)로 이용해 주세요.";
      el.browserEnvActionBtn.textContent = isAndroid ? "Chrome으로 열기" : "주소 복사";
    }

    el.browserEnvActionBtn.onclick = () => {
      if (isAndroid && !isIOS) {
        openInAndroidChrome();
        return;
      }
      copyCurrentUrlWithFeedback(el.browserEnvActionBtn, "주소 복사");
    };

    el.browserEnvDismissBtn.onclick = () => {
      el.browserEnvBanner.hidden = true;
      setDismissCookie("badacheop_env_dismissed");
    };

    el.browserEnvBanner.hidden = false;
  }

  /* ---------- View Navigation & SPA History Routing ---------- */
  const VIEW_META = {
    home: { path: "/", title: "받아첩 — 실시간 음성 받아쓰기" },
    settings: { path: "/settings", title: "설정 · 카테고리 관리 — 받아첩" },
    guide: { path: "/guide", title: "사용 가이드 — 받아첩" },
  };

  function switchView(viewName, options = {}) {
    state.view = viewName;
    const isHome = viewName === "home";
    const isSettings = viewName === "settings";
    const isGuide = viewName === "guide";
    const isDetail = viewName === "detail";

    el.viewHome.hidden = !isHome;
    el.viewSettings.hidden = !isSettings;
    if (el.viewGuide) el.viewGuide.hidden = !isGuide;
    if (el.viewDetail) el.viewDetail.hidden = !isDetail;
    if (el.bottomNav) el.bottomNav.hidden = isDetail;

    el.navHomeBtn.classList.toggle("is-active", isHome);
    if (el.navGuideBtn) el.navGuideBtn.classList.toggle("is-active", isGuide);
    el.navSettingsBtn.classList.toggle("is-active", isSettings);
    el.navHomeBtn.setAttribute("aria-current", isHome ? "page" : "false");
    if (el.navGuideBtn) el.navGuideBtn.setAttribute("aria-current", isGuide ? "page" : "false");
    el.navSettingsBtn.setAttribute("aria-current", isSettings ? "page" : "false");

    const homeIcon = el.navHomeBtn.querySelector(".material-symbols-outlined");
    const guideIcon = el.navGuideBtn ? el.navGuideBtn.querySelector(".material-symbols-outlined") : null;
    const settingsIcon = el.navSettingsBtn.querySelector(".material-symbols-outlined");
    if (homeIcon) homeIcon.classList.toggle("icon-filled", isHome);
    if (guideIcon) guideIcon.classList.toggle("icon-filled", isGuide);
    if (settingsIcon) settingsIcon.classList.toggle("icon-filled", isSettings);

    if (el.appHeader) el.appHeader.classList.toggle("is-subview", !isHome);
    if (el.headerBackHomeBtn) el.headerBackHomeBtn.hidden = isHome;
    if (el.desktopGuideBtn) el.desktopGuideBtn.hidden = isGuide;
    if (el.desktopSettingsBtn) el.desktopSettingsBtn.hidden = !isHome;

    if (isSettings) {
      renderSettings();
    }

    if (!isDetail) {
      const meta = VIEW_META[viewName] || VIEW_META.home;
      document.title = meta.title;
      if (!options.fromPopstate && window.history && typeof window.history.pushState === "function") {
        const nextState = { view: viewName };
        if (options.replace) {
          window.history.replaceState(nextState, "", meta.path);
        } else if (window.location.pathname !== meta.path) {
          window.history.pushState(nextState, "", meta.path);
        }
      }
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

    renderEditorCatChips(el.editorCatGroup, note.category, (newCat) => {
      note.category = newCat;
      note.updatedAt = Date.now();
      el.editorCategory.textContent = newCat;
      saveJSON(STORAGE_KEYS.notes, state.notes);
      renderEditorCatChips(el.editorCatGroup, newCat, arguments.callee);
      renderNotesList();
      showToast(el.editorToast, el.editorToastText, "카테고리가 변경되었습니다.");
      queueCloudSync();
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

    const selectModalCat = (cat) => {
      state.modalCategoryDraft = cat;
      if (el.detailSelectedCat) el.detailSelectedCat.textContent = cat;
      renderEditorCatChips(el.modalCatGroup, state.modalCategoryDraft, selectModalCat);
    };
    renderEditorCatChips(el.modalCatGroup, state.modalCategoryDraft, selectModalCat);
    switchView("detail", { fromPopstate: true });
    autoResizeDetailBody();
    requestAnimationFrame(autoResizeDetailBody);

    document.title = `${note.title || "기록 상세·수정"} — 받아첩`;

    if (window.history && typeof window.history.pushState === "function") {
      const targetPath = `/note/${encodeURIComponent(note.id)}`;
      const nextState = { view: "detail", noteId: note.id };
      if (fromPopstate) {
        if (window.location.pathname !== targetPath) {
          window.history.replaceState(nextState, "", targetPath);
        }
      } else if (window.history.state && window.history.state.view === "detail") {
        window.history.replaceState(nextState, "", targetPath);
      } else {
        window.history.pushState(nextState, "", targetPath);
      }
    }
  }

  function closeNoteModal(fromPopstate) {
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
    switchView("home", { fromPopstate: Boolean(fromPopstate) });
  }

  const IS_IOS =
    /iPhone|iPad|iPod/i.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  function setSpeechNotice(message, variant) {
    if (!el.speechNotice) return;
    el.speechNotice.hidden = !message;
    el.speechNotice.textContent = message || "";
    el.speechNotice.classList.toggle("is-error", Boolean(message) && variant === "error");
    el.speechNotice.classList.toggle("is-warning", Boolean(message) && variant === "warning");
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

  function joinDictationText(base, addition) {
    if (!addition) return base;
    if (!base) return addition;
    if (/[\s\n]$/.test(base) || /^\n/.test(addition)) {
      return base + addition;
    }
    return base + " " + addition;
  }

  function insertTextAtPad(addition) {
    const rawBase =
      state.dictation.status === "idle"
        ? el.transcriptInput.value
        : state.dictation.committedText;
    const base = addition.startsWith("\n")
      ? rawBase.replace(/[ \t]+$/, "")
      : rawBase;
    const next = base + addition;
    state.dictation.committedText = next;
    el.transcriptInput.value = next;
    el.transcriptInput.scrollTop = el.transcriptInput.scrollHeight;
    updateManualSaveVisibility();
  }

  function resolveCustomCommandOutput(rawOutput) {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const hh = String(now.getHours()).padStart(2, "0");
    const min = String(now.getMinutes()).padStart(2, "0");

    return String(rawOutput || "")
      .replace(/\\n/g, "\n")
      .replace(/\{\{오늘날짜\}\}/g, `${yyyy}-${mm}-${dd}`)
      .replace(/\{\{현재시각\}\}/g, `${hh}:${min}`);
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
        if (state.dictation.status === "recording") pauseDictation({ keepMic: true });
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
          .replace(/^[ \t]+/, "");
        return { action: key, prefix };
      }
    }

    // 기본 12종에 매칭되지 않으면 사용자 추가 명령어 검사 (긴 호출어 우선)
    const customCandidates = (Array.isArray(state.customCommands) ? state.customCommands : [])
      .map((cmd) => ({
        cmd,
        compactTrigger: String(cmd.trigger || "").replace(/[\s.,?!~…·。，！？]+/g, ""),
      }))
      .filter((c) => c.compactTrigger.length > 0)
      .sort((a, b) => b.compactTrigger.length - a.compactTrigger.length);

    for (let i = 0; i < customCandidates.length; i += 1) {
      const { cmd, compactTrigger } = customCandidates[i];
      if (compact.endsWith(compactTrigger)) {
        const startCompactPos = compact.length - compactTrigger.length;
        const cutOrigPos = startCompactPos === 0 ? 0 : origIdx[startCompactPos];
        const prefix = cleaned
          .slice(0, cutOrigPos)
          .replace(/[\s,·]+$/g, "")
          .replace(/^[ \t]+/, "");
        return { action: "custom", customCmd: cmd, prefix };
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
        if (state.dictation.status === "paused") {
          if (res.isFinal) {
            handlePausedVoiceCommand(piece);
          }
          continue;
        }
        if (res.isFinal) {
          commitFinalPiece(piece);
        } else {
          interim += piece;
        }
      }
      if (state.dictation.status === "paused") {
        state.dictation.interimText = "";
        el.transcriptInput.value = state.dictation.committedText;
        return;
      }
      const formattedInterim = applyInlineFormatCommands(interim);
      const cleanInterim = state.dictation.committedText.endsWith("\n")
        ? formattedInterim.replace(/^[ \t]+/, "")
        : formattedInterim;
      state.dictation.interimText = cleanInterim;
      el.transcriptInput.value = joinDictationText(
        state.dictation.committedText,
        cleanInterim
      );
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
      if (state.dictation.status !== "recording" && state.dictation.status !== "paused") return;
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

  /** 일시정지 중에는 계속하기 / 저장하고 종료 / 녹음 취소 명령만 감지 */
  function handlePausedVoiceCommand(piece) {
    const cmd = matchVoiceCommand(piece);
    if (!cmd) return false;
    if (cmd.action === "resume" || cmd.action === "stop" || cmd.action === "cancel") {
      executeVoiceAction(cmd.action);
      return true;
    }
    return false;
  }

  /** 문장 중간에 포함된 서식 음성 명령(줄바꿈·문단 나누기 등)을 치환 */
  function applyInlineFormatCommands(text) {
    if (!text || !state.voiceCommands.enabled) return text;
    const rules = [
      { key: "paragraph", rep: "\n\n" },
      { key: "newline", rep: "\n" },
      { key: "period", rep: ". " },
      { key: "comma", rep: ", " },
      { key: "question", rep: "? " },
    ]
      .map((r) => {
        const raw = String(state.voiceCommands[r.key] || "").replace(/\s+/g, "");
        return raw ? { ...r, compact: raw } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.compact.length - a.compact.length);

    let out = String(text);
    rules.forEach(({ compact, rep }) => {
      const pattern = compact
        .split("")
        .map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("\\s*");
      const re = new RegExp(`(^|\\s)${pattern}(?=\\s|$|[.,?!~…·。，！？])`, "g");
      out = out.replace(re, (_, leading) => {
        if (rep.startsWith("\n")) return rep;
        return (leading ? "" : "") + rep;
      });
    });
    out = out.replace(/\n[ \t]+/g, "\n");
    return out;
  }

  function formatSegmentText(rawPiece) {
    const formatted = applyInlineFormatCommands(rawPiece).replace(/^[ \t]+|[ \t]+$/g, "");
    if (!formatted) return "";
    if (window.BadacheopTextCorrector) {
      return window.BadacheopTextCorrector.correctText(formatted, state.replacements);
    }
    return formatted;
  }

  /** 확정된 문장 한 조각을 메모장에 반영 (음성 명령 · 사용자 사전 포함) */
  function commitFinalPiece(piece) {
    const cmd = matchVoiceCommand(piece);
    if (cmd) {
      if (cmd.prefix) {
        let formattedPrefix = applyInlineFormatCommands(cmd.prefix);
        if (state.dictation.committedText.endsWith("\n")) {
          formattedPrefix = formattedPrefix.replace(/^[ \t]+/, "");
        }
        state.dictation.committedText = joinDictationText(
          state.dictation.committedText,
          formattedPrefix
        );
        el.transcriptInput.value = state.dictation.committedText;
      }
      if (cmd.action === "custom" && cmd.customCmd) {
        const resolved = resolveCustomCommandOutput(cmd.customCmd.output);
        if (resolved) {
          const base = resolved.startsWith("\n")
            ? state.dictation.committedText.replace(/[ \t]+$/, "")
            : state.dictation.committedText;
          const next = joinDictationText(base, resolved);
          state.dictation.committedText = next;
          el.transcriptInput.value = next;
          el.transcriptInput.scrollTop = el.transcriptInput.scrollHeight;
          updateManualSaveVisibility();
        }
      } else {
        executeVoiceAction(cmd.action);
      }
      return true;
    }
    let cleaned = formatSegmentText(piece);
    if (cleaned) {
      if (state.dictation.committedText.endsWith("\n")) {
        cleaned = cleaned.replace(/^[ \t]+/, "");
      }
      state.dictation.committedText = joinDictationText(
        state.dictation.committedText,
        cleaned
      );
      el.transcriptInput.value = state.dictation.committedText;
    }
    return false;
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
    d.committedText = el.transcriptInput.value;
    d.interimText = "";
    d.elapsedSec = 0;
    d.status = "recording";
    setSpeechNotice("");
    updateDictationUI();
    startTimer();
    startRecognitionInstance();
    requestWakeLock();
  }

  function pauseDictation(options) {
    const keepMic = Boolean(options && options.keepMic);
    const d = state.dictation;
    d.status = "paused";
    if (!keepMic) {
      d.committedText = el.transcriptInput.value;
      stopRecognitionInstance();
    } else {
      el.transcriptInput.value = d.committedText;
    }
    d.interimText = "";
    releaseWakeLock();
    updateDictationUI();
  }

  function resumeDictation() {
    const d = state.dictation;
    d.status = "recording";
    d.committedText = el.transcriptInput.value;
    setSpeechNotice("");
    updateDictationUI();
    if (!d.recognition) {
      startRecognitionInstance();
    }
    requestWakeLock();
  }

  function cancelDictation() {
    const d = state.dictation;
    d.status = "idle";
    stopRecognitionInstance();
    stopTimer();
    releaseWakeLock();
    d.committedText = "";
    d.interimText = "";
    d.elapsedSec = 0;
    el.transcriptInput.value = "";
    setSpeechNotice("");
    updateDictationUI();
  }

  function saveCurrentPadNote(durationSec, customTitle, customCategory) {
    const body = el.transcriptInput.value.trim();
    if (!body) {
      showToast(el.saveToast, el.saveToastText, "저장할 텍스트가 없습니다.");
      return;
    }

    const title = String(customTitle || "").trim() || deriveTitle(body);
    const category = customCategory || state.recordCategory;
    state.recordCategory = category;

    const newNote = {
      id: "note-" + Date.now(),
      title,
      body,
      category,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      durationSec: durationSec || 0,
    };

    state.notes.unshift(newNote);
    state.selectedNoteId = newNote.id;
    saveJSON(STORAGE_KEYS.notes, state.notes);
    queueCloudSync();

    el.transcriptInput.value = "";
    state.dictation.committedText = "";
    state.dictation.interimText = "";
    updateManualSaveVisibility();
    renderRecordCategories();
    renderNotesList();
    if (isDesktopViewport()) renderDesktopEditor();
    showToast(
      el.saveToast,
      el.saveToastText,
      "저장됨 · 기기 보관함에 안전하게 기록되었습니다."
    );
  }

  function syncSaveModalViewport() {
    if (!el.saveNoteModal || el.saveNoteModal.hidden) return;
    const vv = window.visualViewport;
    if (!vv) return;
    el.saveNoteModal.style.top = `${Math.max(0, vv.offsetTop)}px`;
    el.saveNoteModal.style.height = `${vv.height}px`;
  }

  function renderSaveModalCategories() {
    if (!el.saveNoteCatGroup) return;
    el.saveNoteCatGroup.innerHTML = "";
    state.categories.forEach((cat) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const active = state.saveModalCategoryDraft === cat;
      btn.className = "chip" + (active ? " is-selected" : "");
      btn.textContent = cat;
      btn.setAttribute("aria-pressed", String(active));
      btn.addEventListener("click", () => {
        state.saveModalCategoryDraft = cat;
        renderSaveModalCategories();
      });
      el.saveNoteCatGroup.appendChild(btn);
    });
  }

  function openSaveNoteModal(durationSec) {
    const body = el.transcriptInput.value.trim();
    if (!body) {
      showToast(el.saveToast, el.saveToastText, "저장할 텍스트가 없습니다.");
      return;
    }
    if (!el.saveNoteModal) {
      saveCurrentPadNote(durationSec);
      return;
    }

    state.pendingSaveDurationSec = durationSec || 0;
    state.saveModalCategoryDraft = state.recordCategory;

    if (el.saveNoteTitleInput) {
      el.saveNoteTitleInput.value = "";
      el.saveNoteTitleInput.placeholder = `${deriveTitle(body)} (비워두면 자동 입력)`;
    }
    renderSaveModalCategories();
    el.saveNoteModal.hidden = false;
    syncModalScrollLock();
    syncSaveModalViewport();

    if (el.saveNoteTitleInput) {
      try {
        el.saveNoteTitleInput.focus({ preventScroll: true });
      } catch (_) {
        el.saveNoteTitleInput.focus();
      }
    }
  }

  function closeSaveNoteModal() {
    if (!el.saveNoteModal) return;
    el.saveNoteModal.hidden = true;
    el.saveNoteModal.style.top = "";
    el.saveNoteModal.style.height = "";
    syncModalScrollLock();
  }

  function stopAndSaveDictation() {
    const d = state.dictation;
    const duration = d.elapsedSec;
    d.status = "idle";
    stopRecognitionInstance();
    stopTimer();
    releaseWakeLock();
    d.elapsedSec = 0;
    setSpeechNotice("");
    updateDictationUI();

    if (el.transcriptInput.value.trim().length > 0) {
      if (state.prefs.autoSave) {
        saveCurrentPadNote(duration);
      } else {
        openSaveNoteModal(duration);
      }
    } else {
      showToast(el.saveToast, el.saveToastText, "저장할 텍스트가 없습니다.");
    }
  }

  function renderAutoSaveToggles() {
    const enabled = Boolean(state.prefs.autoSave);
    [el.padAutosaveToggle, el.prefAutosaveToggle].forEach((btn) => {
      if (!btn) return;
      btn.classList.toggle("is-on", enabled);
      btn.setAttribute("aria-checked", String(enabled));
    });
  }

  function toggleAutoSave() {
    state.prefs.autoSave = !state.prefs.autoSave;
    state.prefs.updatedAt = Date.now();
    saveJSON(STORAGE_KEYS.prefs, state.prefs);
    renderAutoSaveToggles();
    queueCloudSync();
    if (state.prefs.autoSave) {
      openAutosaveNoticeModal();
    }
  }

  /* ---------- Settings Rendering & Handlers ---------- */
  function renderSettings() {
    el.backupStats.textContent = `저장된 메모 ${state.notes.length}건 · 카테고리 ${state.categories.length}개`;

    renderAutoSaveToggles();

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
    renderCustomCommandsList();
    renderReplacementsList();
  }

  function showCustomCmdSavedNotice() {
    if (!el.customCmdSavedMsg) return;
    el.customCmdSavedMsg.hidden = false;
    clearTimeout(el.customCmdSavedMsg._t);
    el.customCmdSavedMsg._t = setTimeout(() => {
      el.customCmdSavedMsg.hidden = true;
    }, 1800);
  }

  function addCustomCommand(trigger, output) {
    const cleanTrigger = String(trigger || "").trim();
    const rawOutput = String(output || "");
    if (!cleanTrigger || !rawOutput.trim()) return;
    const now = Date.now();
    const existing = state.customCommands.find((c) => c.trigger === cleanTrigger);
    if (existing) {
      existing.output = rawOutput;
      existing.updatedAt = now;
    } else {
      state.customCommands.unshift({
        id: "ccmd-" + now + "-" + Math.random().toString(36).slice(2, 6),
        trigger: cleanTrigger,
        output: rawOutput,
        updatedAt: now,
      });
    }
    saveJSON(STORAGE_KEYS.customCommands, state.customCommands);
    renderCustomCommandsList();
    showCustomCmdSavedNotice();
    queueCloudSync();
  }

  function renderCustomCommandsList() {
    if (!el.customCmdList) return;
    el.customCmdList.innerHTML = "";
    if (!Array.isArray(state.customCommands) || state.customCommands.length === 0) {
      const empty = document.createElement("p");
      empty.className = "body-sm muted";
      empty.textContent = "등록된 추가 명령어가 없습니다.";
      el.customCmdList.appendChild(empty);
      return;
    }
    state.customCommands.forEach((cmd) => {
      const chip = document.createElement("span");
      chip.className = "replacement-chip";
      const label = document.createElement("span");
      label.textContent = `"${cmd.trigger}" → ${cmd.output}`;
      const del = document.createElement("button");
      del.type = "button";
      del.className = "replacement-chip-remove";
      del.setAttribute("aria-label", `${cmd.trigger} 추가 명령어 삭제`);
      del.innerHTML = '<span class="material-symbols-outlined icon-xs" aria-hidden="true">close</span>';
      del.addEventListener("click", () => {
        recordDeletedCustomCommandId(cmd.id);
        state.customCommands = state.customCommands.filter((c) => c.id !== cmd.id);
        saveJSON(STORAGE_KEYS.customCommands, state.customCommands);
        renderCustomCommandsList();
        showCustomCmdSavedNotice();
        queueCloudSync();
      });
      chip.appendChild(label);
      chip.appendChild(del);
      el.customCmdList.appendChild(chip);
    });
  }

  function renderReplacementsList() {
    if (!el.replacementList) return;
    el.replacementList.innerHTML = "";
    if (!Array.isArray(state.replacements) || state.replacements.length === 0) {
      const empty = document.createElement("p");
      empty.className = "body-sm muted";
      empty.textContent = "등록된 교정 단어가 없습니다.";
      el.replacementList.appendChild(empty);
      return;
    }
    state.replacements.forEach((rule) => {
      const chip = document.createElement("span");
      chip.className = "replacement-chip";
      const label = document.createElement("span");
      label.textContent = `${rule.from} → ${rule.to}`;
      const del = document.createElement("button");
      del.type = "button";
      del.className = "replacement-chip-remove";
      del.setAttribute("aria-label", `${rule.from} 교정 규칙 삭제`);
      del.innerHTML = '<span class="material-symbols-outlined icon-xs" aria-hidden="true">close</span>';
      del.addEventListener("click", () => {
        recordDeletedReplacementId(rule.id);
        state.replacements = state.replacements.filter((r) => r.id !== rule.id);
        if (window.BadacheopTextCorrector) {
          window.BadacheopTextCorrector.saveReplacements(state.replacements);
        }
        renderReplacementsList();
        queueCloudSync();
      });
      chip.appendChild(label);
      chip.appendChild(del);
      el.replacementList.appendChild(chip);
    });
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
          recordDeletedCategory(cat);
          state.categories = state.categories.filter((c) => c !== cat);
          saveJSON(STORAGE_KEYS.categories, state.categories);
          renderSettingsCategories();
          renderRecordCategories();
          renderFilterChips();
          queueCloudSync();
        });
        chip.appendChild(rm);
      }
      el.catChipList.appendChild(chip);
    });
  }

  function addCategory(name) {
    const trimmed = String(name || "").trim();
    if (!trimmed) return;
    if (Array.isArray(state.deletedCategories) && state.deletedCategories.includes(trimmed)) {
      state.deletedCategories = state.deletedCategories.filter((c) => c !== trimmed);
      saveJSON(STORAGE_KEYS.deletedCategories, state.deletedCategories);
    }
    if (state.categories.indexOf(trimmed) === -1) {
      state.categories.push(trimmed);
      saveJSON(STORAGE_KEYS.categories, state.categories);
      renderSettingsCategories();
      renderRecordCategories();
      renderFilterChips();
      renderSettings();
      queueCloudSync();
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
          state.voiceCommands.updatedAt = Date.now();
          saveJSON(STORAGE_KEYS.voiceCommands, state.voiceCommands);
          renderVoiceCommandBar();
          queueCloudSync();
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
      state.prefs.updatedAt = Date.now();
      saveJSON(STORAGE_KEYS.prefs, state.prefs);
      applyTheme();
      if (state.view === "settings") renderSettings();
      queueCloudSync();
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
    if (el.navGuideBtn) {
      el.navGuideBtn.addEventListener("click", () => switchView("guide"));
    }
    el.navSettingsBtn.addEventListener("click", () => switchView("settings"));
    if (el.desktopGuideBtn) {
      el.desktopGuideBtn.addEventListener("click", () => switchView("guide"));
    }
    el.desktopSettingsBtn.addEventListener("click", () => switchView("settings"));
    el.settingsBackBtn.addEventListener("click", () => switchView("home"));
    if (el.guideBackBtn) {
      el.guideBackBtn.addEventListener("click", () => switchView("home"));
    }
    if (el.settingsOpenGuideBtn) {
      el.settingsOpenGuideBtn.addEventListener("click", () => switchView("guide"));
    }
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
    el.manualSaveBtn.addEventListener("click", () => openSaveNoteModal(0));

    if (el.saveNoteForm) {
      el.saveNoteForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const customTitle = el.saveNoteTitleInput ? el.saveNoteTitleInput.value : "";
        const category = state.saveModalCategoryDraft || state.recordCategory;
        const duration = state.pendingSaveDurationSec || 0;
        closeSaveNoteModal();
        saveCurrentPadNote(duration, customTitle, category);
      });
    }
    if (el.saveNoteCancelBtn) {
      el.saveNoteCancelBtn.addEventListener("click", closeSaveNoteModal);
    }
    if (el.saveNoteModal) {
      el.saveNoteModal.addEventListener("click", (e) => {
        if (e.target === el.saveNoteModal) closeSaveNoteModal();
      });
    }
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", syncSaveModalViewport);
      window.visualViewport.addEventListener("scroll", syncSaveModalViewport);
    }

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
      note.updatedAt = Date.now();
      saveJSON(STORAGE_KEYS.notes, state.notes);
      setDesktopEditorDirty(false);
      renderNotesList();
      showToast(el.editorToast, el.editorToastText, "수정 내용이 기기에 저장되었습니다.");
      queueCloudSync();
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
      state.notes = state.notes.filter((n) => n.id !== deletedId);
      recordDeletedNoteId(deletedId);
      state.selectedNoteId = state.notes[0] ? state.notes[0].id : null;
      saveJSON(STORAGE_KEYS.notes, state.notes);
      renderNotesList();
      renderDesktopEditor();
      queueCloudSync();
    });

    // Dedicated detail view events + Android/Browser back (popstate)
    if (el.detailBackHomeBtn) {
      el.detailBackHomeBtn.addEventListener("click", () => closeNoteModal(false));
    }
    if (el.detailToListBtn) {
      el.detailToListBtn.addEventListener("click", () => closeNoteModal(false));
    }
    window.addEventListener("popstate", (e) => {
      const path = window.location.pathname || "/";
      const st = e.state;

      if (path.startsWith("/note/") || (st && st.view === "detail" && st.noteId)) {
        const noteIdFromPath = path.startsWith("/note/")
          ? decodeURIComponent(path.slice("/note/".length))
          : "";
        const targetId = noteIdFromPath || (st && st.noteId);
        if (targetId && state.notes.some((n) => n.id === targetId)) {
          openNoteModal(targetId, true);
          return;
        }
        state.modalNoteId = null;
        switchView("home", { fromPopstate: true, replace: true });
        return;
      }

      state.modalNoteId = null;
      if (path === "/settings" || (st && st.view === "settings")) {
        switchView("settings", { fromPopstate: true });
        return;
      }
      if (path === "/guide" || (st && st.view === "guide")) {
        switchView("guide", { fromPopstate: true });
        return;
      }
      switchView("home", { fromPopstate: true });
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
      note.updatedAt = Date.now();
      saveJSON(STORAGE_KEYS.notes, state.notes);
      renderNotesList();
      renderDesktopEditor();
      showToast(el.modalToast, el.modalToastText, "수정 내용이 기기에 저장되었습니다.");
      queueCloudSync();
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
      state.notes = state.notes.filter((n) => n.id !== deletedId);
      recordDeletedNoteId(deletedId);
      if (state.selectedNoteId === deletedId) {
        state.selectedNoteId = state.notes[0] ? state.notes[0].id : null;
      }
      saveJSON(STORAGE_KEYS.notes, state.notes);
      closeNoteModal();
      renderNotesList();
      renderDesktopEditor();
      queueCloudSync();
    });

    // Settings events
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
      state.deletedCategories = [];
      state.categoriesResetAt = Date.now();
      saveJSON(STORAGE_KEYS.categories, state.categories);
      saveJSON(STORAGE_KEYS.deletedCategories, []);
      saveJSON(STORAGE_KEYS.categoriesResetAt, state.categoriesResetAt);
      renderSettingsCategories();
      renderRecordCategories();
      renderFilterChips();
      renderSettings();
      queueCloudSync();
    });

    if (el.customCmdAddForm) {
      el.customCmdAddForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const trigger = el.customCmdTriggerInput ? el.customCmdTriggerInput.value.trim() : "";
        const output = el.customCmdOutputInput ? el.customCmdOutputInput.value : "";
        if (!trigger || !output.trim()) return;
        addCustomCommand(trigger, output);
        if (el.customCmdTriggerInput) el.customCmdTriggerInput.value = "";
        if (el.customCmdOutputInput) el.customCmdOutputInput.value = "";
      });
    }

    if (el.customCmdSection) {
      el.customCmdSection.querySelectorAll(".btn-suggest[data-custom-trigger]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const trigger = btn.getAttribute("data-custom-trigger") || "";
          const output = btn.getAttribute("data-custom-output") || "";
          addCustomCommand(trigger, output);
        });
      });
    }

    if (el.replacementAddForm) {
      el.replacementAddForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const from = el.replacementFromInput ? el.replacementFromInput.value.trim() : "";
        const to = el.replacementToInput ? el.replacementToInput.value.trim() : "";
        if (!from || !to || from === to) return;
        const existing = state.replacements.find((r) => r.from === from);
        const now = Date.now();
        if (existing) {
          existing.to = to;
          existing.updatedAt = now;
        } else {
          state.replacements.unshift({
            id: "rep-" + now + "-" + Math.random().toString(36).slice(2, 6),
            from,
            to,
            updatedAt: now,
          });
        }
        if (window.BadacheopTextCorrector) {
          window.BadacheopTextCorrector.saveReplacements(state.replacements);
        }
        if (el.replacementFromInput) el.replacementFromInput.value = "";
        if (el.replacementToInput) el.replacementToInput.value = "";
        renderReplacementsList();
        queueCloudSync();
      });
    }

    if (el.padAutosaveToggle) {
      el.padAutosaveToggle.addEventListener("click", toggleAutoSave);
    }
    if (el.prefAutosaveToggle) {
      el.prefAutosaveToggle.addEventListener("click", toggleAutoSave);
    }
    if (el.autosaveNoticeOkBtn) {
      el.autosaveNoticeOkBtn.addEventListener("click", closeAutosaveNoticeModal);
    }
    if (el.autosaveNoticeModal) {
      el.autosaveNoticeModal.addEventListener("click", (e) => {
        if (e.target === el.autosaveNoticeModal) closeAutosaveNoticeModal();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && el.autosaveNoticeModal && !el.autosaveNoticeModal.hidden) {
        closeAutosaveNoticeModal();
      }
    });

    el.prefWakelockToggle.addEventListener("click", () => {
      state.prefs.wakeLock = !state.prefs.wakeLock;
      state.prefs.updatedAt = Date.now();
      saveJSON(STORAGE_KEYS.prefs, state.prefs);
      if (state.prefs.wakeLock && state.dictation.status === "recording") {
        requestWakeLock();
      } else if (!state.prefs.wakeLock) {
        releaseWakeLock();
      }
      renderSettings();
      queueCloudSync();
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      if (state.dictation.status === "recording" && state.prefs.wakeLock) {
        requestWakeLock();
      }
    });

    el.prefDarkmodeToggle.addEventListener("click", () => {
      state.prefs.darkMode = !state.prefs.darkMode;
      state.prefs.updatedAt = Date.now();
      saveJSON(STORAGE_KEYS.prefs, state.prefs);
      applyTheme();
      renderSettings();
      queueCloudSync();
    });

    el.voiceCmdToggle.addEventListener("click", () => {
      state.voiceCommands.enabled = !state.voiceCommands.enabled;
      state.voiceCommands.updatedAt = Date.now();
      saveJSON(STORAGE_KEYS.voiceCommands, state.voiceCommands);
      renderVoiceCommandBar();
      renderSettings();
      queueCloudSync();
    });

    el.resetVoiceCmdsBtn.addEventListener("click", () => {
      const wasEnabled = state.voiceCommands.enabled;
      state.voiceCommands = Object.assign({}, DEFAULT_VOICE_COMMANDS, {
        enabled: wasEnabled,
        updatedAt: Date.now(),
      });
      saveJSON(STORAGE_KEYS.voiceCommands, state.voiceCommands);
      renderVoiceCommandBar();
      renderVoiceCmdGroups();
      queueCloudSync();
    });

    // Backup export / import
    el.exportBackupBtn.addEventListener("click", () => {
      const payload = {
        app: "받아첩",
        exportedAt: new Date().toISOString(),
        notes: state.notes,
        categories: state.categories,
        voiceCommands: state.voiceCommands,
        customCommands: state.customCommands,
        replacements: state.replacements,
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
          if (Array.isArray(data.customCommands)) {
            state.customCommands = data.customCommands
              .map(normalizeCustomCommand)
              .filter(Boolean);
            saveJSON(STORAGE_KEYS.customCommands, state.customCommands);
          }
          if (Array.isArray(data.replacements)) {
            state.replacements = data.replacements
              .map(normalizeReplacementRule)
              .filter(Boolean);
            if (window.BadacheopTextCorrector) {
              window.BadacheopTextCorrector.saveReplacements(state.replacements);
            }
          }
          renderRecordCategories();
          renderFilterChips();
          renderNotesList();
          renderDesktopEditor();
          renderSettings();
          showToast(el.backupToast, el.backupToastText, "백업 데이터를 복원했습니다.");
          queueCloudSync();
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
      el.localResetConfirmBtn.addEventListener("click", () => {
        try {
          Object.keys(STORAGE_KEYS).forEach((k) => {
            localStorage.removeItem(STORAGE_KEYS[k]);
          });
          localStorage.removeItem(ENV_GUIDE_SEEN_KEY);
        } catch (_) {}

        state.notes = [];
        saveJSON(STORAGE_KEYS.notes, []);
        state.deletedNoteIds = [];
        state.categories = DEFAULT_CATEGORIES.slice();
        state.recordCategory = state.categories[0] || "아이디어";
        state.filterCategory = "전체";
        state.searchQuery = "";
        state.selectedNoteId = null;
        state.modalNoteId = null;
        state.voiceCommands = Object.assign({}, DEFAULT_VOICE_COMMANDS, { updatedAt: 0 });
        state.customCommands = [];
        state.prefs = { autoSave: false, wakeLock: true, darkMode: false, updatedAt: 0 };
        state.replacements = [];
        state.deletedReplacementIds = [];
        state.deletedCustomCommandIds = [];
        state.deletedCategories = [];
        state.categoriesResetAt = 0;
        saveJSON(STORAGE_KEYS.deletedReplacementIds, []);
        saveJSON(STORAGE_KEYS.deletedCustomCommandIds, []);
        saveJSON(STORAGE_KEYS.deletedCategories, []);
        saveJSON(STORAGE_KEYS.categoriesResetAt, 0);
        if (window.BadacheopTextCorrector) {
          try {
            localStorage.removeItem(window.BadacheopTextCorrector.STORAGE_KEY);
          } catch (_) {}
        }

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
      const triggered = await triggerPwaInstallPrompt();
      if (triggered) return;
      el.pwaInstallGuide.hidden = !el.pwaInstallGuide.hidden;
    });

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;

      if (el.envGuideModal && !el.envGuideModal.hidden) {
        renderEnvGuideModal();
      }

      const ua = navigator.userAgent || "";
      const isSamsungOrOther =
        /SamsungBrowser|Edg|OPR|Whale|UCBrowser|KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line|BAND|BytedanceWebview|TikTok|\bwv\b/i.test(
          ua
        );
      const isRealChrome = /Chrome\//i.test(ua) && !isSamsungOrOther;
      if (!isRealChrome) return;

      const btnLabel = el.pwaInstallBtn.querySelector("span:last-child");
      if (btnLabel) btnLabel.textContent = "앱 설치하기";

      const isStandalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        window.navigator.standalone === true;
      const dismissed = getCookie("badacheop_install_dismissed") === "1";

      if (
        !isStandalone &&
        !dismissed &&
        el.browserEnvBanner &&
        el.browserEnvMsg &&
        el.browserEnvActionBtn &&
        el.browserEnvDismissBtn
      ) {
        el.browserEnvMsg.textContent =
          "Chrome에서 받아첩 앱을 설치하면 전체 화면으로 더 빠르고 편하게 사용할 수 있습니다.";
        el.browserEnvActionBtn.textContent = "앱 설치하기";
        el.browserEnvActionBtn.onclick = () => {
          triggerPwaInstallPrompt();
        };
        el.browserEnvDismissBtn.onclick = () => {
          el.browserEnvBanner.hidden = true;
          setDismissCookie("badacheop_install_dismissed");
        };
        el.browserEnvBanner.hidden = false;
      }
    });

    window.addEventListener("appinstalled", () => {
      state.deferredInstallPrompt = null;
      if (el.browserEnvBanner) el.browserEnvBanner.hidden = true;
      const btnLabel = el.pwaInstallBtn.querySelector("span:last-child");
      if (btnLabel) btnLabel.textContent = "설치 방법 보기";
    });

    if (el.envGuideBtn) {
      el.envGuideBtn.addEventListener("click", openEnvGuideModal);
    }
    if (el.envGuideCloseBtn) {
      el.envGuideCloseBtn.addEventListener("click", closeEnvGuideModal);
    }
    if (el.envGuideOkBtn) {
      el.envGuideOkBtn.addEventListener("click", closeEnvGuideModal);
    }
    if (el.envGuideModal) {
      el.envGuideModal.addEventListener("click", (e) => {
        if (e.target === el.envGuideModal) closeEnvGuideModal();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && el.envGuideModal && !el.envGuideModal.hidden) {
        closeEnvGuideModal();
      }
      if (e.key === "Escape" && el.appShareModal && !el.appShareModal.hidden) {
        closeAppShareModal();
      }
    });

    if (el.appShareOpenBtn) {
      el.appShareOpenBtn.addEventListener("click", openAppShareModal);
    }
    if (el.appShareCloseBtn) {
      el.appShareCloseBtn.addEventListener("click", closeAppShareModal);
    }
    if (el.appShareOkBtn) {
      el.appShareOkBtn.addEventListener("click", closeAppShareModal);
    }
    if (el.appShareLinkBtn) {
      el.appShareLinkBtn.addEventListener("click", () => {
        void shareAppPublicLink();
      });
    }
    if (el.appShareModal) {
      el.appShareModal.addEventListener("click", (e) => {
        if (e.target === el.appShareModal) closeAppShareModal();
      });
    }

    window.addEventListener("online", updateNetworkBadge);
    window.addEventListener("offline", updateNetworkBadge);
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

  function recordDeletedNoteId(id) {
    if (!id) return;
    if (!Array.isArray(state.deletedNoteIds)) state.deletedNoteIds = [];
    if (!state.deletedNoteIds.includes(id)) {
      state.deletedNoteIds.push(id);
      saveJSON(STORAGE_KEYS.deletedNoteIds, state.deletedNoteIds);
    }
  }

  function recordDeletedReplacementId(id) {
    if (!id) return;
    if (!Array.isArray(state.deletedReplacementIds)) state.deletedReplacementIds = [];
    if (!state.deletedReplacementIds.includes(id)) {
      state.deletedReplacementIds.push(id);
      saveJSON(STORAGE_KEYS.deletedReplacementIds, state.deletedReplacementIds);
    }
  }

  function recordDeletedCustomCommandId(id) {
    if (!id) return;
    if (!Array.isArray(state.deletedCustomCommandIds)) state.deletedCustomCommandIds = [];
    if (!state.deletedCustomCommandIds.includes(id)) {
      state.deletedCustomCommandIds.push(id);
      saveJSON(STORAGE_KEYS.deletedCustomCommandIds, state.deletedCustomCommandIds);
    }
  }

  function recordDeletedCategory(name) {
    const trimmed = String(name || "").trim();
    if (!trimmed) return;
    if (!Array.isArray(state.deletedCategories)) state.deletedCategories = [];
    if (!state.deletedCategories.includes(trimmed)) {
      state.deletedCategories.push(trimmed);
      saveJSON(STORAGE_KEYS.deletedCategories, state.deletedCategories);
    }
  }

  let cloudSyncTimer = null;
  function queueCloudSync() {
    if (!window.BadacheopCloudSync) return;
    const snap = window.BadacheopCloudSync.getSnapshot();
    if (!snap || !snap.signedIn) return;
    if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(async () => {
      cloudSyncTimer = null;
      try {
        const next = await syncNonDestructive({ pushToCloud: true });
        renderCloudSyncUI(next);
      } catch (_) {
        renderCloudSyncUI(window.BadacheopCloudSync.getSnapshot());
      }
    }, 350);
  }

  function getLocalSyncPayload() {
    return {
      notes: Array.isArray(state.notes) ? state.notes : [],
      categories: Array.isArray(state.categories) ? state.categories : [],
      deletedCategories: Array.isArray(state.deletedCategories) ? state.deletedCategories : [],
      categoriesResetAt: Number(state.categoriesResetAt || 0) || 0,
      voiceCommands: state.voiceCommands || Object.assign({}, DEFAULT_VOICE_COMMANDS, { updatedAt: 0 }),
      customCommands: Array.isArray(state.customCommands) ? state.customCommands : [],
      deletedCustomCommandIds: Array.isArray(state.deletedCustomCommandIds)
        ? state.deletedCustomCommandIds
        : [],
      prefs: state.prefs || { autoSave: false, wakeLock: true, darkMode: false, updatedAt: 0 },
      deletedNoteIds: Array.isArray(state.deletedNoteIds) ? state.deletedNoteIds : [],
      replacements: Array.isArray(state.replacements) ? state.replacements : [],
      deletedReplacementIds: Array.isArray(state.deletedReplacementIds)
        ? state.deletedReplacementIds
        : [],
    };
  }

  function normalizeReplacementRule(item) {
    if (!item || typeof item.from !== "string" || typeof item.to !== "string") return null;
    const from = item.from.trim();
    const to = item.to.trim();
    if (!from || !to || from === to) return null;
    return {
      id: String(item.id || "rep-" + Math.random().toString(36).slice(2, 8)),
      from,
      to,
      updatedAt: Number(item.updatedAt || 0) || 0,
    };
  }

  function normalizeCustomCommand(item) {
    if (!item || typeof item.trigger !== "string" || typeof item.output !== "string") return null;
    const trigger = item.trigger.trim();
    const output = item.output;
    if (!trigger || !output.trim()) return null;
    return {
      id: String(item.id || "ccmd-" + Math.random().toString(36).slice(2, 8)),
      trigger,
      output,
      updatedAt: Number(item.updatedAt || 0) || 0,
    };
  }

  function mergeCloudPayloads(localPayload, remotePayload) {
    const remote = remotePayload && typeof remotePayload === "object" ? remotePayload : {};
    const deletedSet = new Set([
      ...(Array.isArray(localPayload.deletedNoteIds) ? localPayload.deletedNoteIds : []),
      ...(Array.isArray(remote.deletedNoteIds) ? remote.deletedNoteIds : []),
    ]);

    const noteMap = new Map();
    const remoteNotes = Array.isArray(remote.notes) ? remote.notes : [];
    const localNotes = Array.isArray(localPayload.notes) ? localPayload.notes : [];

    remoteNotes.forEach((n) => {
      if (!n || !n.id || deletedSet.has(n.id)) return;
      noteMap.set(n.id, n);
    });

    localNotes.forEach((n) => {
      if (!n || !n.id || deletedSet.has(n.id)) return;
      const existing = noteMap.get(n.id);
      if (!existing) {
        noteMap.set(n.id, n);
        return;
      }
      const localTs = Number(n.updatedAt || n.createdAt || 0);
      const remoteTs = Number(existing.updatedAt || existing.createdAt || 0);
      if (localTs >= remoteTs) {
        noteMap.set(n.id, n);
      }
    });

    const notes = Array.from(noteMap.values()).sort(
      (a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)
    );

    const localCatResetAt = Number(localPayload.categoriesResetAt || 0) || 0;
    const remoteCatResetAt = Number(remote.categoriesResetAt || 0) || 0;
    let deletedCatSet;
    if (localCatResetAt !== remoteCatResetAt) {
      const winnerDel =
        localCatResetAt > remoteCatResetAt
          ? localPayload.deletedCategories
          : remote.deletedCategories;
      deletedCatSet = new Set(Array.isArray(winnerDel) ? winnerDel : []);
    } else {
      deletedCatSet = new Set([
        ...(Array.isArray(localPayload.deletedCategories) ? localPayload.deletedCategories : []),
        ...(Array.isArray(remote.deletedCategories) ? remote.deletedCategories : []),
      ]);
    }
    const categoriesResetAt = Math.max(localCatResetAt, remoteCatResetAt);

    const catSet = new Set();
    [
      ...(Array.isArray(localPayload.categories) ? localPayload.categories : []),
      ...(Array.isArray(remote.categories) ? remote.categories : []),
    ].forEach((c) => {
      const name = String(c || "").trim();
      if (name && !deletedCatSet.has(name)) catSet.add(name);
    });
    const categories = catSet.size > 0 ? Array.from(catSet) : DEFAULT_CATEGORIES.slice();

    const localVc =
      localPayload.voiceCommands && typeof localPayload.voiceCommands === "object"
        ? localPayload.voiceCommands
        : {};
    const remoteVc =
      remote.voiceCommands && typeof remote.voiceCommands === "object"
        ? remote.voiceCommands
        : {};
    const localVcTs = Number(localVc.updatedAt || 0) || 0;
    const remoteVcTs = Number(remoteVc.updatedAt || 0) || 0;
    const localVcDiffers = Object.keys(DEFAULT_VOICE_COMMANDS).some(
      (k) => localVc[k] !== undefined && localVc[k] !== DEFAULT_VOICE_COMMANDS[k]
    );
    const remoteVcDiffers = Object.keys(DEFAULT_VOICE_COMMANDS).some(
      (k) => remoteVc[k] !== undefined && remoteVc[k] !== DEFAULT_VOICE_COMMANDS[k]
    );
    let voiceCommandsBase;
    if (localVcTs !== remoteVcTs) {
      voiceCommandsBase = localVcTs > remoteVcTs ? localVc : remoteVc;
    } else if (remoteVcDiffers && !localVcDiffers) {
      voiceCommandsBase = remoteVc;
    } else {
      voiceCommandsBase = Object.assign({}, remoteVc, localVc);
    }
    const voiceCommands = Object.assign({}, DEFAULT_VOICE_COMMANDS, voiceCommandsBase, {
      updatedAt: Math.max(localVcTs, remoteVcTs),
    });

    const localPrefs =
      localPayload.prefs && typeof localPayload.prefs === "object" ? localPayload.prefs : {};
    const remotePrefs =
      remote.prefs && typeof remote.prefs === "object" ? remote.prefs : {};
    const localPrefsTs = Number(localPrefs.updatedAt || 0) || 0;
    const remotePrefsTs = Number(remotePrefs.updatedAt || 0) || 0;
    const localPrefsDiffers =
      localPrefs.autoSave === true ||
      localPrefs.wakeLock === false ||
      localPrefs.darkMode === true;
    const remotePrefsDiffers =
      remotePrefs.autoSave === true ||
      remotePrefs.wakeLock === false ||
      remotePrefs.darkMode === true;
    let winningPrefs;
    if (localPrefsTs !== remotePrefsTs) {
      winningPrefs = localPrefsTs > remotePrefsTs ? localPrefs : remotePrefs;
    } else if (remotePrefsDiffers && !localPrefsDiffers) {
      winningPrefs = remotePrefs;
    } else {
      winningPrefs = Object.assign({}, remotePrefs, localPrefs);
    }
    const prefs = {
      autoSave: typeof winningPrefs.autoSave === "boolean" ? winningPrefs.autoSave : false,
      wakeLock: typeof winningPrefs.wakeLock === "boolean" ? winningPrefs.wakeLock : true,
      darkMode: typeof winningPrefs.darkMode === "boolean" ? winningPrefs.darkMode : false,
      updatedAt: Math.max(localPrefsTs, remotePrefsTs),
    };

    const deletedRepSet = new Set([
      ...(Array.isArray(localPayload.deletedReplacementIds)
        ? localPayload.deletedReplacementIds
        : []),
      ...(Array.isArray(remote.deletedReplacementIds) ? remote.deletedReplacementIds : []),
    ]);

    const repById = new Map();
    const remoteReps = Array.isArray(remote.replacements) ? remote.replacements : [];
    const localReps = Array.isArray(localPayload.replacements) ? localPayload.replacements : [];

    remoteReps.forEach((raw) => {
      const rule = normalizeReplacementRule(raw);
      if (!rule || deletedRepSet.has(rule.id)) return;
      repById.set(rule.id, rule);
    });

    localReps.forEach((raw) => {
      const rule = normalizeReplacementRule(raw);
      if (!rule || deletedRepSet.has(rule.id)) return;
      const existing = repById.get(rule.id);
      if (!existing || rule.updatedAt >= existing.updatedAt) {
        repById.set(rule.id, rule);
      }
    });

    const repByFrom = new Map();
    repById.forEach((rule) => {
      const existing = repByFrom.get(rule.from);
      if (!existing || rule.updatedAt >= existing.updatedAt) {
        repByFrom.set(rule.from, rule);
      }
    });

    const replacements = Array.from(repByFrom.values()).sort(
      (a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0)
    );

    const deletedCustomCmdSet = new Set([
      ...(Array.isArray(localPayload.deletedCustomCommandIds)
        ? localPayload.deletedCustomCommandIds
        : []),
      ...(Array.isArray(remote.deletedCustomCommandIds) ? remote.deletedCustomCommandIds : []),
    ]);

    const ccmdById = new Map();
    const remoteCcmds = Array.isArray(remote.customCommands) ? remote.customCommands : [];
    const localCcmds = Array.isArray(localPayload.customCommands) ? localPayload.customCommands : [];

    remoteCcmds.forEach((raw) => {
      const cmd = normalizeCustomCommand(raw);
      if (!cmd || deletedCustomCmdSet.has(cmd.id)) return;
      ccmdById.set(cmd.id, cmd);
    });

    localCcmds.forEach((raw) => {
      const cmd = normalizeCustomCommand(raw);
      if (!cmd || deletedCustomCmdSet.has(cmd.id)) return;
      const existing = ccmdById.get(cmd.id);
      if (!existing || cmd.updatedAt >= existing.updatedAt) {
        ccmdById.set(cmd.id, cmd);
      }
    });

    const ccmdByTrigger = new Map();
    ccmdById.forEach((cmd) => {
      const existing = ccmdByTrigger.get(cmd.trigger);
      if (!existing || cmd.updatedAt >= existing.updatedAt) {
        ccmdByTrigger.set(cmd.trigger, cmd);
      }
    });

    const customCommands = Array.from(ccmdByTrigger.values()).sort(
      (a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0)
    );

    return {
      notes,
      categories,
      deletedCategories: Array.from(deletedCatSet),
      categoriesResetAt,
      voiceCommands,
      customCommands,
      deletedCustomCommandIds: Array.from(deletedCustomCmdSet),
      prefs,
      deletedNoteIds: Array.from(deletedSet),
      replacements,
      deletedReplacementIds: Array.from(deletedRepSet),
    };
  }

  function applyMergedSyncPayload(merged) {
    state.notes = merged.notes;
    if (!state.selectedNoteId || !state.notes.some((n) => n.id === state.selectedNoteId)) {
      state.selectedNoteId = state.notes[0] ? state.notes[0].id : null;
    }
    saveJSON(STORAGE_KEYS.notes, state.notes);

    state.categories = merged.categories;
    saveJSON(STORAGE_KEYS.categories, state.categories);
    state.deletedCategories = Array.isArray(merged.deletedCategories)
      ? merged.deletedCategories
      : [];
    saveJSON(STORAGE_KEYS.deletedCategories, state.deletedCategories);
    state.categoriesResetAt = Number(merged.categoriesResetAt || 0) || 0;
    saveJSON(STORAGE_KEYS.categoriesResetAt, state.categoriesResetAt);
    if (!state.categories.includes(state.recordCategory)) {
      state.recordCategory = state.categories[0] || "아이디어";
    }

    state.voiceCommands = merged.voiceCommands;
    saveJSON(STORAGE_KEYS.voiceCommands, state.voiceCommands);

    state.customCommands = Array.isArray(merged.customCommands) ? merged.customCommands : [];
    saveJSON(STORAGE_KEYS.customCommands, state.customCommands);

    state.deletedCustomCommandIds = Array.isArray(merged.deletedCustomCommandIds)
      ? merged.deletedCustomCommandIds
      : [];
    saveJSON(STORAGE_KEYS.deletedCustomCommandIds, state.deletedCustomCommandIds);

    if (merged.prefs && typeof merged.prefs === "object") {
      state.prefs = merged.prefs;
      saveJSON(STORAGE_KEYS.prefs, state.prefs);
      applyTheme();
    }

    state.deletedNoteIds = merged.deletedNoteIds;
    saveJSON(STORAGE_KEYS.deletedNoteIds, state.deletedNoteIds);

    state.replacements = Array.isArray(merged.replacements) ? merged.replacements : [];
    if (window.BadacheopTextCorrector) {
      window.BadacheopTextCorrector.saveReplacements(state.replacements);
    }

    state.deletedReplacementIds = Array.isArray(merged.deletedReplacementIds)
      ? merged.deletedReplacementIds
      : [];
    saveJSON(STORAGE_KEYS.deletedReplacementIds, state.deletedReplacementIds);

    renderRecordCategories();
    renderFilterChips();
    renderNotesList();
    renderDesktopEditor();
    renderVoiceCommandBar();
    renderSettings();
  }

  async function syncNonDestructive({ pushToCloud = false } = {}) {
    const remote = await window.BadacheopCloudSync.downloadPayload();
    const local = getLocalSyncPayload();
    const merged = mergeCloudPayloads(local, remote);
    applyMergedSyncPayload(merged);

    if (pushToCloud) {
      await window.BadacheopCloudSync.uploadPayload(merged);
    } else if (!remote) {
      if (
        merged.notes.length > 0 ||
        merged.deletedNoteIds.length > 0 ||
        merged.replacements.length > 0 ||
        merged.deletedReplacementIds.length > 0 ||
        merged.customCommands.length > 0 ||
        merged.deletedCustomCommandIds.length > 0 ||
        merged.deletedCategories.length > 0 ||
        Number(merged.categoriesResetAt || 0) > 0 ||
        Number((merged.voiceCommands && merged.voiceCommands.updatedAt) || 0) > 0 ||
        Number((merged.prefs && merged.prefs.updatedAt) || 0) > 0
      ) {
        await window.BadacheopCloudSync.uploadPayload(merged);
      }
    } else {
      const remoteNoteMap = new Map(
        (Array.isArray(remote.notes) ? remote.notes : [])
          .filter((n) => n && n.id)
          .map((n) => [n.id, n])
      );
      const remoteDel = new Set(
        Array.isArray(remote.deletedNoteIds) ? remote.deletedNoteIds : []
      );
      const remoteCats = new Set(
        Array.isArray(remote.categories) ? remote.categories : []
      );
      const remoteCatDel = new Set(
        Array.isArray(remote.deletedCategories) ? remote.deletedCategories : []
      );
      const remoteCatResetAt = Number(remote.categoriesResetAt || 0) || 0;
      const mergedCatResetAt = Number(merged.categoriesResetAt || 0) || 0;
      const remoteRepMap = new Map(
        (Array.isArray(remote.replacements) ? remote.replacements : [])
          .filter((r) => r && r.id)
          .map((r) => [r.id, r])
      );
      const remoteRepDel = new Set(
        Array.isArray(remote.deletedReplacementIds) ? remote.deletedReplacementIds : []
      );
      const remoteCcmdMap = new Map(
        (Array.isArray(remote.customCommands) ? remote.customCommands : [])
          .filter((c) => c && c.id)
          .map((c) => [c.id, c])
      );
      const remoteCcmdDel = new Set(
        Array.isArray(remote.deletedCustomCommandIds) ? remote.deletedCustomCommandIds : []
      );
      const remoteVcTs = Number((remote.voiceCommands && remote.voiceCommands.updatedAt) || 0);
      const mergedVcTs = Number((merged.voiceCommands && merged.voiceCommands.updatedAt) || 0);
      const remotePrefsTs = Number((remote.prefs && remote.prefs.updatedAt) || 0);
      const mergedPrefsTs = Number((merged.prefs && merged.prefs.updatedAt) || 0);
      const hasLocalAdditions =
        merged.notes.some((n) => {
          const prev = remoteNoteMap.get(n.id);
          return !prev || Number(n.updatedAt || n.createdAt || 0) > Number(prev.updatedAt || prev.createdAt || 0);
        }) ||
        merged.deletedNoteIds.some((id) => !remoteDel.has(id)) ||
        merged.categories.some((c) => !remoteCats.has(c)) ||
        merged.deletedCategories.some((c) => !remoteCatDel.has(c)) ||
        mergedCatResetAt > remoteCatResetAt ||
        mergedVcTs > remoteVcTs ||
        mergedPrefsTs > remotePrefsTs ||
        merged.replacements.some((r) => {
          const prev = remoteRepMap.get(r.id);
          return !prev || prev.to !== r.to || Number(r.updatedAt || 0) > Number(prev.updatedAt || 0);
        }) ||
        merged.deletedReplacementIds.some((id) => !remoteRepDel.has(id)) ||
        merged.customCommands.some((c) => {
          const prev = remoteCcmdMap.get(c.id);
          return (
            !prev ||
            prev.output !== c.output ||
            Number(c.updatedAt || 0) > Number(prev.updatedAt || 0)
          );
        }) ||
        merged.deletedCustomCommandIds.some((id) => !remoteCcmdDel.has(id));
      if (hasLocalAdditions) {
        await window.BadacheopCloudSync.uploadPayload(merged);
      }
    }
    return window.BadacheopCloudSync.getSnapshot();
  }

  async function initCloudSync() {
    if (!window.BadacheopCloudSync) return;
    const snap = await window.BadacheopCloudSync.init();
    renderCloudSyncUI(snap);

    if (snap.signedIn) {
      try {
        const syncedSnap = await syncNonDestructive({ pushToCloud: false });
        renderCloudSyncUI(syncedSnap);
      } catch (_) {
        renderCloudSyncUI(window.BadacheopCloudSync.getSnapshot());
      }
    }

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

    const MANUAL_SYNC_COOLDOWN_MS = 5000;
    let manualSyncInFlight = false;
    let lastManualSyncAt = 0;

    async function runManualCloudSync(pushToCloud) {
      if (manualSyncInFlight) return;
      const elapsed = Date.now() - lastManualSyncAt;
      if (lastManualSyncAt > 0 && elapsed < MANUAL_SYNC_COOLDOWN_MS) {
        const remainSec = Math.ceil((MANUAL_SYNC_COOLDOWN_MS - elapsed) / 1000);
        if (el.cloudSyncMsg) {
          el.cloudSyncMsg.textContent = `잠시 후 다시 시도해 주세요. (${remainSec}초)`;
          el.cloudSyncMsg.classList.remove("error-text");
          el.cloudSyncMsg.hidden = false;
        }
        return;
      }

      manualSyncInFlight = true;
      if (el.cloudUploadBtn) el.cloudUploadBtn.disabled = true;
      if (el.cloudDownloadBtn) el.cloudDownloadBtn.disabled = true;
      if (el.cloudSyncMsg) {
        el.cloudSyncMsg.textContent = pushToCloud ? "클라우드에 올리는 중..." : "클라우드에서 내려받는 중...";
        el.cloudSyncMsg.classList.remove("error-text");
        el.cloudSyncMsg.hidden = false;
      }

      try {
        const next = await syncNonDestructive({ pushToCloud });
        lastManualSyncAt = Date.now();
        renderCloudSyncUI(next);
      } catch (err) {
        renderCloudSyncUI(window.BadacheopCloudSync.getSnapshot());
        if (el.cloudSyncMsg) {
          el.cloudSyncMsg.textContent = err instanceof Error ? err.message : String(err);
          el.cloudSyncMsg.classList.add("error-text");
          el.cloudSyncMsg.hidden = false;
        }
      } finally {
        manualSyncInFlight = false;
        if (el.cloudUploadBtn) el.cloudUploadBtn.disabled = false;
        if (el.cloudDownloadBtn) el.cloudDownloadBtn.disabled = false;
      }
    }

    if (el.cloudUploadBtn) {
      el.cloudUploadBtn.addEventListener("click", () => {
        void runManualCloudSync(true);
      });
    }

    if (el.cloudDownloadBtn) {
      el.cloudDownloadBtn.addEventListener("click", () => {
        void runManualCloudSync(false);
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
          renderCloudSyncUI(window.BadacheopCloudSync.getSnapshot());
          if (el.cloudSyncMsg) {
            el.cloudSyncMsg.textContent = err instanceof Error ? err.message : String(err);
            el.cloudSyncMsg.classList.add("error-text");
            el.cloudSyncMsg.hidden = false;
          }
        }
      });
    }
  }

  /* ---------- Initial Route ---------- */
  function resolveInitialRoute() {
    const path = window.location.pathname || "/";
    if (path === "/settings") {
      switchView("settings", { replace: true });
      return;
    }
    if (path === "/guide") {
      switchView("guide", { replace: true });
      return;
    }
    if (path.startsWith("/note/")) {
      const targetId = decodeURIComponent(path.slice("/note/".length));
      if (targetId && state.notes.some((n) => n.id === targetId)) {
        openNoteModal(targetId, true);
        return;
      }
      switchView("home", { replace: true });
      return;
    }
    switchView("home", { replace: true });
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
    renderAutoSaveToggles();
    updateDictationUI();
    renderNotesList();
    renderDesktopEditor();
    bindEvents();
    resolveInitialRoute();
    initCloudSync();

    try {
      if (localStorage.getItem(ENV_GUIDE_SEEN_KEY) !== "1") {
        openEnvGuideModal();
      }
    } catch (_) {}
  }

  initApp();
})();
