"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

type AssessmentRun = { id: string; createdAt: string };

type ListState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; runs: AssessmentRun[] };

const utcDateTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "UTC",
});

export function AssessmentsList() {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [creationError, setCreationError] = useState(false);
  async function createAssessment() {
    setCreating(true);
    setCreationError(false);
    try {
      const response = await fetch("/api/assessment-runs", {
        method: "POST", headers: { "content-type": "application/json" }, body: "{}",
      });
      if (!response.ok) throw new Error();
      const run: AssessmentRun = await response.json();
      router.push(`/assessments/${run.id}`);
    } catch {
      setCreationError(true);
      setCreating(false);
    }
  }
  const newAssessment = <button type="button" className="photo-primary" disabled={creating}
    onClick={() => void createAssessment()}>{creating ? "Opening…" : "New assessment"}</button>;
  const [state, setState] = useState<ListState>({ status: "loading" });
  const pendingRequest = useRef<AbortController | null>(null);
  const nextAction = useRef<HTMLButtonElement>(null);
  const focusActionWhenReady = useRef(false);

  const loadRuns = useCallback(async () => {
    pendingRequest.current?.abort();
    const request = new AbortController();
    pendingRequest.current = request;
    setState({ status: "loading" });

    try {
      const response = await fetch("/api/assessment-runs", {
        cache: "no-store",
        signal: request.signal,
      });
      if (request.signal.aborted) {
        return;
      }
      if (!response.ok) {
        setState({ status: "error" });
        return;
      }

      const { runs }: { runs: AssessmentRun[] } = await response.json();
      if (!request.signal.aborted) {
        setState({ status: "ready", runs });
      }
    } catch {
      if (!request.signal.aborted) {
        setState({ status: "error" });
      }
    }
  }, []);

  useEffect(() => {
    void loadRuns();
    return () => pendingRequest.current?.abort();
  }, [loadRuns]);

  useEffect(() => {
    if (state.status !== "loading" && focusActionWhenReady.current) {
      nextAction.current?.focus();
      focusActionWhenReady.current = false;
    }
  }, [state]);

  function refresh() {
    focusActionWhenReady.current = true;
    void loadRuns();
  }

  if (state.status === "loading") {
    return (
      <p className="list-panel list-state" role="status">
        Loading assessments…
      </p>
    );
  }

  if (state.status === "error") {
    return (
      <div className="list-panel list-state">
        <p role="alert">Couldn’t load assessments</p>
        <button className="list-action" onClick={refresh} ref={nextAction}>
          Retry
        </button>
      </div>
    );
  }

  if (state.runs.length === 0) {
    return (
      <div className="list-panel list-state" role="status">
        <svg className="empty-icon" viewBox="0 0 64 72" fill="none" aria-hidden="true">
          <path d="M14 5h23l20 20v33a9 9 0 0 1-9 9H14a9 9 0 0 1-9-9V14a9 9 0 0 1 9-9Z" />
          <path d="M37 5v15a5 5 0 0 0 5 5h15" />
        </svg>
        <p>No assessments yet</p>
        {newAssessment}
        {creationError && <p className="photo-error" role="alert">Couldn’t open an assessment.</p>}
      </div>
    );
  }

  return (
    <section className="list-panel" aria-label="Saved assessment runs">
      <div className="list-toolbar">
        {newAssessment}
        {creationError && <p className="photo-error" role="alert">Couldn’t open an assessment.</p>}
        <button className="list-action" onClick={refresh} ref={nextAction}>
          Refresh list
        </button>
      </div>
      <ul className="run-list">
        {state.runs.map((run) => (
          <li key={run.id} className="run-row">
            <time dateTime={run.createdAt}>
              {utcDateTime.format(new Date(run.createdAt))} UTC
            </time>
            <Link className="run-id" href={`/assessments/${run.id}`}>{run.id}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
