"use client";

import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { ApiError, ChatTurn, MAX_QUESTION_CHARS, askStream } from "@/lib/api";
import { useDocuments } from "@/lib/useDocuments";
import DocumentPanel from "./DocumentPanel";
import Answer from "./Answer";

type AnswerStatus = "streaming" | "done" | "stopped" | "error";

interface Exchange {
  id: number;
  question: string;
  answer: string;
  sources: string[];
  status: AnswerStatus;
  error?: string;
}

// The backend only uses the most recent few; this just keeps requests small.
const HISTORY_EXCHANGES = 5;

function buildHistory(exchanges: Exchange[]): ChatTurn[] {
  return exchanges
    .filter((x) => x.status === "done")
    .slice(-HISTORY_EXCHANGES)
    .flatMap((x) => [
      { role: "user" as const, content: x.question },
      { role: "assistant" as const, content: x.answer },
    ]);
}

let nextId = 1;

export default function ChatApp() {
  const { documents, loaded, error: docsError, refresh } = useDocuments();
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState("");
  const [showDocs, setShowDocs] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const readyDocs = documents.filter((d) => d.status === "ready");
  const busy = exchanges.some((x) => x.status === "streaming");
  const canAsk = readyDocs.length > 0 && !busy && draft.trim().length > 0;

  // Follow the answer as it streams, unless the reader has scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [exchanges]);

  // Escape closes the documents drawer on small screens.
  useEffect(() => {
    if (!showDocs) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setShowDocs(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showDocs]);

  function update(id: number, patch: Partial<Exchange> | ((x: Exchange) => Partial<Exchange>)) {
    setExchanges((prev) =>
      prev.map((x) => (x.id === id ? { ...x, ...(typeof patch === "function" ? patch(x) : patch) } : x)),
    );
  }

  async function ask(question: string, previous: Exchange[]) {
    const id = nextId++;
    const history = buildHistory(previous);
    setExchanges([...previous, { id, question, answer: "", sources: [], status: "streaming" }]);
    stickToBottom.current = true;

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await askStream(
        question,
        history,
        {
          onSources: (sources) => update(id, { sources }),
          onToken: (text) => update(id, (x) => ({ answer: x.answer + text })),
        },
        controller.signal,
      );
      update(id, { status: "done" });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        update(id, { status: "stopped" });
      } else {
        update(id, { status: "error", error: err instanceof ApiError ? err.message : "Something went wrong." });
      }
    } finally {
      abortRef.current = null;
      inputRef.current?.focus();
    }
  }

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!canAsk) return;
    const question = draft.trim();
    setDraft("");
    ask(question, exchanges);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  function retry(exchange: Exchange) {
    ask(exchange.question, exchanges.filter((x) => x.id !== exchange.id));
  }

  function newChat() {
    abortRef.current?.abort();
    setExchanges([]);
    setDraft("");
    inputRef.current?.focus();
  }

  const placeholder = !loaded
    ? "Loading documents…"
    : readyDocs.length === 0
      ? "Add a document to start asking questions"
      : "Ask a question about your documents";

  return (
    <div className="flex h-dvh bg-paper text-ink">
      {/* Document sidebar: always visible on wide screens, a drawer on narrow ones */}
      <aside
        id="documents-panel"
        className={`${
          showDocs ? "fixed inset-0 z-20 flex" : "hidden"
        } w-full flex-col border-r border-rule bg-sheet md:static md:z-auto md:flex md:w-80 md:shrink-0`}
      >
        <div className="flex items-center justify-end px-3 pt-3 md:hidden">
          <button
            type="button"
            onClick={() => setShowDocs(false)}
            className="rounded px-3 py-1.5 text-[14px] font-medium text-ink hover:bg-paper"
          >
            Close
          </button>
        </div>
        <div className="min-h-0 flex-1">
          <DocumentPanel documents={documents} loaded={loaded} error={docsError} onUploaded={refresh} />
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3 sm:px-5">
          <h1 className="min-w-0 truncate text-[14px] font-semibold tracking-tight sm:text-[16px]">
            <span aria-hidden="true">🤖</span> DOC Q&amp;A - RAG AGENT
          </h1>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setShowDocs(true)}
              aria-controls="documents-panel"
              aria-label={`Documents (${documents.length})`}
              className="whitespace-nowrap rounded border border-rule-strong px-2.5 py-1.5 text-[13.5px] font-medium sm:px-3 md:hidden"
            >
              <span className="sm:hidden">Docs</span>
              <span className="hidden sm:inline">Documents</span> ({documents.length})
            </button>
            <button
              type="button"
              onClick={newChat}
              disabled={exchanges.length === 0}
              className="whitespace-nowrap rounded border border-rule-strong px-2.5 py-1.5 text-[13.5px] font-medium hover:bg-sheet disabled:opacity-40 disabled:hover:bg-transparent sm:px-3"
            >
              New chat
            </button>
          </div>
        </header>

        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <div className="mx-auto w-full max-w-[46rem] px-5 py-8">
            {exchanges.length === 0 ? (
              <EmptyState loaded={loaded} readyNames={readyDocs.map((d) => d.filename)} />
            ) : (
              <ol className="space-y-10" aria-live="polite">
                {exchanges.map((x) => (
                  <li key={x.id} className="space-y-4">
                    <div className="flex justify-end">
                      <p className="max-w-[85%] whitespace-pre-wrap rounded-lg bg-mine px-4 py-2.5 text-[15px] leading-relaxed text-blue">
                        {x.question}
                      </p>
                    </div>
                    <Answer
                      text={x.answer}
                      sources={x.sources}
                      streaming={x.status === "streaming"}
                    />
                    {x.status === "stopped" && <p className="text-[13px] text-ink-soft">Stopped.</p>}
                    {x.status === "error" && (
                      <div className="flex flex-wrap items-center gap-3 text-[13.5px]">
                        <p className="text-bad">{x.error}</p>
                        <button
                          type="button"
                          onClick={() => retry(x)}
                          disabled={busy}
                          className="rounded border border-rule-strong px-2.5 py-1 font-medium hover:bg-sheet disabled:opacity-40"
                        >
                          Try again
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        <form onSubmit={submit} className="border-t border-rule bg-paper px-5 py-4">
          <div className="mx-auto flex w-full max-w-[46rem] items-end gap-3">
            <label htmlFor="question" className="sr-only">
              Question
            </label>
            <textarea
              id="question"
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              maxLength={MAX_QUESTION_CHARS}
              rows={1}
              disabled={readyDocs.length === 0}
              placeholder={placeholder}
              className="max-h-48 min-h-[2.875rem] flex-1 resize-none rounded-md border border-rule-strong bg-sheet px-4 py-3 text-[15px] leading-snug field-sizing-content placeholder:text-ink-soft focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />
            {busy ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="h-[2.875rem] rounded-md border border-ink px-5 text-[14.5px] font-semibold text-ink hover:bg-sheet"
              >
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canAsk}
                className="h-[2.875rem] rounded-md bg-ink px-5 text-[14.5px] font-semibold text-paper hover:bg-blue disabled:opacity-35 disabled:hover:bg-ink"
              >
                Ask
              </button>
            )}
          </div>
          <p className="mx-auto mt-2 w-full max-w-[46rem] text-[12px] text-ink-soft">
            Enter to send, Shift+Enter for a new line.
          </p>
        </form>
      </main>
    </div>
  );
}

function EmptyState({ loaded, readyNames }: { loaded: boolean; readyNames: string[] }) {
  if (!loaded) return null;
  if (readyNames.length === 0) {
    return (
      <div className="pt-[12vh]">
        <p className="font-serif text-[28px] leading-tight text-ink">Ask questions about your own documents.</p>
        <p className="mt-3 max-w-[34rem] text-[15px] leading-relaxed text-ink-soft">
          Add a PDF, Markdown or text file in the Documents panel. Once it shows Ready, ask anything about it and
          each answer will show which files it came from.
        </p>
      </div>
    );
  }
  return (
    <div className="pt-[12vh]">
      <p className="font-serif text-[28px] leading-tight text-ink">What would you like to know?</p>
      <p className="mt-3 max-w-[34rem] text-[15px] leading-relaxed text-ink-soft">
        Answers come from{" "}
        {readyNames.map((name, i) => (
          <span key={name}>
            <mark className="source">{name}</mark>
            {i < readyNames.length - 2 ? ", " : i === readyNames.length - 2 ? " and " : ""}
          </span>
        ))}
        .
      </p>
    </div>
  );
}
