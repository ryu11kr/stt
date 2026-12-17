export const config = {
  api: {
    bodyParser: false,
  },
};

const MAX_BYTES = 15 * 1024 * 1024;

function resolveWhisperTarget() {
  const customUrl = (
    process.env.WHISPER_API_URL ||
    process.env.STT_WHISPER_URL ||
    ""
  ).trim();
  const customKey = (
    process.env.WHISPER_API_KEY ||
    process.env.STT_WHISPER_API_KEY ||
    ""
  ).trim();
  if (customUrl) {
    return {
      url: customUrl,
      apiKey: customKey || (process.env.OPENAI_API_KEY || "").trim(),
      mode: "custom",
    };
  }

  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  if (groqKey) {
    return {
      url: "https://api.groq.com/openai/v1/audio/transcriptions",
      apiKey: groqKey,
      mode: "groq",
    };
  }

  const openaiKey = (process.env.OPENAI_API_KEY || "").trim();
  if (openaiKey) {
    return {
      url: "https://api.openai.com/v1/audio/transcriptions",
      apiKey: openaiKey,
      mode: "openai",
    };
  }

  return { url: "", apiKey: "", mode: "none" };
}

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  const target = resolveWhisperTarget();

  if (req.method === "GET") {
    return res.status(200).json({
      configured: Boolean(target.url),
      mode: target.mode,
      model: (process.env.WHISPER_MODEL || "").trim() || null,
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "GET or POST only" });
  }

  if (!target.url) {
    return res.status(503).json({
      error: "WHISPER_NOT_CONFIGURED",
      message: "서버에 WHISPER_API_URL 환경 변수가 설정되지 않았습니다.",
    });
  }

  const contentType = req.headers["content-type"] || "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return res.status(400).json({ error: "multipart/form-data required" });
  }

  try {
    const rawBody = await readRawBody(req, MAX_BYTES);
    const headers = { "Content-Type": contentType };
    if (target.apiKey) {
      headers.Authorization = `Bearer ${target.apiKey}`;
    }

    const upstream = await fetch(target.url, {
      method: "POST",
      headers,
      body: rawBody,
    });

    const upstreamType = upstream.headers.get("content-type") || "";
    const bodyText = await upstream.text();

    if (!upstream.ok) {
      return res.status(upstream.status).json({
        error: "UPSTREAM_ERROR",
        status: upstream.status,
        detail: bodyText.slice(0, 300),
      });
    }

    if (upstreamType.includes("json")) {
      try {
        const parsed = JSON.parse(bodyText);
        const text =
          (parsed &&
            (parsed.text ??
              parsed.transcript ??
              (parsed.result && parsed.result.text))) ||
          "";
        return res.status(200).json({ text: String(text).trim() });
      } catch (_) {}
    }

    return res.status(200).json({ text: bodyText.trim() });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const code = msg === "Payload too large" ? 413 : 502;
    return res.status(code).json({ error: msg });
  }
}
