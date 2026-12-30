import { useId } from "react";

const regions = {
  upper_chest: "Upper chest",
  lower_chest: "Lower chest",
  shoulders: "Shoulders",
  biceps: "Biceps",
  triceps: "Triceps",
  abdominals: "Abdominals",
  back: "Back",
  legs: "Legs",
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
  limitations: (keyof typeof limitationLabels)[];
};

export type PhysiqueResult = {
  status: "complete";
  mode: "mock" | "live";
  regions: Record<keyof typeof regions, Observation>;
};

export function PhysiqueAssessment({ result, preview = false }: { result: PhysiqueResult; preview?: boolean }) {
  const sectionId = useId();
  const rows = (Object.keys(regions) as (keyof typeof regions)[]).map((key) => ({
    key, label: regions[key], value: result.regions[key],
  }));

  return (
    <section aria-labelledby={sectionId}>
      <h2 id={sectionId}>{preview ? "Recheck preview" : result.mode === "mock" ? "Mock assessment" : "Regional physique assessment"}</h2>
      {preview && result.mode === "mock" && <p>Mock assessment</p>}
      {preview && <p>Save recheck to replace the saved result. Unsaved previews clear when you reload.</p>}
      <div className="photo-grid">
        {rows.map(({ key, label, value }) => (
          <section className="photo-slot" key={key} aria-labelledby={`${sectionId}-${key}`}>
            <h3 id={`${sectionId}-${key}`}>{label}</h3>
            <p>{visibilityLabels[value.visibility]}</p>
            {value.observation && <p>{value.observation}</p>}
            {value.limitations.length ? (
              <p>Limitations · {value.limitations.map((limitation) => limitationLabels[limitation]).join(", ")}</p>
            ) : null}
          </section>
        ))}
      </div>
    </section>
  );
}
