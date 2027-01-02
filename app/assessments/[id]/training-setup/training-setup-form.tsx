"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  experienceLabels,
  goalLabels,
  muscleGroupLabels,
  muscleGroups,
  priorityForGroup,
  setGroupPriority,
  type ConfirmedSetup,
  type PlannerInputs,
  type Priorities,
  type SetupDraft,
  type SetupResponse,
} from "@/lib/training-setup/contract";
import { groupSections } from "@/lib/physique/sections";
import { emptyWeek } from "@/lib/training-setup/week";
import type { SavedAssessment } from "../saved-assessment";
import { TrainingSetupReview } from "./training-setup-review";
import { TrainingWeek } from "./training-week";
import { ExerciseResults } from "./exercise-results";

class SetupRequestError extends Error {
  constructor(readonly status: number) {
    super(`Training setup request failed (${status})`);
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, cache: "no-store" });
  if (!response.ok) throw new SetupRequestError(response.status);
  return response.json();
}

function isUnavailable(error: unknown) {
  return error instanceof SetupRequestError && error.status === 404;
}

type InitialSetup = {
  assessment: SavedAssessment;
  draft: SetupDraft;
  revision: number;
};

export function TrainingSetupForm({ id }: { id: string }) {
  const path = `/api/assessment-runs/${encodeURIComponent(id)}`;
  const [initial, setInitial] = useState<InitialSetup | null>(null);
  const [problem, setProblem] = useState<"missing" | "load" | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const browserRequest = new AbortController();
    const options = { signal: browserRequest.signal };

    async function load() {
      try {
        const [detail, { setup }] = await Promise.all([
          requestJson<{ assessment: SavedAssessment | null }>(path, options),
          requestJson<SetupResponse>(`${path}/training-setup`, options),
        ]);
        if (!detail.assessment) {
          if (!options.signal.aborted) setProblem("missing");
          return;
        }
        const draft = setup?.inputs ?? {
          priorities: await requestJson<Priorities>(`${path}/training-priorities`, options),
          sessionMinutes: 45,
          goal: "general_strength",
          experience: "beginner",
          equipment: "standard_gym",
          week: emptyWeek(),
        } satisfies SetupDraft;
        if (!options.signal.aborted) {
          setInitial({ assessment: detail.assessment, draft, revision: setup?.revision ?? 0 });
        }
      } catch (error) {
        if (options.signal.aborted) return;
        setProblem(isUnavailable(error) || (error instanceof SetupRequestError && error.status === 409)
          ? "missing" : "load");
      }
    }

    void load();
    return () => browserRequest.abort();
  }, [path, attempt]);

  if (problem === "missing") return <p role="alert">Training setup requires an available saved assessment.</p>;
  if (problem === "load") {
    return (
      <>
        <p role="alert">Couldn’t load training setup.</p>
        <button type="button" className="list-action" onClick={() => { setProblem(null); setAttempt(attempt + 1); }}>
          Retry
        </button>
      </>
    );
  }
  if (!initial) return <p role="status">Loading training setup…</p>;

  return <TrainingSetupEditor path={path} initial={initial} />;
}

function TrainingSetupEditor({ path, initial }: { path: string; initial: InitialSetup }) {
  const [draft, setDraft] = useState(initial.draft);
  const [revision, setRevision] = useState(initial.revision);
  const [confirmedRevision, setConfirmedRevision] = useState(initial.revision);
  const [review, setReview] = useState<PlannerInputs | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [latest, setLatest] = useState<{ setup: ConfirmedSetup | null } | null>(null);
  const viewHeading = useRef<HTMLHeadingElement>(null);
  const returningToEditor = useRef(false);
  const assigned = draft.week.filter((groups) => groups.length > 0).length;

  useEffect(() => {
    if (review || confirmed || returningToEditor.current) {
      viewHeading.current?.focus();
      returningToEditor.current = false;
    }
  }, [review, confirmed]);

  function update<K extends keyof SetupDraft>(key: K, value: SetupDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function openReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (assigned === 0) return;
    if (!Number.isInteger(draft.sessionMinutes) || draft.sessionMinutes < 15 || draft.sessionMinutes > 120) return;
    setProblem("");
    setConfirmed(false);
    setReview({ ...draft, trainingDays: assigned });
  }

  function editSetup() {
    returningToEditor.current = true;
    setProblem("");
    setConfirmed(false);
    setReview(null);
  }

  function useLatestSetup() {
    if (!latest) return;
    if (latest.setup) setDraft(latest.setup.inputs);
    setRevision(latest.setup?.revision ?? 0);
    setLatest(null);
    editSetup();
  }

  async function confirmInputs() {
    if (saving || confirmed || review === null || latest) return;
    setSaving(true);
    setProblem("");
    try {
      const { setup } = await requestJson<SetupResponse>(`${path}/training-setup/confirm`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedRevision: revision, inputs: review }),
      });
      if (!setup) throw new Error("Missing confirmed planner inputs");
      setDraft(setup.inputs);
      setRevision(setup.revision);
      setConfirmedRevision(setup.revision);
      setReview(setup.inputs);
      setConfirmed(true);
    } catch (error) {
      if (isUnavailable(error)) {
        setUnavailable(true);
      } else if (error instanceof SetupRequestError && error.status === 409) {
        try {
          const current = await requestJson<SetupResponse>(`${path}/training-setup`);
          setLatest(current);
          setConfirmedRevision(current.setup?.revision ?? 0);
          setProblem("Training setup changed. Load the latest values or review your edits again.");
        } catch (readError) {
          if (isUnavailable(readError)) setUnavailable(true);
          else setProblem("Couldn’t load the latest setup. Try again.");
        }
      } else {
        setProblem("Couldn’t confirm planner inputs. Try again.");
      }
    } finally {
      setSaving(false);
    }
  }

  if (unavailable) return <p role="alert">This assessment is no longer available.</p>;

  const editor = review ? (
      <div className="training-form">
        <h2 ref={viewHeading} tabIndex={-1}>{confirmed ? "Confirmed planner inputs" : "Review planner inputs"}</h2>
        {confirmed && <p className="photo-ready" role="status">Training setup saved.</p>}
        <TrainingSetupReview inputs={review} />
        {problem && <p className="photo-error" role="alert">{problem}</p>}
        <div className="training-actions">
          {latest ? (
            <>
              <button type="button" className="list-action" onClick={useLatestSetup}>Load latest setup</button>
              <button type="button" className="photo-primary" onClick={() => {
                setRevision(latest.setup?.revision ?? 0);
                setLatest(null);
                editSetup();
              }}>Review my edits</button>
            </>
          ) : (
            <>
              <button type="button" className="list-action" disabled={saving} onClick={editSetup}>Edit setup</button>
              {!confirmed && (
                <button type="button" className="photo-primary" disabled={saving} onClick={() => void confirmInputs()}>
                  {saving ? "Confirming…" : "Confirm planner inputs"}
                </button>
              )}
            </>
          )}
        </div>
      </div>
  ) : (
    <form className="training-form" onSubmit={openReview}>
      <section className="training-panel list-panel">
        <h2 ref={viewHeading} tabIndex={-1}>Muscle group priorities</h2>
        <p>Set an optional priority for each group. The workout agent will choose exercises for the groups you schedule.</p>
        <ul className="training-regions">
          {muscleGroups.map((group) => {
            const label = muscleGroupLabels[group];
            const hasUnclearSections = groupSections(group, initial.assessment.result.sections)
              .some(({ visibility }) => visibility === "unclear");
            return (
              <li key={group}>
                <div>
                  <h3>{label}</h3>
                  {hasUnclearSections && (
                    <p className="region-warning">
                      Some sections are unclear. If you schedule {label}, the planner will include balanced coverage.
                    </p>
                  )}
                </div>
                <label className="training-field">
                  {label} priority
                  <select value={priorityForGroup(draft.priorities, group) ?? ""} onChange={(event) => {
                    const value = event.target.value;
                    update("priorities", setGroupPriority(draft.priorities, group, value === "" ? null : Number(value)));
                  }}>
                    <option value="">Unset</option>
                    {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="training-panel list-panel">
        <h2>Training preferences</h2>
        <div className="training-preferences">
          <label className="training-field">
            Session length (minutes)
            <input type="number" required min={15} max={120} step={1}
              value={Number.isNaN(draft.sessionMinutes) ? "" : draft.sessionMinutes}
              onChange={(event) => update("sessionMinutes", event.target.valueAsNumber)} />
          </label>
          <label className="training-field">
            Goal
            <select value={draft.goal} onChange={(event) => update("goal", event.target.value as SetupDraft["goal"])}>
              {Object.entries(goalLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <label className="training-field">
            Experience
            <select value={draft.experience} onChange={(event) => update("experience", event.target.value as SetupDraft["experience"])}>
              {Object.entries(experienceLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        </div>
      </section>
      <TrainingWeek week={draft.week} assignedDays={assigned} onChange={(week) => update("week", week)} />
      <div className="training-actions">
        <button type="submit" className="photo-primary" disabled={assigned === 0}>
          Review inputs
        </button>
      </div>
    </form>
  );

  return (
    <>
      {editor}
      {confirmedRevision > 0 && (
        <ExerciseResults key={confirmedRevision} path={path} revision={confirmedRevision} editing={!confirmed} />
      )}
    </>
  );
}
