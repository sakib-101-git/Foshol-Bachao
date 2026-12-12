/**
 * Small Gemini API client (Google AI Studio key). Uses the REST API directly
 * so no SDK is needed. The key goes in a header, never in the URL, so it
 * does not end up in logs.
 */

class GeminiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'GeminiError';
    this.status = status;
  }
}

function createGemini({ apiKey, model, baseUrl }, fetchImpl = globalThis.fetch) {
  const configured = Boolean(apiKey);

  function url(method, query = '') {
    return `${baseUrl}/models/${encodeURIComponent(model)}:${method}${query}`;
  }

  async function post(method, body, { query = '', timeoutMs = 30000 } = {}) {
    if (!configured) throw new GeminiError('GEMINI_API_KEY not set', 503);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url(method, query), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let message = `Gemini request failed (${res.status})`;
        try {
          message = JSON.parse(text).error?.message || message;
        } catch {}
        throw new GeminiError(message, res.status);
      }
      return res;
    } catch (err) {
      if (err.name === 'AbortError') throw new GeminiError('Gemini request timed out', 504);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  // Joins the text parts of a response. Streamed chunks are not trimmed,
  // because the spaces between words often sit at a chunk's edge.
  function textOf(json, { trim = true } = {}) {
    const parts = json?.candidates?.[0]?.content?.parts || [];
    const text = parts.filter((p) => !p.thought).map((p) => p.text || '').join('');
    return trim ? text.trim() : text;
  }

  /** One-shot text (or multimodal) generation. Returns the reply text. */
  async function generateText(parts, { temperature = 0.7, maxOutputTokens = 2048, timeoutMs } = {}) {
    const res = await post(
      'generateContent',
      { contents: [{ role: 'user', parts }], generationConfig: { temperature, maxOutputTokens } },
      { timeoutMs }
    );
    return textOf(await res.json());
  }

  /** Generation constrained to a JSON schema. Returns the parsed object. */
  async function generateJson(parts, schema, { temperature = 0.2, maxOutputTokens = 4096, timeoutMs } = {}) {
    const res = await post(
      'generateContent',
      {
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature,
          maxOutputTokens,
          responseMimeType: 'application/json',
          responseSchema: schema,
        },
      },
      { timeoutMs }
    );
    const text = textOf(await res.json());
    try {
      return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    } catch {
      throw new GeminiError('Gemini returned an unreadable answer', 502);
    }
  }

  /**
   * Streams text chunks. Calls onChunk(text) for each piece and resolves with
   * the full text when the stream ends.
   */
  async function streamText(parts, onChunk, { temperature = 0.7, maxOutputTokens = 2048, timeoutMs = 60000 } = {}) {
    const res = await post(
      'streamGenerateContent',
      { contents: [{ role: 'user', parts }], generationConfig: { temperature, maxOutputTokens } },
      { query: '?alt=sse', timeoutMs }
    );
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';
    const handleLine = (line) => {
      if (!line.startsWith('data:')) return;
      const raw = line.slice(5).trim();
      if (!raw || raw === '[DONE]') return;
      let json;
      try {
        json = JSON.parse(raw);
      } catch {
        return;
      }
      const piece = textOf(json, { trim: false });
      if (piece) {
        full += piece;
        onChunk(piece);
      }
    };
    for await (const chunk of res.body) {
      buffer += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      lines.forEach(handleLine);
    }
    if (buffer) handleLine(buffer);
    return full;
  }

  return { configured, model, generateText, generateJson, streamText };
}

/** Turn "data:image/png;base64,AAAA" or bare base64 into Gemini inline data. */
function inlineData(dataUrlOrBase64, fallbackMime = 'image/jpeg') {
  const match = /^data:([^;]+);base64,(.*)$/s.exec(dataUrlOrBase64 || '');
  if (match) return { inlineData: { mimeType: match[1], data: match[2] } };
  return { inlineData: { mimeType: fallbackMime, data: dataUrlOrBase64 } };
}

module.exports = { createGemini, inlineData, GeminiError };
