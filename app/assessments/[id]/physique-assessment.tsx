const muscleGroups = {
  chest: "Chest",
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

export type PhysiqueResult = {
  status: "complete";
  mode: "mock" | "live";
  muscleGroups: Record<keyof typeof muscleGroups, {
    visibility: keyof typeof visibilityLabels;
    observation: string | null;
  }>;
};

export function PhysiqueAssessment({ result }: { result: PhysiqueResult }) {
  return (
    <section aria-labelledby="physique-result">
      <h2 id="physique-result">{result.mode === "mock" ? "Mock assessment" : "Physique assessment"}</h2>
      <div className="photo-grid">
        {(Object.keys(muscleGroups) as (keyof typeof muscleGroups)[]).map((group) => {
          const { observation, visibility } = result.muscleGroups[group];
          return (
            <section className="photo-slot" key={group} aria-labelledby={`physique-${group}`}>
              <h3 id={`physique-${group}`}>{muscleGroups[group]}</h3>
              <p>{visibilityLabels[visibility]}</p>
              {observation && <p>{observation}</p>}
            </section>
          );
        })}
      </div>
    </section>
  );
}
