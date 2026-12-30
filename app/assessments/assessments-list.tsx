"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

type AssessmentRun = {
  id: string;
  createdAt: string;
  status: "draft" | "saved";
  savedAt: string | null;
  mode: "mock" | "live" | null;
};

type ListState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; runs: AssessmentRun[]; pendingPhotoCleanups: number };

const utcDateTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "UTC",
});

export function AssessmentsList() {
  const router = useRouter();
  const [deletion, setDeletion] = useState<"pending" | "complete" | null>(null);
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

  const loadRuns = useCallback(async (background = false) => {
    pendingRequest.current?.abort();
    const request = new AbortController();
    pendingRequest.current = request;
    if (!background) setState({ status: "loading" });

    try {
      const response = await fetch("/api/assessment-runs", {
        cache: "no-store",
        signal: request.signal,
      });
      if (request.signal.aborted) {
        return;
      }
      if (!response.ok) {
        if (!background) setState({ status: "error" });
        return;
      }

      const { runs, pendingPhotoCleanups }: {
        runs: AssessmentRun[]; pendingPhotoCleanups: number;
      } = await response.json();
      if (!request.signal.aborted) {
        setState({ status: "ready", runs, pendingPhotoCleanups });
      }
    } catch {
      if (!request.signal.aborted) {
        if (!background) setState({ status: "error" });
      }
    }
  }, []);

  useEffect(() => {
    void loadRuns();
    return () => pendingRequest.current?.abort();
  }, [loadRuns]);

  const pendingPhotoCleanups = state.status === "ready" ? state.pendingPhotoCleanups : 0;
  useEffect(() => {
    if (!pendingPhotoCleanups) return;
    const timer = setInterval(() => void loadRuns(true), 5000);
    return () => clearInterval(timer);
  }, [loadRuns, pendingPhotoCleanups]);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("deleted");
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function readDeletion() {
      try {
        const response = await fetch(`/api/assessment-runs/${encodeURIComponent(id!)}/deletion-status`, {
          cache: "no-store", signal: controller.signal,
        });
        if (response.status === 404) return;
        if (response.ok) {
          const { status } = await response.json();
          if (controller.signal.aborted) return;
          setDeletion(status);
          if (status === "complete") {
            void loadRuns(true);
            return;
          }
        }
      } catch {
        // Keep displaying the last confirmed state while the network recovers.
      }
      if (!controller.signal.aborted) timer = setTimeout(readDeletion, 4000);
    }
    void readDeletion();
    return () => { controller.abort(); clearTimeout(timer); };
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

  const cleanupNotice = deletion === "complete"
    ? <p role="status">{pendingPhotoCleanups ? "Photos deleted. Other photo cleanup pending." : "Photos deleted."}</p>
    : pendingPhotoCleanups || deletion === "pending"
      ? <p role="status">Assessment removed. Photo cleanup pending.</p>
      : null;

  if (state.runs.length === 0) {
    return (
      <div className="list-panel list-state" role="status">
        <svg className="empty-icon" viewBox="0 0 64 72" fill="none" aria-hidden="true">
          <path d="M14 5h23l20 20v33a9 9 0 0 1-9 9H14a9 9 0 0 1-9-9V14a9 9 0 0 1 9-9Z" />
          <path d="M37 5v15a5 5 0 0 0 5 5h15" />
        </svg>
        {cleanupNotice}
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
      {cleanupNotice && <div className="assessment-cleanup-notice">{cleanupNotice}</div>}
      <ul className="run-list">
        {state.runs.map((run) => (
          <li key={run.id} className="run-row">
            <time dateTime={run.savedAt ?? run.createdAt}>
              {utcDateTime.format(new Date(run.savedAt ?? run.createdAt))} UTC
            </time>
            <span>{run.status === "draft" ? "Draft" : run.mode === "mock" ? "Saved mock" : "Saved"}</span>
            <Link className="run-id" href={`/assessments/${run.id}`}>{run.id}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
