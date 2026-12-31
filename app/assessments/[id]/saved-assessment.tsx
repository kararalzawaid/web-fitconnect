"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { PhotoAngle, PhysiqueResult } from "@/lib/physique/sections";
import { PhysiqueAssessment } from "./physique-assessment";

export type SavedAssessment = {
  version: 3;
  result: PhysiqueResult;
  photos: { angle: PhotoAngle; attemptId: string; preview: string }[];
};

export function SavedAssessmentView({ id, assessment }: { id: string; assessment: SavedAssessment }) {
  const router = useRouter();
  const [preview, setPreview] = useState<{ result: PhysiqueResult; recheckId: string } | null>(null);
  const [replacement, setReplacement] = useState<PhysiqueResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [rechecking, setRechecking] = useState(false);
  const [recheckError, setRecheckError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);

  const path = `/api/assessment-runs/${encodeURIComponent(id)}`;
  const recheckPath = `${path}/physique-assessment/recheck`;
  const busy = rechecking || deleting || saving;

  async function handleUnavailable(response: Response) {
    if (response.status !== 404) return false;
    const saved = await fetch(path, { cache: "no-store" });
    if (saved.status !== 404) return false;
    setPreview(null);
    setUnavailable(true);
    return true;
  }

  async function recheck() {
    if (busy) return;
    setRechecking(true);
    setRecheckError("");
    try {
      const response = await fetch(recheckPath, { method: "POST" });
      if (await handleUnavailable(response)) return;
      if (response.status === 404) throw new Error("Recheck is unavailable. Try again.");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Couldn’t recheck the assessment. Try again.");
      setPreview({ result: data.result, recheckId: data.recheckId });
    } catch (error) {
      setRecheckError(error instanceof Error ? error.message : "Couldn’t recheck the assessment. Try again.");
    } finally {
      setRechecking(false);
    }
  }

  async function saveRecheck() {
    if (!preview || busy) return;
    setSaving(true);
    setRecheckError("");
    try {
      const response = await fetch(`${recheckPath}/save`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ recheckId: preview.recheckId }),
      });
      if (await handleUnavailable(response)) return;
      if (response.status === 404) throw new Error("Saving rechecks is unavailable. Try again.");
      if (response.status === 409) {
        setPreview(null);
        throw new Error("A newer Recheck preview exists. Reopen this assessment and run Recheck again.");
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Couldn’t save the recheck. Try again.");
      setReplacement(data.result as PhysiqueResult);
      setPreview(null);
    } catch (error) {
      setRecheckError(error instanceof Error ? error.message : "Couldn’t save the recheck. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (busy || !window.confirm("Delete this assessment and its photos?")) return;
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

  if (unavailable) return <p role="alert">This assessment is no longer available.</p>;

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
      <PhysiqueAssessment result={replacement ?? assessment.result} />
      <div className="photo-footer">
        <Link className="list-action training-link" href={`/assessments/${encodeURIComponent(id)}/training-setup`}>
          Training setup
        </Link>
        <button className="photo-primary" type="button" disabled={busy} onClick={() => void recheck()}>
          {rechecking ? "Rechecking…" : "Recheck assessment"}
        </button>
        <button className="list-action" type="button" disabled={busy} onClick={() => void remove()}>
          {deleting ? "Deleting…" : "Delete assessment"}
        </button>
      </div>
      {preview && (
        <div>
          <PhysiqueAssessment result={preview.result} preview />
          <div className="photo-footer">
            <button type="button" className="photo-primary" disabled={busy} onClick={() => void saveRecheck()}>
              {saving ? "Saving recheck…" : "Save recheck"}
            </button>
            <button type="button" className="list-action" disabled={busy} onClick={() => { setPreview(null); setRecheckError(""); }}>
              Dismiss preview
            </button>
          </div>
        </div>
      )}
      {recheckError && <p className="photo-error" role="alert">{recheckError}</p>}
      {failed && <p className="photo-error" role="alert">Couldn’t delete the assessment. Try again.</p>}
    </div>
  );
}
