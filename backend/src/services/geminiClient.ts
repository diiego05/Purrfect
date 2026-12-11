export type GeminiEmbeddingTaskType =
  | 'RETRIEVAL_DOCUMENT'
  | 'RETRIEVAL_QUERY';

export interface GeminiHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

export interface GeminiChatRequest {
  systemInstruction: string;
  prompt: string;
  history?: GeminiHistoryTurn[];
  temperature?: number;
  maxOutputTokens?: number;
}

export interface GeminiClientAdapter {
  isConfigured: () => boolean;
  getChatModel: () => string;
  getEmbeddingModel: () => string;
  embedText: (
    text: string,
    taskType?: GeminiEmbeddingTaskType,
  ) => Promise<number[] | null>;
  embedBatch: (
    texts: string[],
    taskType?: GeminiEmbeddingTaskType,
  ) => Promise<Array<number[] | null>>;
  generateChatAnswer: (req: GeminiChatRequest) => Promise<string>;
  streamChatAnswer: (req: GeminiChatRequest) => AsyncGenerator<string>;
}

export const RAG_EMBEDDING_DIMENSIONS = 768;
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export function isValidGeminiKey(rawKey?: string): boolean {
  if (!rawKey) return false;
  const trimmed = rawKey.trim();
  if (!trimmed) return false;
  if (
    trimmed === 'AIzaSy_YOUR_GEMINI_API_KEY_HERE' ||
    trimmed.startsWith('AIzaSy_YOUR_') ||
    trimmed.includes('YOUR_GEMINI_API_KEY')
  ) {
    return false;
  }
  return true;
}

export function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY;
  return isValidGeminiKey(key) ? key!.trim() : null;
}

export function getGeminiChatModel(): string {
  const raw = (process.env.GEMINI_CHAT_MODEL || '').trim();
  return raw || 'gemini-2.5-flash';
}

export function getGeminiEmbeddingModel(): string {
  const raw = (process.env.GEMINI_EMBEDDING_MODEL || '').trim();
  return raw || 'gemini-embedding-001';
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function buildContents(req: GeminiChatRequest) {
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> =
    [];
  if (req.history && req.history.length > 0) {
    for (const turn of req.history) {
      if (turn.text && turn.text.trim()) {
        contents.push({
          role: turn.role,
          parts: [{ text: turn.text.trim() }],
        });
      }
    }
  }
  contents.push({
    role: 'user',
    parts: [{ text: req.prompt }],
  });
  return contents;
}

function extractTextFromCandidatePayload(payload: unknown): string {
  const data = payload as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  return (
    data?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || '')
      .join('') || ''
  );
}

const defaultAdapter: GeminiClientAdapter = {
  isConfigured: () => Boolean(getGeminiApiKey()),
  getChatModel: getGeminiChatModel,
  getEmbeddingModel: getGeminiEmbeddingModel,

  async embedText(
    text: string,
    taskType: GeminiEmbeddingTaskType = 'RETRIEVAL_QUERY',
  ): Promise<number[] | null> {
    const apiKey = getGeminiApiKey();
    if (!apiKey) return null;
    const cleanText = text.trim();
    if (!cleanText) return null;

    const model = getGeminiEmbeddingModel();
    const endpoint = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:embedContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: `models/${model}`,
          content: { parts: [{ text: cleanText.slice(0, 8000) }] },
          taskType,
          outputDimensionality: RAG_EMBEDDING_DIMENSIONS,
        }),
      },
      15000,
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        `Gemini embedContent failed (${res.status}): ${errBody.slice(0, 200)}`,
      );
    }

    const data = (await res.json()) as {
      embedding?: { values?: number[] };
    };
    const values = data?.embedding?.values;
    if (!Array.isArray(values) || values.length === 0) {
      return null;
    }
    return values;
  },

  async embedBatch(
    texts: string[],
    taskType: GeminiEmbeddingTaskType = 'RETRIEVAL_DOCUMENT',
  ): Promise<Array<number[] | null>> {
    const apiKey = getGeminiApiKey();
    if (!apiKey || texts.length === 0) {
      return texts.map(() => null);
    }

    const model = getGeminiEmbeddingModel();
    const batchSize = 50;
    const results: Array<number[] | null> = [];

    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize);
      const endpoint = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:batchEmbedContents?key=${encodeURIComponent(apiKey)}`;

      try {
        const res = await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              requests: slice.map((item) => ({
                model: `models/${model}`,
                content: { parts: [{ text: item.trim().slice(0, 8000) }] },
                taskType,
                outputDimensionality: RAG_EMBEDDING_DIMENSIONS,
              })),
            }),
          },
          25000,
        );

        if (res.ok) {
          const data = (await res.json()) as {
            embeddings?: Array<{ values?: number[] }>;
          };
          const vectors = data.embeddings || [];
          for (let j = 0; j < slice.length; j += 1) {
            const vals = vectors[j]?.values;
            results.push(
              Array.isArray(vals) && vals.length > 0 ? vals : null,
            );
          }
          continue;
        }
      } catch (err) {
        console.warn('[GeminiClient] batchEmbedContents fallback:', err);
      }

      // Fallback sang từng request nếu batchEmbedContents không thành công
      for (const text of slice) {
        try {
          const vec = await defaultAdapter.embedText(text, taskType);
          results.push(vec);
        } catch {
          results.push(null);
        }
      }
    }

    return results;
  },

  async generateChatAnswer(req: GeminiChatRequest): Promise<string> {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

    const model = getGeminiChatModel();
    const endpoint = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.systemInstruction }] },
          contents: buildContents(req),
          generationConfig: {
            temperature: req.temperature ?? 0.25,
            maxOutputTokens: req.maxOutputTokens ?? 1024,
          },
        }),
      },
      25000,
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        `Gemini generateContent failed (${res.status}): ${errBody.slice(0, 200)}`,
      );
    }

    const payload = await res.json();
    const text = extractTextFromCandidatePayload(payload).trim();
    if (!text) {
      throw new Error('Gemini returned empty response');
    }
    return text;
  },

  async *streamChatAnswer(req: GeminiChatRequest): AsyncGenerator<string> {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

    const model = getGeminiChatModel();
    const endpoint = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

    const res = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.systemInstruction }] },
          contents: buildContents(req),
          generationConfig: {
            temperature: req.temperature ?? 0.25,
            maxOutputTokens: req.maxOutputTokens ?? 1024,
          },
        }),
      },
      30000,
    );

    if (!res.ok || !res.body) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        `Gemini streamGenerateContent failed (${res.status}): ${errBody.slice(0, 200)}`,
      );
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let yieldedAny = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || '';

      for (const rawEvent of events) {
        const dataLines = rawEvent
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .filter(Boolean);

        for (const dataStr of dataLines) {
          if (dataStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(dataStr);
            const delta = extractTextFromCandidatePayload(parsed);
            if (delta) {
              yieldedAny = true;
              yield delta;
            }
          } catch {
            // Bỏ qua chunk JSON chưa hoàn chỉnh
          }
        }
      }
    }

    if (buffer.trim().startsWith('data:')) {
      const dataStr = buffer.trim().slice(5).trim();
      if (dataStr && dataStr !== '[DONE]') {
        try {
          const parsed = JSON.parse(dataStr);
          const delta = extractTextFromCandidatePayload(parsed);
          if (delta) {
            yieldedAny = true;
            yield delta;
          }
        } catch {
          // ignore trailing partial chunk
        }
      }
    }

    if (!yieldedAny) {
      throw new Error('Gemini SSE stream produced no text');
    }
  },
};

let activeAdapter: GeminiClientAdapter = defaultAdapter;

export function getGeminiClient(): GeminiClientAdapter {
  return activeAdapter;
}

export function setGeminiClientForTest(
  adapter: GeminiClientAdapter | null,
): void {
  activeAdapter = adapter || defaultAdapter;
}
