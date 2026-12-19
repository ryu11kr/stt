(function () {
  "use strict";

  const STORAGE_KEY = "badacheop_replacements_v1";

  const CHOSEONG = [
    "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ",
    "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
  ];
  const JUNGSEONG = [
    "ㅏ", "ㅐ", "ㅑ", "ㅒ", "ㅓ", "ㅔ", "ㅕ", "ㅖ", "ㅗ", "ㅘ",
    "ㅙ", "ㅚ", "ㅛ", "ㅜ", "ㅝ", "ㅞ", "ㅟ", "ㅠ", "ㅡ", "ㅢ", "ㅣ",
  ];
  const JONGSEONG = [
    "", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ",
    "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ",
    "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
  ];

  const PARTICLE_SUFFIXES = [
    "으로", "에서", "까지", "부터", "처럼", "보다",
    "은", "는", "이", "가", "을", "를", "에", "로", "와", "과", "도", "만", "의",
  ];

  function loadReplacements() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item) => item && typeof item.from === "string" && typeof item.to === "string")
        .map((item) => ({
          id: String(item.id || "rep-" + Math.random().toString(36).slice(2, 8)),
          from: item.from.trim(),
          to: item.to.trim(),
          updatedAt: Number(item.updatedAt || 0) || 0,
        }))
        .filter((item) => item.from.length > 0 && item.from !== item.to);
    } catch (_) {
      return [];
    }
  }

  function saveReplacements(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.isArray(list) ? list : []));
    } catch (_) {}
  }

  function toJamoString(str) {
    let out = "";
    for (let i = 0; i < str.length; i += 1) {
      const code = str.charCodeAt(i);
      if (code >= 0xac00 && code <= 0xd7a3) {
        const offset = code - 0xac00;
        const cho = Math.floor(offset / 588);
        const jung = Math.floor((offset % 588) / 28);
        const jong = offset % 28;
        out += CHOSEONG[cho] + JUNGSEONG[jung] + JONGSEONG[jong];
      } else {
        out += str[i];
      }
    }
    return out;
  }

  function editDistance(a, b) {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    const dp = new Array(n + 1);
    for (let j = 0; j <= n; j += 1) dp[j] = j;
    for (let i = 1; i <= m; i += 1) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= n; j += 1) {
        const temp = dp[j];
        if (a[i - 1] === b[j - 1]) {
          dp[j] = prev;
        } else {
          dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
        }
        prev = temp;
      }
    }
    return dp[n];
  }

  /**
   * Apply exact user-defined word/phrase replacements (longest match first).
   */
  function applyReplacements(text, list) {
    let out = String(text || "");
    if (!out || !Array.isArray(list) || list.length === 0) return out;

    const sorted = list
      .filter((item) => item && item.from)
      .slice()
      .sort((a, b) => b.from.length - a.from.length);

    for (const rule of sorted) {
      if (!rule.from || !out.includes(rule.from)) continue;
      out = out.split(rule.from).join(rule.to);
    }
    return out;
  }

  /**
   * Match near-homophone Hangul tokens against registered custom target words (rule.to).
   */
  function applyFuzzyDictionary(text, list) {
    if (!text || !Array.isArray(list) || list.length === 0) return text;

    const targets = [];
    const seen = new Set();
    for (const rule of list) {
      const target = rule && typeof rule.to === "string" ? rule.to.trim() : "";
      if (!target || seen.has(target)) continue;
      if (!/^[가-힣]{2,12}$/.test(target)) continue;
      seen.add(target);
      targets.push({
        word: target,
        jamo: toJamoString(target),
        firstCho: toJamoString(target[0])[0],
      });
    }
    if (targets.length === 0) return text;

    return text.replace(/([가-힣]{2,14})([.,!?]?)(?=\s|$)/g, (full, token, punct) => {
      let stem = token;
      let suffix = "";
      for (const p of PARTICLE_SUFFIXES) {
        if (token.length > p.length + 1 && token.endsWith(p)) {
          stem = token.slice(0, token.length - p.length);
          suffix = p;
          break;
        }
      }

      if (seen.has(stem)) return full;
      const stemJamo = toJamoString(stem);
      const stemFirstCho = stemJamo[0];

      let best = null;
      let bestDist = Infinity;

      for (const t of targets) {
        if (stem.length === 2) {
          if (t.word.length !== 2) continue;
          const d = editDistance(stemJamo, t.jamo);
          if (d <= 1 && d < bestDist) {
            bestDist = d;
            best = t.word;
          }
        } else {
          if (Math.abs(stem.length - t.word.length) > 1) continue;
          const maxDist = t.word.length >= 3 && stemFirstCho === t.firstCho ? 2 : 1;
          const d = editDistance(stemJamo, t.jamo);
          if (d <= maxDist && d < bestDist) {
            bestDist = d;
            best = t.word;
          }
        }
      }

      return best ? best + suffix + punct : full;
    });
  }

  /**
   * Fix unambiguous Korean particle mismatches based on final consonant (batchim).
   */
  function fixKoreanParticles(text) {
    if (!text) return text;
    return text.replace(/([가-힣]+)(는|를|으로)(?=\s|[.,!?]|$)/g, (full, stem, particle) => {
      const lastCode = stem.charCodeAt(stem.length - 1);
      if (lastCode < 0xac00 || lastCode > 0xd7a3) return full;
      const jong = (lastCode - 0xac00) % 28;
      const hasBatchim = jong !== 0;

      if (particle === "는" && hasBatchim) return stem + "은";
      if (particle === "를" && hasBatchim) return stem + "을";
      if (particle === "으로" && stem.length >= 2 && (!hasBatchim || jong === 8)) {
        return stem + "로";
      }
      return full;
    });
  }

  /**
   * Remove accidental immediate duplicate words from speech stutter (2+ chars).
   */
  function dedupeRepeatedWords(text) {
    if (!text) return text;
    return text.replace(/(^|\s)([가-힣A-Za-z0-9]{2,})\s+\2(?=\s|[.,!?]|$)/g, "$1$2");
  }

  /**
   * Full local Korean correction pipeline (zero external API cost).
   */
  function correctText(text, list) {
    let out = String(text || "");
    if (!out) return out;
    out = applyReplacements(out, list);
    out = applyFuzzyDictionary(out, list);
    out = fixKoreanParticles(out);
    out = dedupeRepeatedWords(out);
    return out;
  }

  window.BadacheopTextCorrector = {
    STORAGE_KEY,
    loadReplacements,
    saveReplacements,
    applyReplacements,
    correctText,
  };
})();
