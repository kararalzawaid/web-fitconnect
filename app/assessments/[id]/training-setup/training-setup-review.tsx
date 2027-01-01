import {
  equipmentLabel,
  experienceLabels,
  goalLabels,
  muscleGroupLabels,
  muscleGroups,
  priorityForGroup,
  type PlannerInputs,
} from "@/lib/training-setup/contract";

export function TrainingSetupReview({ inputs }: { inputs: PlannerInputs }) {
  const scheduled = new Set(inputs.week.flat());

  return (
    <>
      <section className="training-panel list-panel">
        <h2>Training preferences</h2>
        <dl className="training-summary">
          <div><dt>Training days</dt><dd>{inputs.trainingDays} per week</dd></div>
          <div><dt>Session length</dt><dd>{inputs.sessionMinutes} minutes</dd></div>
          <div><dt>Goal</dt><dd>{goalLabels[inputs.goal]}</dd></div>
          <div><dt>Experience</dt><dd>{experienceLabels[inputs.experience]}</dd></div>
          <div><dt>Equipment</dt><dd>{equipmentLabel}</dd></div>
        </dl>
      </section>
      <section className="training-panel list-panel">
        <h2>Muscle group priorities</h2>
        <dl className="training-summary">
          {muscleGroups.map((group) => {
            const priority = priorityForGroup(inputs.priorities, group);
            const label = muscleGroupLabels[group];
            return (
              <div key={group}>
                <dt>{label}</dt>
                <dd>
                  {priority === null ? "Unset" : `${priority}/5`}
                  {priority !== null && !scheduled.has(group) && (
                    <p className="region-warning">{label} is set to {priority}/5 and has no training day.</p>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      </section>
      <section className="training-panel list-panel">
        <h2>Training week</h2>
        <dl className="training-summary">
          {inputs.week.map((groups, index) => (
            <div key={index}>
              <dt>Day {index + 1}</dt>
              <dd>{groups.length ? groups.map((group) => muscleGroupLabels[group]).join(", ") : "Rest"}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
