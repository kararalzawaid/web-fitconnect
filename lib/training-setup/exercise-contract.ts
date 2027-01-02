import type { MuscleGroup } from "./contract";

export type Playback = { handle: string; expiresAt: string };
type LookupUsage = { limit: number | null; total: number; list: number; detail: number; retries: number };
type LookupOutcome = "complete" | "partial" | "provider_unavailable";

export type MuscleWikiRequest = {
  order: number;
  kind: "list" | "detail";
  endpoint: string;
  filters: { muscles: string[]; category: string | null; lang?: string; difficulty: string | null; limit: number; offset: number } | null;
  exerciseId: number | null;
  retry: boolean;
  status: number | null;
  error: "timeout" | "aborted" | "network_error" | "invalid_response" | null;
  durationMs: number;
  resultCount: number | null;
};

export type ExerciseLookupLog = {
  id: string;
  setupRevision: number;
  startedAt: string;
  outcome: LookupOutcome | "interrupted" | null;
  usage: LookupUsage;
  requests: MuscleWikiRequest[];
};

export type ExerciseLookup = {
  setupRevision: number;
  outcome: LookupOutcome;
  stopReason: "deadline" | "quota" | "authentication" | null;
  usage: LookupUsage;
  lookupLog: ExerciseLookupLog;
  fastApiHandoff:
    | { status: "received"; muscleWikiExercises: number; freeExerciseDbRecords: number }
    | { status: "unavailable" | "skipped" };
  cacheHits: number;
  groups: ExerciseCatalogGroup[];
};


export type ExerciseCatalogGroup = {
  group: MuscleGroup;
  total: number;
  complete: boolean;
  exercises: { id: number; name: string }[];
};

export type OpenedExercise = {
  id: number;
  name: string;
  primaryMuscles: string[];
  difficulty: string | null;
  equipmentCategory: string;
  requiredEquipment: string[] | null;
  steps: string[];
  playback: Playback | null;
  cached: boolean;
};
