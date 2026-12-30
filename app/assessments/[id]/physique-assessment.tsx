import { useId } from "react";

const muscleGroups = {
  chest: "Chest",
  shoulders: "Shoulders",
  biceps: "Biceps",
  triceps: "Triceps",
  abdominals: "Abdominals",
  back: "Back",
  legs: "Legs",
} as const;

const { chest: _chest, ...commonGroups } = muscleGroups;
const regions = {
  upper_chest: "Upper chest",
  lower_chest: "Lower chest",
  ...commonGroups,
} as const;

const visibilityLabels = {
  visible: "Visible",
  partially_visible: "Partially visible",
  unclear: "Unclear",
} as const;

const limitationLabels = {
  crop: "Crop",
  lighting: "Lighting",
  pose: "Pose",
  clothing: "Clothing",
  view_unavailable: "View unavailable",
} as const;

type Observation = {
  visibility: keyof typeof visibilityLabels;
  observation: string | null;
  limitations?: (keyof typeof limitationLabels)[];
};

export type PhysiqueResult = {
  status: "complete";
  mode: "mock" | "live";
} & (
  | { muscleGroups: Record<keyof typeof muscleGroups, Observation> }
  | { regions: Record<keyof typeof regions, Observation> }
);

export function PhysiqueAssessment({ result, preview = false }: { result: PhysiqueResult; preview?: boolean }) {
  const sectionId = useId();
  const rows: { key: string; label: string; value: Observation }[] = "regions" in result
    ? (Object.keys(regions) as (keyof typeof regions)[]).map((key) => ({ key, label: regions[key], value: result.regions[key] }))
    : (Object.keys(muscleGroups) as (keyof typeof muscleGroups)[]).map((key) => ({ key, label: muscleGroups[key], value: result.muscleGroups[key] }));

  return (
    <section aria-labelledby={sectionId}>
      <h2 id={sectionId}>{preview ? "Recheck preview" : result.mode === "mock" ? "Mock assessment" : "Physique assessment"}</h2>
      {preview && result.mode === "mock" && <p>Mock assessment</p>}
      {preview && <p>Save recheck to replace the saved result. Unsaved previews clear when you reload.</p>}
      <div className="photo-grid">
        {rows.map(({ key, label, value }) => (
          <section className="photo-slot" key={key} aria-labelledby={`${sectionId}-${key}`}>
            <h3 id={`${sectionId}-${key}`}>{label}</h3>
            <p>{visibilityLabels[value.visibility]}</p>
            {value.observation && <p>{value.observation}</p>}
            {value.limitations?.length ? (
              <p>Limitations · {value.limitations.map((limitation) => limitationLabels[limitation]).join(", ")}</p>
            ) : null}
          </section>
        ))}
      </div>
    </section>
  );
}
