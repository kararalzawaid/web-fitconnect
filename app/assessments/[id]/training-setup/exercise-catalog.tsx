import { useState } from "react";
import { muscleGroupLabels } from "@/lib/training-setup/contract";
import type { ExerciseCatalogGroup, OpenedExercise } from "@/lib/training-setup/exercise-contract";
import { ExerciseDemo } from "./exercise-demo";

function ExerciseRow({ path, revision, group, id, name }: {
  path: string; revision: number; group: ExerciseCatalogGroup["group"]; id: number; name: string;
}) {
  const [detail, setDetail] = useState<OpenedExercise | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState("");

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (detail && (!detail.playback || Date.parse(detail.playback.expiresAt) > Date.now())) return;
    setLoading(true);
    setProblem("");
    try {
      const response = await fetch(`${path}/exercise-candidates/${id}/detail`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedRevision: revision, group }),
        cache: "no-store",
      });
      if (response.status === 404 || response.status === 409) {
        setProblem("Generate exercises again to update this list.");
        return;
      }
      if (!response.ok) throw new Error("Exercise detail unavailable");
      setDetail(await response.json() as OpenedExercise);
    } catch {
      setProblem("Couldn’t load exercise details.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <li className="exercise-demo">
      <button type="button" className="list-action" aria-expanded={open} disabled={loading} onClick={() => void toggle()}>
        {name}
      </button>
      {open && (
        <>
          {loading && <p role="status">Loading details…</p>}
          {problem && <p role="alert">{problem}</p>}
          {!loading && !problem && detail && (
            <>
              <p>{detail.primaryMuscles.join(", ")} · {detail.requiredEquipment?.join(", ") ?? detail.equipmentCategory}</p>
              <p>{detail.cached ? "Details from cache" : "1 MuscleWiki detail call"}</p>
              {!detail.requiredEquipment && <p>Equipment is outside the Standard gym setting or could not be verified.</p>}
              {detail.steps.length > 0 && <ol>{detail.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>}
              {detail.playback && <ExerciseDemo key={detail.playback.handle} path={path} name={name} playback={detail.playback} />}
            </>
          )}
        </>
      )}
    </li>
  );
}

export function ExerciseCatalog({ path, revision, groups }: { path: string; revision: number; groups: ExerciseCatalogGroup[] }) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  return (
    <section aria-label="Exercise catalog matches">
      <h3>Catalog matches</h3>
      <p>Includes all equipment categories. Select an exercise to check its equipment and details.</p>
      {groups.map(({ group, exercises, complete, total }) => (
        <details key={group} className="musclewiki-log-entry"
          onToggle={(event) => {
            const open = event.currentTarget.open;
            setExpanded((previous) => {
              const next = new Set(previous);
              if (open) next.add(group);
              else next.delete(group);
              return next;
            });
          }}>
          <summary>{muscleGroupLabels[group]} · {exercises.length} matches</summary>
          {!complete && <p>Catalog results are incomplete{total ? ` (${total} reported)` : ""}.</p>}
          {expanded.has(group) && (
            <ul>
              {exercises.map(({ id, name }) => <ExerciseRow key={id} path={path} revision={revision} group={group} id={id} name={name} />)}
            </ul>
          )}
        </details>
      ))}
    </section>
  );
}
