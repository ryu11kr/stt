(function () {
  "use strict";

  const STORAGE_KEYS = {
    notes: "badacheop_notes_v1",
    categories: "badacheop_categories",
    voiceCommands: "badacheop_voice_commands",
    prefs: "badacheop_prefs_v1",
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

    // Mobile modal
    noteModal: document.getElementById("note-modal"),
    closeModalBtn: document.getElementById("close-modal-btn"),
    modalMeta: document.getElementById("modal-meta"),
    modalAudioBar: document.getElementById("modal-audio-bar"),
    modalAudioPlayBtn: document.getElementById("modal-audio-play-btn"),
    modalAudioPlayIcon: document.getElementById("modal-audio-play-icon"),
    modalAudioPlayLabel: document.getElementById("modal-audio-play-label"),
    modalAudioTime: document.getElementById("modal-audio-time"),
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
    pwaInstallBtn: document.getElementById("pwa-install-btn"),
    pwaInstallGuide: document.getElementById("pwa-install-guide"),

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
    el.viewHome.hidden = !isHome;
    el.viewSettings.hidden = isHome;

    el.navHomeBtn.classList.toggle("is-active", isHome);
    el.navSettingsBtn.classList.toggle("is-active", !isHome);
    el.navHomeBtn.setAttribute("aria-current", isHome ? "page" : "false");
    el.navSettingsBtn.setAttribute("aria-current", !isHome ? "page" : "false");

    const homeIcon = el.navHomeBtn.querySelector(".material-symbols-outlined");
    const settingsIcon = el.navSettingsBtn.querySelector(".material-symbols-outlined");
    if (homeIcon) homeIcon.classList.toggle("icon-filled", isHome);
    if (settingsIcon) settingsIcon.classList.toggle("icon-filled", !isHome);

    el.headerSubtitle.textContent = isHome
      ? "실시간 음성 받아쓰기"
      : "카테고리 및 앱 설정";

    if (!isHome) {
      renderSettings();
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
      el.editorAudioTime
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

  /* ---------- Mobile Modal ---------- */
  function openNoteModal(noteId) {
    const note = state.notes.find((n) => n.id === noteId);
    if (!note) return;
    state.modalNoteId = note.id;
    state.modalCategoryDraft = note.category;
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
      el.modalAudioTime
    );

    const selectModalCat = (cat) => {
      state.modalCategoryDraft = cat;
      renderEditorCatChips(el.modalCatGroup, state.modalCategoryDraft, selectModalCat);
    };
    renderEditorCatChips(el.modalCatGroup, state.modalCategoryDraft, selectModalCat);
    el.noteModal.hidden = false;
  }

  function closeNoteModal() {
    stopAudioPlayback();
    el.noteModal.hidden = true;
    state.modalNoteId = null;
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
      [el.editorAudioPlayIcon, el.editorAudioPlayLabel],
      [el.modalAudioPlayIcon, el.modalAudioPlayLabel],
    ].forEach(([iconEl, labelEl]) => {
      if (iconEl) iconEl.textContent = "play_arrow";
      if (labelEl) labelEl.textContent = "음성 듣기";
    });
  }

  async function refreshAudioBarForNote(noteId, barEl, iconEl, labelEl, timeEl) {
    if (!barEl) return;
    stopAudioPlayback();
    barEl.hidden = true;
    if (!window.BadacheopAudioStore || !noteId) return;
    try {
      const rec = await window.BadacheopAudioStore.getAudio(noteId);
      if (!rec || !rec.blob) return;
      if (iconEl) iconEl.textContent = "play_arrow";
      if (labelEl) labelEl.textContent = "음성 듣기";
      if (timeEl) timeEl.textContent = formatDuration(rec.durationSec || 0);
      barEl.hidden = false;
    } catch (_) {}
  }

  async function toggleAudioPlayback(noteId, iconEl, labelEl, timeEl) {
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
        if (timeEl) {
          const cur = formatDuration(audio.currentTime || 0);
          const tot = formatDuration(
            Number.isFinite(audio.duration) ? audio.duration : rec.durationSec || 0
          );
          timeEl.textContent = `${cur} / ${tot}`;
        }
      });

      audio.addEventListener("ended", () => {
        if (iconEl) iconEl.textContent = "play_arrow";
        if (labelEl) labelEl.textContent = "다시 듣기";
        if (timeEl) timeEl.textContent = formatDuration(rec.durationSec || 0);
      });

      await audio.play();
      if (iconEl) iconEl.textContent = "pause";
      if (labelEl) labelEl.textContent = "일시정지";
    } catch (_) {
      stopAudioPlayback();
    }
  }

  async function startMediaRecorder() {
    if (
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function" ||
      typeof MediaRecorder === "undefined"
    ) {
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (state.dictation.status === "idle") {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
      const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      state.dictation.mediaStream = stream;
      state.dictation.mediaRecorder = recorder;
      state.dictation.audioChunks = [];
      state.dictation.audioMimeType = mimeType || recorder.mimeType || "audio/webm";

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          state.dictation.audioChunks.push(e.data);
        }
      };
      recorder.start(500);
    } catch (_) {
      state.dictation.mediaRecorder = null;
      state.dictation.mediaStream = null;
      state.dictation.audioChunks = [];
    }
  }

  function pauseMediaRecorder() {
    const rec = state.dictation.mediaRecorder;
    if (rec && rec.state === "recording" && typeof rec.pause === "function") {
      try {
        rec.pause();
      } catch (_) {}
    }
  }

  function resumeMediaRecorder() {
    const rec = state.dictation.mediaRecorder;
    if (rec && rec.state === "paused" && typeof rec.resume === "function") {
      try {
        rec.resume();
      } catch (_) {}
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

  function stopMediaRecorderAndCollect() {
    return new Promise((resolve) => {
      const rec = state.dictation.mediaRecorder;
      const mime = state.dictation.audioMimeType || "audio/webm";
      state.dictation.mediaRecorder = null;

      if (!rec || rec.state === "inactive") {
        releaseMediaStream();
        state.dictation.audioChunks = [];
        resolve(null);
        return;
      }

      rec.onstop = () => {
        const chunks = state.dictation.audioChunks.slice();
        state.dictation.audioChunks = [];
        releaseMediaStream();
        if (chunks.length === 0) {
          resolve(null);
          return;
        }
        resolve(new Blob(chunks, { type: mime }));
      };

      try {
        rec.stop();
      } catch (_) {
        releaseMediaStream();
        state.dictation.audioChunks = [];
        resolve(null);
      }
    });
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
        if (state.dictation.status !== "idle") stopAndSaveDictation();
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
    const normalized = transcript.trim().replace(/[.?!,]+$/, "").trim();
    if (!normalized) return null;

    const keys = Object.keys(DEFAULT_VOICE_COMMANDS).filter((k) => k !== "enabled");
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      const trigger = (state.voiceCommands[k] || "").trim();
      if (!trigger) continue;
      if (normalized === trigger || normalized.endsWith(" " + trigger)) {
        const prefix =
          normalized === trigger
            ? ""
            : normalized.slice(0, normalized.length - trigger.length).trim();
        return { action: k, prefix };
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
          const cmd = matchVoiceCommand(piece);
          if (cmd) {
            if (cmd.prefix) {
              const sep =
                state.dictation.committedText &&
                !/[\s\n]$/.test(state.dictation.committedText)
                  ? " "
                  : "";
              state.dictation.committedText += sep + cmd.prefix;
              el.transcriptInput.value = state.dictation.committedText;
            }
            executeVoiceAction(cmd.action);
          } else {
            const trimmed = piece.trim();
            if (trimmed) {
              const sep =
                state.dictation.committedText &&
                !/[\s\n]$/.test(state.dictation.committedText)
                  ? " "
                  : "";
              state.dictation.committedText += sep + trimmed;
            }
          }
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
      if (state.dictation.status === "recording") {
        try {
          rec.start();
        } catch (_) {}
      }
    };

    state.dictation.recognition = rec;
    try {
      rec.start();
    } catch (_) {}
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
    if (state.dictation.wakeLockSentinel) return;
    try {
      const sentinel = await navigator.wakeLock.request("screen");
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
    stopAudioPlayback();
    state.dictation.committedText = el.transcriptInput.value;
    state.dictation.interimText = "";
    state.dictation.elapsedSec = 0;
    state.dictation.status = "recording";
    updateDictationUI();
    startTimer();
    startRecognitionInstance();
    startMediaRecorder();
    requestWakeLock();
  }

  function pauseDictation() {
    state.dictation.status = "paused";
    state.dictation.committedText = el.transcriptInput.value;
    state.dictation.interimText = "";
    stopRecognitionInstance();
    pauseMediaRecorder();
    releaseWakeLock();
    updateDictationUI();
  }

  function resumeDictation() {
    state.dictation.status = "recording";
    state.dictation.committedText = el.transcriptInput.value;
    updateDictationUI();
    startRecognitionInstance();
    resumeMediaRecorder();
    requestWakeLock();
  }

  function cancelDictation() {
    stopRecognitionInstance();
    stopMediaRecorderAndCollect();
    stopTimer();
    releaseWakeLock();
    state.dictation.status = "idle";
    state.dictation.committedText = "";
    state.dictation.interimText = "";
    state.dictation.elapsedSec = 0;
    el.transcriptInput.value = "";
    el.speechNotice.hidden = true;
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
    const duration = state.dictation.elapsedSec;
    const audioPromise = stopMediaRecorderAndCollect();
    stopRecognitionInstance();
    stopTimer();
    releaseWakeLock();
    state.dictation.status = "idle";
    state.dictation.elapsedSec = 0;
    el.speechNotice.hidden = true;
    updateDictationUI();

    if (state.prefs.autoSave || el.transcriptInput.value.trim().length > 0) {
      saveCurrentPadNote(duration, audioPromise);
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
          el.editorAudioTime
        );
      });
    }

    if (el.modalAudioPlayBtn) {
      el.modalAudioPlayBtn.addEventListener("click", () => {
        toggleAudioPlayback(
          state.modalNoteId,
          el.modalAudioPlayIcon,
          el.modalAudioPlayLabel,
          el.modalAudioTime
        );
      });
    }

    // Mobile modal events
    el.closeModalBtn.addEventListener("click", closeNoteModal);
    el.noteModal.addEventListener("click", (e) => {
      if (e.target === el.noteModal) closeNoteModal();
    });
    el.modalBodyInput.addEventListener("input", () => {
      el.modalCharCount.textContent = `${el.modalBodyInput.value.length}자`;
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
        el.copyModalLabel.textContent = "복사";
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
      if (
        document.visibilityState === "visible" &&
        state.dictation.status === "recording" &&
        state.prefs.wakeLock
      ) {
        requestWakeLock();
      }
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

    // PWA update banner
    el.pwaUpdateReloadBtn.addEventListener("click", async () => {
      try {
        sessionStorage.setItem("badacheop_update_complete_pending", "1");
      } catch (_) {}
      el.pwaUpdateBanner.hidden = true;
      if ("caches" in window) {
        try {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        } catch (_) {}
      }
      if (state.swWaiting) {
        state.swWaiting.postMessage({ type: "SKIP_WAITING" });
        setTimeout(() => {
          window.location.reload();
        }, 400);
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

  function hashText(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  async function fetchAssetSignature() {
    const targets = ["./index.html", "./css/styles.css", "./js/app.js"];
    const parts = [];
    for (let i = 0; i < targets.length; i += 1) {
      try {
        const res = await fetch(`${targets[i]}?t=${Date.now()}`, {
          cache: "no-store",
        });
        if (res.ok) {
          const text = await res.text();
          parts.push(`${text.length}:${hashText(text)}`);
        }
      } catch (_) {}
    }
    return parts.join("::");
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
    let baselineSig = await fetchAssetSignature();
    let swReg = null;
    let bannerShown = false;

    function showUpdateBanner() {
      if (bannerShown) return;
      bannerShown = true;
      el.pwaUpdateBanner.hidden = false;
    }

    async function checkForUpdates() {
      try {
        const nextBuild = await fetchBuildVersion();
        const nextSig = await fetchAssetSignature();
        const buildChanged = nextBuild !== currentBuild;
        const assetChanged = Boolean(baselineSig && nextSig && nextSig !== baselineSig);

        if (buildChanged || assetChanged) {
          if (swReg) {
            try {
              await swReg.update();
            } catch (_) {}
          }
          showUpdateBanner();
        }
      } catch (_) {}
    }

    if ("serviceWorker" in navigator) {
      try {
        swReg = await navigator.serviceWorker.register(
          `./sw.js?build=${encodeURIComponent(currentBuild)}`
        );
        if (swReg.waiting) {
          state.swWaiting = swReg.waiting;
          showUpdateBanner();
        }
        swReg.addEventListener("updatefound", () => {
          const nw = swReg.installing;
          if (!nw) return;
          nw.addEventListener("statechange", () => {
            if (nw.state === "installed" && navigator.serviceWorker.controller) {
              state.swWaiting = nw;
              showUpdateBanner();
            }
          });
        });

        let refreshing = false;
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          if (!refreshing) {
            refreshing = true;
            window.location.reload();
          }
        });
      } catch (_) {}
    }

    // Check periodically and when tab regains focus
    setInterval(checkForUpdates, 15000);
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
  }

  initApp();
})();
