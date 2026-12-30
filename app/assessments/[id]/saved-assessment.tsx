"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PhysiqueAssessment, type PhysiqueResult } from "./physique-assessment";

export type SavedAssessment = {
  version: 1;
  result: PhysiqueResult;
  photos: { angle: "front" | "side" | "back"; attemptId: string; preview: string }[];
};

export function SavedAssessmentView({ id, assessment }: { id: string; assessment: SavedAssessment }) {
  const router = useRouter();
  const [result, setResult] = useState(assessment.result);
  const [rechecking, setRechecking] = useState(false);
  const [recheckError, setRecheckError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);

  async function recheck() {
    if (rechecking || deleting) return;
    setRechecking(true);
    setRecheckError("");
    try {
      const response = await fetch(
        `/api/assessment-runs/${encodeURIComponent(id)}/physique-assessment?recheck=true`,
        { method: "POST" },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Couldn’t recheck the assessment. Try again.");
      setResult(data as PhysiqueResult);
    } catch (error) {
      setRecheckError(error instanceof Error ? error.message : "Couldn’t recheck the assessment. Try again.");
    } finally {
      setRechecking(false);
    }
  }

  async function remove() {
    if (deleting || rechecking || !window.confirm("Delete this assessment and its photos?")) return;
    setDeleting(true);
    setFailed(false);
    try {
      const response = await fetch(`/api/assessment-runs/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      router.replace(`/assessments?deleted=${encodeURIComponent(id)}`);
    } catch {
      setDeleting(false);
      setFailed(true);
    }
  }

  return (
    <div>
      <p className="photo-ready">Assessment saved</p>
      <div className="photo-grid">
        {assessment.photos.map(({ angle, attemptId, preview }) => (
          <section className="photo-slot" key={attemptId} aria-labelledby={`photo-${angle}`}>
            <h2 id={`photo-${angle}`}>{angle}</h2>
            <div className="photo-frame">
              <img src={preview} alt={`${angle} assessment photo`} />
            </div>
          </section>
        ))}
      </div>
      <PhysiqueAssessment result={result} />
      <div className="photo-footer">
        <button className="photo-primary" type="button" disabled={deleting || rechecking} onClick={() => void recheck()}>
          {rechecking ? "Rechecking…" : "Recheck assessment"}
        </button>
        <button className="list-action" type="button" disabled={deleting || rechecking} onClick={() => void remove()}>
          {deleting ? "Deleting…" : "Delete assessment"}
        </button>
      </div>
      {recheckError && <p className="photo-error" role="alert">{recheckError}</p>}
      {failed && <p className="photo-error" role="alert">Couldn’t delete the assessment. Try again.</p>}
    </div>
  );
}
