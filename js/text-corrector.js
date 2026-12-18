(function () {
  "use strict";

  const STORAGE_KEY = "badacheop_replacements_v1";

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

  /**
   * Apply user-defined word/phrase replacements safely (longest match first).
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
   * Extract low-confidence indicator and alternative transcripts from a final SpeechRecognitionResult.
   */
  function extractSpeechAlternatives(result, formatFn) {
    if (!result || !result[0]) return null;
    const format = typeof formatFn === "function" ? formatFn : (s) => String(s || "").trim();

    const primaryRaw = String(result[0].transcript || "");
    const primary = format(primaryRaw);
    if (!primary) return null;

    const confidence =
      typeof result[0].confidence === "number" ? result[0].confidence : 0;
    const lowConfidence = confidence > 0 && confidence < 0.78;

    const seen = new Set([primary]);
    const alternatives = [];
    const len = Math.min(result.length || 1, 4);
    for (let i = 1; i < len; i += 1) {
      const altItem = result[i];
      if (!altItem || !altItem.transcript) continue;
      const candidate = format(String(altItem.transcript));
      if (!candidate || seen.has(candidate)) continue;
      seen.add(candidate);
      alternatives.push(candidate);
    }

    if (!lowConfidence && alternatives.length === 0) {
      return null;
    }

    return {
      primary,
      confidence,
      lowConfidence,
      alternatives,
    };
  }

  window.BadacheopTextCorrector = {
    STORAGE_KEY,
    loadReplacements,
    saveReplacements,
    applyReplacements,
    extractSpeechAlternatives,
  };
})();
