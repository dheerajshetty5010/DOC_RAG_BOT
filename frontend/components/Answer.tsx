"use client";

import ReactMarkdown from "react-markdown";

interface Props {
  text: string;
  sources: string[];
  streaming: boolean;
}

/** An assistant answer: reading-style text, then the documents it came from. */
export default function Answer({ text, sources, streaming }: Props) {
  return (
    <div>
      <div className={`answer ${streaming ? "streaming" : ""}`}>
        {text ? (
          <ReactMarkdown>{text}</ReactMarkdown>
        ) : (
          streaming && (
            <p>
              <span className="sr-only">Writing answer…</span>
            </p>
          )
        )}
      </div>
      {sources.length > 0 && (
        <p className="mt-3 text-[13px] text-ink-soft">
          From{" "}
          {sources.map((s, i) => (
            <span key={s}>
              <mark className="source">{s}</mark>
              {i < sources.length - 1 ? " " : ""}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
