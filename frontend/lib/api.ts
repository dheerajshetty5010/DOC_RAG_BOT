// Client for the Doc Q&A - RAG Agent FastAPI backend.

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");

export type DocumentStatus = "processing" | "ready" | "failed";

export interface DocumentInfo {
  id: number;
  filename: string;
  status: DocumentStatus;
  created_at: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export const ACCEPTED_EXTENSIONS = [".pdf", ".md", ".txt"];
export const MAX_QUESTION_CHARS = 2000;

export class ApiError extends Error {}

const UNREACHABLE = `Can't reach the API at ${API_URL}. Check that the backend is running.`;

/** fetch() that turns network failures into a readable ApiError. */
async function request(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_URL}${path}`, init);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(UNREACHABLE);
  }
}

/** Pull FastAPI's error detail out of a failed response. */
async function errorFrom(res: Response): Promise<ApiError> {
  try {
    const body = await res.json();
    if (typeof body.detail === "string") return new ApiError(body.detail);
    if (Array.isArray(body.detail)) {
      return new ApiError(body.detail.map((d: { msg?: string }) => d.msg).filter(Boolean).join("; "));
    }
  } catch {
    // not JSON
  }
  return new ApiError(`The server returned an error (HTTP ${res.status}).`);
}

export async function listDocuments(): Promise<DocumentInfo[]> {
  const res = await request("/documents");
  if (!res.ok) throw await errorFrom(res);
  return res.json();
}

export async function uploadDocument(file: File): Promise<{ document_id: number }> {
  const form = new FormData();
  form.append("file", file);
  const res = await request("/upload", { method: "POST", body: form });
  if (!res.ok) throw await errorFrom(res);
  return res.json();
}

interface StreamHandlers {
  onSources: (sources: string[]) => void;
  onToken: (text: string) => void;
}

/**
 * Ask a question via POST /ask/stream and feed the Server-Sent Events to the handlers.
 * Resolves on `done`; throws ApiError on HTTP errors or an `error` event.
 */
export async function askStream(
  question: string,
  history: ChatTurn[],
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await request("/ask/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, chat_history: history }),
    signal,
  });
  if (!res.ok || !res.body) throw await errorFrom(res);

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? ""; // last piece may be incomplete
    for (const block of blocks) {
      const event = block.match(/^event: (.*)$/m)?.[1];
      const raw = block.match(/^data: (.*)$/m)?.[1];
      const data = raw ? JSON.parse(raw) : {};
      if (event === "sources") handlers.onSources(data.sources ?? []);
      else if (event === "token") handlers.onToken(data.text ?? "");
      else if (event === "error") throw new ApiError(data.message ?? "The answer stopped partway.");
      else if (event === "done") return;
    }
  }
  throw new ApiError("The connection closed before the answer finished.");
}
