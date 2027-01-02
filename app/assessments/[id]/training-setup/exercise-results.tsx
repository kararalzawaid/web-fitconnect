"use client";

import { useEffect, useRef, useState } from "react";
import type { ExerciseLookup, ExerciseLookupLog } from "@/lib/training-setup/exercise-contract";
import { ExerciseCatalog } from "./exercise-catalog";
import { MuscleWikiRequestLog } from "./musclewiki-request-log";

const stopMessages = {
  deadline: "The lookup ran out of time.",
  quota: "MuscleWiki’s request quota was reached.",
  authentication: "MuscleWiki authentication stopped the lookup.",
};

export function ExerciseResults({ path, revision, editing }: { path: string; revision: number; editing: boolean }) {
  const [runs, setRuns] = useState<ExerciseLookupLog[]>([]);
  const [historyState, setHistoryState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [results, setResults] = useState<ExerciseLookup | null>(null);
  const [problem, setProblem] = useState("");
  const [loading, setLoading] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => {
    current.current?.abort();
    current.current = null;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function readHistory() {
      try {
        const response = await fetch(`${path}/exercise-lookup-history`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Request history unavailable");
        const { runs: saved } = await response.json() as { runs: ExerciseLookupLog[] };
        if (controller.signal.aborted) return;
        setRuns((local) => [
          ...local, ...saved.filter((entry) => !local.some(({ id }) => id === entry.id)),
        ].slice(0, 10));
        setHistoryState("ready");
      } catch {
        if (!controller.signal.aborted) setHistoryState("unavailable");
      }
    }

    void readHistory();
    return () => controller.abort();
  }, [path]);

  async function generate() {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setLoading(true);
    setProblem("");
    try {
      const response = await fetch(`${path}/exercise-candidates`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedRevision: revision }),
        cache: "no-store",
        signal: controller.signal,
      });
      const body = await response.json() as Partial<ExerciseLookup>;
      if (current.current !== controller || controller.signal.aborted) return;
      if (response.status === 409) {
        setProblem("Training setup changed. Reload to see the last confirmed setup.");
      } else if ((response.ok || response.status === 503) && body.setupRevision === revision && body.usage && body.lookupLog && body.groups) {
        setResults(body as ExerciseLookup);
        const log = body.lookupLog;
        setRuns((previous) => [log, ...previous.filter(({ id }) => id !== log.id)].slice(0, 10));
      } else {
        setProblem("Couldn’t generate exercises.");
      }
    } catch {
      if (!controller.signal.aborted) setProblem("Couldn’t generate exercises.");
    } finally {
      if (current.current === controller) {
        current.current = null;
        setLoading(false);
      }
    }
  }

  return (
    <section className="training-panel list-panel" aria-label="Exercise lookup">
      <h2>Exercises</h2>
      <button className="photo-primary" type="button" onClick={() => void generate()} disabled={loading}>
        {loading ? "Generating exercises…" : "Generate exercises"}
      </button>

      {problem && <p role="alert">{problem}</p>}
      <MuscleWikiRequestLog runs={runs} state={historyState} />
      {results && (
        <>
          {editing && <p>Based on your last confirmed setup</p>}
          {results.outcome === "provider_unavailable" && <p role="alert">MuscleWiki is unavailable.</p>}
          {results.stopReason && <p>{stopMessages[results.stopReason]}</p>}
          {results.fastApiHandoff?.status === "received" && (
            <p role="status">
              FastAPI received {results.fastApiHandoff.muscleWikiExercises} MuscleWiki exercises and {results.fastApiHandoff.freeExerciseDbRecords} Free Exercise DB records.
            </p>
          )}
          {results.fastApiHandoff?.status === "unavailable" && (
            <p role="alert">Couldn’t send the catalogs to FastAPI.</p>
          )}
          <p>Cached list pages used · {results.cacheHits}</p>
          <ExerciseCatalog key={results.lookupLog.id} path={path} revision={revision} groups={results.groups} />
        </>
      )}
    </section>
  );
}
