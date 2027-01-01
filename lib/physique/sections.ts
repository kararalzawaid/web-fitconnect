import type { MuscleGroup } from "@/lib/training-setup/contract";

export const sectionsByGroup = {
  chest: {
    upper_chest: "Upper chest",
    mid_chest: "Mid-chest",
    lower_chest: "Lower chest",
  },
  biceps: {
    biceps_long_head: "Biceps long head",
    biceps_short_head: "Biceps short head",
    brachialis: "Brachialis",
  },
  triceps: {
    triceps_long_head: "Triceps long head",
    triceps_lateral_head: "Triceps lateral head",
    triceps_medial_head: "Triceps medial head",
  },
  back: {
    lats: "Lats",
    traps: "Traps",
    rhomboid_area: "Rhomboid area",
    teres_major_area: "Teres major area",
    infraspinatus_area: "Infraspinatus area",
    spinal_erector_area: "Spinal erector area",
    quadratus_lumborum_area: "Quadratus lumborum area",
  },
  legs: {
    quadriceps: "Quadriceps",
    glutes: "Glutes",
    hamstrings: "Hamstrings",
    calves: "Calves",
  },
  shoulders: {
    front_deltoids: "Front deltoids",
    side_deltoids: "Side deltoids",
    rear_deltoids: "Rear deltoids",
  },
  abdomen: {
    upper_abdominal_area: "Upper abdominal area",
    lower_abdominal_area: "Lower abdominal area",
    oblique_area: "Oblique area",
  },
} as const satisfies Record<MuscleGroup, Record<string, string>>;

type SectionGroups = typeof sectionsByGroup;
export type SectionId = { [Group in MuscleGroup]: keyof SectionGroups[Group] }[MuscleGroup];

export const visibilityLabels = {
  visible: "Visible",
  partially_visible: "Partly visible",
  unclear: "Unclear",
} as const;

export const limitationLabels = {
  crop: "Crop",
  lighting: "Lighting",
  pose: "Pose",
  clothing: "Clothing",
  view_unavailable: "View unavailable",
  section_indistinguishable: "Section indistinguishable",
} as const;

export type PhotoAngle = "front" | "side" | "back";

export const angleLabels = {
  front: "Front",
  side: "Side",
  back: "Back",
} as const satisfies Record<PhotoAngle, string>;

type SectionObservation = {
  visibility: keyof typeof visibilityLabels;
  observation: string | null;
  supportingAngle: PhotoAngle | null;
  limitations: (keyof typeof limitationLabels)[];
};

export type PhysiqueResult = {
  runId: string;
  status: "complete";
  mode: "mock" | "live";
  angles: PhotoAngle[];
  guidelineVersion: "3";
  sections: Record<SectionId, SectionObservation>;
};

export function groupSections(group: MuscleGroup, sections: PhysiqueResult["sections"]) {
  const entries = Object.entries(sectionsByGroup[group]) as [SectionId, string][];
  return entries.map(([id, label]) => ({ id, label, ...sections[id] }));
}
