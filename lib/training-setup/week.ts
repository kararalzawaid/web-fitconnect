import { muscleGroups, type MuscleGroup } from "./contract";

export function emptyWeek(): MuscleGroup[][] {
  return Array.from({ length: 7 }, () => []);
}

const upper: MuscleGroup[] = ["chest", "biceps", "triceps", "shoulders", "back"];
const lower: MuscleGroup[] = ["legs", "abdomen"];

export const weekPresets: { label: string; week: MuscleGroup[][] }[] = [
  { label: "Full body", week: [[...muscleGroups], [], [], [], [], [], []] },
  { label: "Upper / Lower (2 days)", week: [upper, [], [], lower, [], [], []] },
  { label: "Push / Pull / Legs", week: [
    ["chest", "shoulders", "triceps"], [], ["back", "biceps"], [], ["legs"], [], [],
  ] },
  { label: "Upper / Lower (4 days)", week: [upper, lower, [], upper, lower, [], []] },
];
