import { useId } from "react";

import {
  angleLabels,
  groupSections,
  limitationLabels,
  visibilityLabels,
  type PhysiqueResult,
} from "@/lib/physique/sections";
import { muscleGroups, muscleGroupLabels } from "@/lib/training-setup/contract";

export function PhysiqueAssessment({ result, preview = false }: { result: PhysiqueResult; preview?: boolean }) {
  const sectionId = useId();
  return (
    <section aria-labelledby={sectionId}>
      <h2 id={sectionId}>{preview ? "Recheck preview" : result.mode === "mock" ? "Mock assessment" : "Physique assessment"}</h2>
      {preview && result.mode === "mock" && <p>Mock assessment</p>}
      {preview && <p>Save recheck to replace the saved result. Unsaved previews clear when you reload.</p>}
      <div className="physique-groups">
        {muscleGroups.map((group) => {
          const sections = groupSections(group, result.sections);
          const counts = { visible: 0, partially_visible: 0, unclear: 0 };
          for (const section of sections) counts[section.visibility] += 1;
          return (
            <details className="list-panel physique-group" key={group}>
              <summary className="physique-group-summary">
                <strong>{muscleGroupLabels[group]}</strong>
                <span className="physique-counts">
                  <span>{counts.visible} visible</span>
                  <span>{counts.partially_visible} partly visible</span>
                  <span>{counts.unclear} unclear</span>
                </span>
              </summary>
              <ul className="physique-sections">
                {sections.map((section) => (
                  <li key={section.id}>
                    <h3>{section.label}</h3>
                    <p>{visibilityLabels[section.visibility]}</p>
                    {section.observation && <p>{section.observation}</p>}
                    {section.supportingAngle && <p>Supporting view · {angleLabels[section.supportingAngle]}</p>}
                    {section.limitations.length > 0 && (
                      <p className="region-warning">
                        Limitations · {section.limitations.map((limitation) => limitationLabels[limitation]).join(", ")}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </section>
  );
}
