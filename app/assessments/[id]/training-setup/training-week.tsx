"use client";

import { useId, useRef, useState } from "react";
import { muscleGroupLabels, muscleGroups, type MuscleGroup } from "@/lib/training-setup/contract";
import { weekPresets } from "@/lib/training-setup/week";

export function TrainingWeek({ week, assignedDays, onChange }: {
  week: MuscleGroup[][];
  assignedDays: number;
  onChange: (week: MuscleGroup[][]) => void;
}) {
  const panelId = useId();
  const dayButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const [openDay, setOpenDay] = useState<number | null>(null);

  function openCustom() {
    const first = Math.max(0, week.findIndex(groups => groups.length > 0));
    setOpenDay(first);
    dayButtons.current[first]?.focus();
  }

  function applyPreset(preset: (typeof weekPresets)[number]) {
    const matchesPreset = preset.week.every((groups, index) =>
      groups.length === week[index].length && groups.every((group) => week[index].includes(group))
    );
    if (matchesPreset) return;
    if (assignedDays > 0 && !window.confirm(`Apply ${preset.label} and replace the current day assignments?`)) return;
    onChange(preset.week);
  }

  function toggleGroup(day: number, group: MuscleGroup) {
    const current = week[day];
    const next = current.includes(group) ? current.filter((value) => value !== group) : [...current, group];
    onChange(week.map((groups, index) => index === day ? next : groups));
  }

  return (
    <section className="training-panel list-panel" aria-labelledby={`${panelId}-heading`}>
      <h2 id={`${panelId}-heading`}>Training week</h2>
      <div className="training-actions">
        <button type="button" className="list-action" onClick={openCustom}>Custom</button>
        {weekPresets.map((preset) => (
          <button key={preset.label} type="button" className="list-action" onClick={() => applyPreset(preset)}>
            {preset.label}
          </button>
        ))}
      </div>
      <p role="status">{assignedDays} training {assignedDays === 1 ? "day" : "days"} scheduled</p>
      <ol className="training-week">
        {week.map((groups, index) => (
          <li key={index} className="training-day">
            <button
              ref={(element) => { dayButtons.current[index] = element; }}
              type="button"
              className="training-day-button"
              aria-expanded={openDay === index}
              aria-controls={openDay === index ? `${panelId}-day-${index}` : undefined}
              onClick={() => setOpenDay(openDay === index ? null : index)}
            >
              <strong>Day {index + 1}</strong>
              <span>{groups.length ? groups.map((group) => muscleGroupLabels[group]).join(", ") : "Rest"}</span>
            </button>
            {openDay === index && (
              <div id={`${panelId}-day-${index}`} className="training-day-editor">
                <fieldset>
                  <legend>Muscle groups for Day {index + 1}</legend>
                  <div className="training-checkboxes">
                    {muscleGroups.map((group) => (
                      <label key={group}>
                        <input type="checkbox" checked={groups.includes(group)} onChange={() => toggleGroup(index, group)} />
                        {muscleGroupLabels[group]}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
