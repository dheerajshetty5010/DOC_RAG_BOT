"use client";

import { useRef, useState } from "react";
import { ACCEPTED_EXTENSIONS, ApiError, DocumentInfo, DocumentStatus, uploadDocument } from "@/lib/api";

interface Props {
  documents: DocumentInfo[];
  loaded: boolean;
  error: string | null;
  onUploaded: () => void;
}

interface UploadIssue {
  filename: string;
  message: string;
}

const STATUS_LABEL: Record<DocumentStatus, string> = {
  processing: "Processing",
  ready: "Ready",
  failed: "Failed",
};

function hasAcceptedExtension(name: string) {
  const lower = name.toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export default function DocumentPanel({ documents, loaded, error, onUploaded }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState<string[]>([]);
  const [issues, setIssues] = useState<UploadIssue[]>([]);

  async function upload(files: File[]) {
    if (!files.length) return;
    setIssues([]);
    for (const file of files) {
      if (!hasAcceptedExtension(file.name)) {
        setIssues((prev) => [...prev, { filename: file.name, message: "Only PDF, Markdown and text files can be added." }]);
        continue;
      }
      setUploading((prev) => [...prev, file.name]);
      try {
        await uploadDocument(file);
        onUploaded();
      } catch (err) {
        const message = err instanceof ApiError ? err.message : "Upload failed.";
        setIssues((prev) => [...prev, { filename: file.name, message }]);
      } finally {
        setUploading((prev) => prev.filter((n) => n !== file.name));
      }
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-6 pb-4">
        <h2 className="font-sans text-[15px] font-semibold text-ink">Documents</h2>
        <p className="mt-1 text-[13px] leading-snug text-ink-soft">
          Answers only use the documents listed here.
        </p>
      </div>

      <div className="px-5">
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            upload(Array.from(e.dataTransfer.files));
          }}
          className={`block cursor-pointer rounded-md border border-dashed px-4 py-5 text-center transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue ${
            dragging ? "border-ink bg-highlight/40" : "border-rule-strong bg-paper hover:border-ink-soft"
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPTED_EXTENSIONS.join(",")}
            className="sr-only"
            onChange={(e) => {
              upload(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
          <span className="block text-[14px] font-medium text-ink">
            Drop files here or <span className="underline decoration-rule-strong underline-offset-2">choose files</span>
          </span>
          <span className="mt-1 block text-[12.5px] text-ink-soft">PDF, Markdown or plain text</span>
        </label>

        {issues.length > 0 && (
          <ul className="mt-3 space-y-1.5" aria-live="polite">
            {issues.map((issue, i) => (
              <li key={i} className="text-[12.5px] leading-snug text-bad">
                <span className="font-medium">{issue.filename}:</span> {issue.message}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-5 min-h-0 flex-1 overflow-y-auto border-t border-rule px-5 py-3">
        {error && <p className="py-2 text-[13px] leading-snug text-bad">{error}</p>}

        {loaded && !error && documents.length === 0 && uploading.length === 0 && (
          <p className="py-2 text-[13px] leading-snug text-ink-soft">
            No documents yet. Add one above to start asking questions.
          </p>
        )}

        <ul>
          {uploading.map((name) => (
            <DocumentRow key={`up-${name}`} filename={name} status="processing" label="Uploading" />
          ))}
          {documents.map((doc) => (
            <DocumentRow key={doc.id} filename={doc.filename} status={doc.status} />
          ))}
        </ul>
      </div>
    </div>
  );
}

function DocumentRow({ filename, status, label }: { filename: string; status: DocumentStatus; label?: string }) {
  return (
    <li className="flex items-center justify-between gap-3 border-b border-rule py-2.5 last:border-b-0">
      <span className="min-w-0 truncate text-[13.5px] text-ink" title={filename}>
        {filename}
      </span>
      <span
        className={`flex shrink-0 items-center gap-1.5 text-[12px] ${
          status === "ready" ? "text-ok" : status === "failed" ? "text-bad" : "text-ink-soft"
        }`}
        title={status === "failed" ? "Processing failed. Check the server log, then upload it again." : undefined}
      >
        <span
          aria-hidden
          className={`size-1.5 rounded-full ${
            status === "ready" ? "bg-ok" : status === "failed" ? "bg-bad" : "bg-ink-soft motion-safe:animate-pulse"
          }`}
        />
        {label ?? STATUS_LABEL[status]}
      </span>
    </li>
  );
}
