export const muscleGroupLabels = {
  chest: "Chest",
  biceps: "Biceps",
  triceps: "Triceps",
  back: "Back",
  legs: "Legs",
  shoulders: "Shoulders",
  abdomen: "Abdominals",
} as const;

export const goalLabels = {
  general_strength: "General strength",
  muscle_growth: "Muscle growth",
  general_fitness: "General fitness",
} as const;

export const experienceLabels = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
} as const;

export type MuscleGroup = keyof typeof muscleGroupLabels;

const groupForRegion = {
  upper_chest: "chest",
  lower_chest: "chest",
  shoulders: "shoulders",
  biceps: "biceps",
  triceps: "triceps",
  abdominals: "abdomen",
  back: "back",
  legs: "legs",
} as const satisfies Record<string, MuscleGroup>;

export type RegionId = keyof typeof groupForRegion;
export type Priorities = Record<RegionId, number | null>;

const regionIds = Object.keys(groupForRegion) as RegionId[];
export const muscleGroups = Object.keys(muscleGroupLabels) as MuscleGroup[];

function regionsForGroup(group: MuscleGroup) {
  return regionIds.filter((region) => groupForRegion[region] === group);
}

export function priorityForGroup(priorities: Priorities, group: MuscleGroup) {
  return Math.max(...regionsForGroup(group).map((region) => priorities[region] ?? 0)) || null;
}

export function setGroupPriority(priorities: Priorities, group: MuscleGroup, priority: number | null) {
  const updated = { ...priorities };
  for (const region of regionsForGroup(group)) updated[region] = priority;
  return updated;
}

export type PlannerInputs = {
  priorities: Priorities;
  trainingDays: number;
  sessionMinutes: number;
  goal: keyof typeof goalLabels;
  experience: keyof typeof experienceLabels;
  equipment: "standard_gym";
  week: MuscleGroup[][];
};

export type SetupDraft = Omit<PlannerInputs, "trainingDays">;
export type ConfirmedSetup = { revision: number; inputs: PlannerInputs };
export type SetupResponse = { setup: ConfirmedSetup | null };

export const equipmentLabel = "Standard gym";
