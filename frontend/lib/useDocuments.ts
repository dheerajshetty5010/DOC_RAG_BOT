"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, DocumentInfo, listDocuments } from "./api";

const POLL_MS = 2000;

/** Loads /documents, and keeps polling while any document is still processing. */
export function useDocuments() {
  const [documents, setDocuments] = useState<DocumentInfo[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Bumping this re-runs the fetch effect below.
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = (ms: number) => {
      timer = setTimeout(() => setTick((t) => t + 1), ms);
    };

    listDocuments()
      .then((docs) => {
        if (cancelled) return;
        setDocuments(docs);
        setError(null);
        if (docs.some((d) => d.status === "processing")) again(POLL_MS);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : "Couldn't load documents.");
        again(POLL_MS * 3); // keep retrying while the API is down
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tick]);

  return { documents, loaded, error, refresh };
}
