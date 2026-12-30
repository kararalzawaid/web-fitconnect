"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { compressPhoto, isAssessmentPhoto } from "@/lib/assessment-photos/compress";
import { putPhoto, type UploadInstructions } from "@/lib/assessment-photos/upload";

import { SavedAssessmentView, type SavedAssessment } from "./saved-assessment";

const angles = ["front", "side", "back"] as const;
type Angle = (typeof angles)[number];
type Slot = {
  angle: Angle;
  attemptId: string;
  status: "awaiting_upload" | "processing" | "ready" | "failed";
  error: string | null;
  preview: string | null;
  saveId: string;
  uploadExpiresAt: string;
};
type Run = { revision: number; saved: boolean; ready: boolean; slots: Slot[] };
type PhysiqueState =
  | { status: "running" }
  | { status: "error"; message: string; revision: number };
type Upload = UploadInstructions & { angle: Angle; attemptId: string };
type Draft = { file: File; preview: string } | "remove";
type SaveRequest = {
  saveId: string;
  expectedRevision: number;
  slots: ({ angle: Angle; action: "keep"; attemptId: string } |
    { angle: Angle; action: "upload"; sizeBytes: number })[];
  recovery?: { angle: Angle; attemptId: string };
};
type LocalFile = { body: Blob; attemptId: string; upload?: Upload; manifest?: SaveRequest };
type LocalFiles = Partial<Record<Angle, LocalFile>>;
type Presence = "missing" | "present" | "unknown" | null;
const supportedTypes = "image/jpeg,image/png,image/webp";

function active(slot: Slot) {
  return slot.status === "awaiting_upload" || slot.status === "processing";
}

class PhotoRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function json<T>(url: string, body?: object): Promise<T> {
  const response = await fetch(url, body ? {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  } : { cache: "no-store" });
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    throw new PhotoRequestError(response.status, failure?.error ?? "Couldn’t load photo status.");
  }
  return response.json();
}

export function AssessmentPhotoForm({ id }: { id: string }) {
  const base = `/api/assessment-runs/${encodeURIComponent(id)}`;
  const [saved, setSaved] = useState<SavedAssessment | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Partial<Record<Angle, Draft>>>({});
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Angle, string>>>({});
  const [presence, setPresence] = useState<Partial<Record<Angle, { attemptId: string; value: Presence }>>>({});
  const [progress, setProgress] = useState<Partial<Record<Angle, number>>>({});
  const [preparing, setPreparing] = useState<Angle | null>(null);
  const [problem, setProblem] = useState("");
  const [physique, setPhysique] = useState<PhysiqueState | null>(null);
  const draftRef = useRef(draft);
  const runRef = useRef<Run | null>(null);
  const busyRef = useRef(false);
  const localFiles = useRef<LocalFiles>({});
  const request = useRef<{ manifest: SaveRequest; files: Partial<Record<Angle, Blob>> } | null>(null);
  const lifetime = useRef<AbortController | null>(null);

  function updateDraft(angle: Angle, value?: Draft) {
    const previous = draftRef.current[angle];
    if (previous && previous !== "remove") URL.revokeObjectURL(previous.preview);
    draftRef.current = { ...draftRef.current, [angle]: value };
    setDraft(draftRef.current);
    setErrors((state) => ({ ...state, [angle]: undefined }));
    request.current = null;
  }

  const accept = useCallback((next: Run) => {
    const last = runRef.current;
    if (last && last.revision > next.revision) return;
    // A concurrent read can precede a slot completion at the same save revision.
    const slots = next.slots.map((slot) => {
      const previous = last?.slots.find((item) => item.attemptId === slot.attemptId);
      if (previous && (!active(previous) ||
        (previous.status === "processing" && slot.status === "awaiting_upload"))) return previous;
      return slot;
    });
    for (const angle of angles) {
      const local = localFiles.current[angle];
      const slot = slots.find((item) => item.angle === angle);
      if (local && (!slot || slot.attemptId !== local.attemptId || slot.status === "ready" ||
        (slot.status === "failed" && slot.error !== "processing_failed"))) {
        delete localFiles.current[angle];
      }
    }
    const merged = { ...next, slots, ready: slots.length > 0 && slots.every((slot) => slot.status === "ready") };
    runRef.current = merged;
    setRun(merged);
  }, []);

  const loadSaved = useCallback(async () => {
    const detail = await json<{ assessment: SavedAssessment | null }>(base);
    setSaved(detail.assessment);
    return detail.assessment;
  }, [base]);

  const refreshIfSaved = useCallback(async (error: unknown) =>
    error instanceof PhotoRequestError && error.status === 409 &&
    Boolean(await loadSaved().catch(() => null)), [loadSaved]);

  const load = useCallback(async () => {
    const state = await json<Run>(`${base}/photos`);
    if (state.saved) await loadSaved();
    accept(state);
    return state;
  }, [accept, base, loadSaved]);

  const reconcile = useCallback(async (slot: Pick<Slot, "angle" | "attemptId">) => {
    try {
      const next = await json<Run & { presence: Presence }>(`${base}/photos/${slot.angle}/reconcile`, {
        attemptId: slot.attemptId,
      });
      accept(next);
      setPresence((current) => ({ ...current, [slot.angle]: { attemptId: slot.attemptId, value: next.presence } }));
    } catch (error) {
      if (!await refreshIfSaved(error)) throw error;
    }
  }, [accept, base, refreshIfSaved]);

  const open = useCallback(async (signal: AbortSignal) => {
    try {
      setProblem("");
      if (await loadSaved() || signal.aborted) return;
      const state = await load();
      if (state.saved || signal.aborted) return;
      setEditing(state.slots.length === 0);
      await Promise.all(state.slots.filter((slot) => slot.status === "awaiting_upload").map(reconcile));
    } catch (error) {
      if (!signal.aborted) setProblem((error as Error).message);
    }
  }, [load, loadSaved, reconcile]);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void open(controller.signal);
    return () => {
      controller.abort();
      for (const item of Object.values(draftRef.current)) {
        if (item && item !== "remove") URL.revokeObjectURL(item.preview);
      }
    };
  }, [open]);

  const pending = !saved && (run?.slots.some(active) ?? false);
  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        await load();
      } catch {
        // Keep the latest saved view while status polling retries.
      }
      if (!stopped) timer = setTimeout(poll, 1800);
    }
    timer = setTimeout(poll, 1800);
    return () => { stopped = true; clearTimeout(timer); };
  }, [load, pending]);

  function isCurrentUpload(angle: Angle, attemptId: string) {
    return runRef.current?.slots.some((slot) =>
      slot.angle === angle && slot.attemptId === attemptId && slot.status === "awaiting_upload");
  }

  async function upload(slot: Upload, file: Blob) {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted || !isCurrentUpload(slot.angle, slot.attemptId)) return;
    localFiles.current[slot.angle] = { body: file, upload: slot, attemptId: slot.attemptId };
    setProgress((state) => ({ ...state, [slot.angle]: 0 }));
    let status = 0;
    try {
      status = await putPhoto(slot, file, (value) => {
        setProgress((state) => ({ ...state, [slot.angle]: value }));
      }, signal);
      if (signal.aborted) return;
      await reconcile(slot);
      if (status !== 0 && status !== 412 && (status < 200 || status >= 300)) {
        setErrors((state) => ({ ...state, [slot.angle]: "Upload could not be confirmed. Check status and retry." }));
      }
    } catch {
      if (!signal.aborted) setErrors((state) => ({ ...state, [slot.angle]: "Couldn’t check upload status. Try again." }));
    } finally {
      if (!signal.aborted) setProgress((state) => ({ ...state, [slot.angle]: undefined }));
    }
  }

  async function retryUpload(angle: Angle, file: LocalFile) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setErrors((state) => ({ ...state, [angle]: undefined }));
    try {
      let instruction = file.upload;
      if (!instruction && file.manifest) {
        const replay = await json<Run & { uploads: Upload[] }>(`${base}/photo-saves`, file.manifest);
        accept(replay);
        instruction = replay.uploads.find((slot) => slot.attemptId === file.attemptId);
      }
      if (instruction) {
        await upload(instruction, file.body);
      } else {
        const current = runRef.current?.slots.find((slot) => slot.attemptId === file.attemptId);
        if (current?.status === "awaiting_upload") {
          setErrors((state) => ({ ...state, [angle]: "Couldn’t open an upload. Check status and retry." }));
          await reconcile(current);
        }
      }
    } catch (error) {
      if (await refreshIfSaved(error)) return;
      setErrors((state) => ({ ...state, [angle]: (error as Error).message }));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function choose(angle: Angle, file?: File) {
    if (!file) return;
    if (!isAssessmentPhoto(file)) {
      setErrors((state) => ({ ...state, [angle]: "Choose a JPEG, PNG, or WebP photo." }));
      return;
    }
    updateDraft(angle, { file, preview: URL.createObjectURL(file) });
  }

  async function save(only?: Angle, retryBody?: Blob) {
    const current = runRef.current;
    if (!current || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setProblem("");
    try {
      let operation = request.current;
      if (!operation) {
        const slots: SaveRequest["slots"] = [];
        const files: Partial<Record<Angle, Blob>> = {};
        for (const angle of angles) {
          if (angle === only && retryBody) {
            files[angle] = retryBody;
            slots.push({ angle, action: "upload", sizeBytes: retryBody.size });
            continue;
          }
          const slot = current.slots.find((item) => item.angle === angle);
          const item = !only || only === angle ? draftRef.current[angle] : undefined;
          if (item === "remove") continue;
          if (item) {
            setPreparing(angle);
            try {
              files[angle] = await compressPhoto(item.file);
            } catch (error) {
              setErrors((state) => ({ ...state, [angle]: (error as Error).message }));
              return;
            } finally {
              setPreparing(null);
            }
            slots.push({ angle, action: "upload", sizeBytes: files[angle].size });
          } else if (slot) {
            slots.push({ angle, action: "keep", attemptId: slot.attemptId });
          }
        }
        const original = current.slots.find((slot) => slot.angle === only);
        const recovery = only && original?.status === "awaiting_upload"
          ? { angle: only, attemptId: original.attemptId } : undefined;
        operation = { manifest: {
          saveId: crypto.randomUUID(), expectedRevision: current.revision, slots,
          ...(recovery ? { recovery } : {}),
        }, files };
        request.current = operation;
      }
      const result = await json<Run & { uploads: Upload[] }>(`${base}/photo-saves`, operation.manifest);
      accept(result);
      setEditing(false);
      for (const [angle, item] of Object.entries(draftRef.current)) {
        if (only && angle !== only) continue;
        if (item && item !== "remove") URL.revokeObjectURL(item.preview);
        delete draftRef.current[angle as Angle];
      }
      setDraft({ ...draftRef.current });
      const files = operation.files;
      for (const slot of result.slots) {
        const body = files[slot.angle];
        if (body && slot.saveId === operation.manifest.saveId && isCurrentUpload(slot.angle, slot.attemptId)) {
          localFiles.current[slot.angle] = { body, attemptId: slot.attemptId, manifest: operation.manifest };
        }
      }
      request.current = null;
      await Promise.all(result.uploads.map((instruction) => {
        const file = files[instruction.angle];
        if (file) return upload(instruction, file);
      }));
      for (const slot of result.slots) {
        if (isCurrentUpload(slot.angle, slot.attemptId) && files[slot.angle] &&
          !result.uploads.some((instruction) => instruction.angle === slot.angle)) {
          await reconcile(slot);
        }
      }
    } catch (error) {
      if (error instanceof PhotoRequestError && error.status === 409) {
        if (await refreshIfSaved(error)) return;
        request.current = null;
        try {
          const latest = await load();
          await Promise.allSettled(latest.slots.filter((slot) => slot.status === "awaiting_upload").map(reconcile));
          setProblem("Photos changed. Review the current selection and save again.");
        } catch {
          setProblem("Photos changed, but the latest selection couldn’t be loaded. Try saving again.");
        }
      } else {
        setProblem((error as Error).message);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function runPhysiqueAssessment() {
    const current = runRef.current;
    const signal = lifetime.current?.signal;
    if (!current?.ready || editing || busyRef.current || !signal || signal.aborted) return;

    busyRef.current = true;
    setBusy(true);
    setPhysique({ status: "running" });
    const revision = current.revision;
    try {
      const response = await fetch(`${base}/physique-assessment`, {
        method: "POST", signal, headers: { "x-photo-revision": String(revision) },
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        const slots = (failure?.slots as Pick<Slot, "angle" | "status">[] | undefined)
          ?.map(({ angle, status }) => `${angle} (${status.replaceAll("_", " ")})`).join(", ");
        const message = failure?.error ?? "Couldn’t run the physique assessment. Try again.";
        let displayRevision = revision;
        if (response.status === 409) {
          const persisted = await loadSaved().catch(() => null);
          if (persisted) return;
          const refreshed = await load().catch(() => null);
          displayRevision = refreshed?.revision ?? revision;
        }
        setPhysique({ status: "error", message: slots ? `${message}. ${slots}.` : message, revision: displayRevision });
        return;
      }
      if (!await loadSaved()) throw new Error("Saved result is unavailable");
      setPhysique(null);
    } catch {
      if (!signal.aborted) {
        setPhysique({ status: "error", message: "Couldn’t run the physique assessment. Try again.", revision });
      }
    } finally {
      busyRef.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }

  if (saved) return <SavedAssessmentView id={id} assessment={saved} />;

  if (!run) return problem
    ? <div role="alert">{problem} <button type="button" onClick={() => { if (lifetime.current) void open(lifetime.current.signal); }}>Retry</button></div>
    : <p role="status">Loading photo slots…</p>;

  const selected = angles.some((angle) => draft[angle] !== "remove" &&
    (draft[angle] || run.slots.some((slot) => slot.angle === angle)));
  return (
    <div>
      {run.ready && !editing && <p className="photo-ready" role="status">Assessment photos ready</p>}
      <div className="photo-grid">
        {angles.map((angle) => {
          const slot = run.slots.find((item) => item.angle === angle);
          const remote = presence[angle]?.attemptId === slot?.attemptId ? presence[angle]?.value : null;
          const local = localFiles.current[angle];
          const retryable = slot && local?.attemptId === slot.attemptId &&
            remote === "missing" && new Date(slot.uploadExpiresAt).getTime() > Date.now();
          const canRetryProcessing = slot?.error === "processing_failed" &&
            local?.attemptId === slot.attemptId;
          const recover = slot && (slot.status === "failed" ||
            (slot.status === "awaiting_upload" && remote === "missing" && !retryable));
          const item = editing || recover ? draft[angle] : undefined;
          const editable = editing && !pending || Boolean(recover);
          const preview = item === "remove" ? null : item?.preview ?? slot?.preview;
          return (
            <section className="photo-slot" key={angle} aria-labelledby={`photo-${angle}`}>
              <h2 id={`photo-${angle}`}>{angle}</h2>
              <div className="photo-frame">
                {preview && <img src={preview} alt={`${angle} assessment photo`} />}
                {!preview && editable && !busy && (
                  <label className="photo-picker">
                    {recover ? "Select photo again" : "Choose photo"}
                    <input type="file" accept={supportedTypes} aria-label={`Choose ${angle} photo`} onChange={(event) => choose(angle, event.target.files?.[0])} />
                  </label>
                )}
                {!preview && !editable && <span>{slot ? "Photo submitted" : "No photo selected"}</span>}
              </div>
              {preview && editing && !pending && !busy && (
                <div className="photo-actions">
                  <label className="photo-picker">Replace
                    <input type="file" accept={supportedTypes} aria-label={`Replace ${angle} photo`} onChange={(event) => choose(angle, event.target.files?.[0])} />
                  </label>
                  <button type="button" className="photo-link" onClick={() => updateDraft(angle, "remove")}>Remove</button>
                </div>
              )}
              {slot && !editing && (
                <div className="photo-status" role="status">
                  {progress[angle] !== undefined ? `Uploading ${progress[angle]}%` :
                    slot.status === "ready" ? "Ready" :
                    slot.status === "processing" ? "Processing" :
                    slot.error === "invalid_image" ? "Couldn’t process this photo. Select another file." :
                    slot.status === "failed" ? "Select photo again" :
                    remote === "missing" ? "Upload not found" :
                    remote === "unknown" ? "Upload status unavailable" : "Waiting for upload"}
                </div>
              )}
              {preparing === angle && <p className="photo-status" role="status">Preparing photo</p>}
              {errors[angle] && <p className="photo-error" role="alert">{errors[angle]}</p>}
              {slot?.status === "awaiting_upload" && !busy && progress[angle] === undefined && (
                retryable && local ? <button className="list-action" type="button" onClick={() => void retryUpload(angle, local)}>Retry upload</button>
                : <button className="photo-link" type="button" onClick={() => void reconcile(slot).catch(() => setErrors((state) => ({ ...state, [angle]: "Couldn’t check upload status." })))}>Check upload status</button>
              )}
              {!editing && canRetryProcessing && local && !item && (
                <button className="list-action" type="button" disabled={busy} onClick={() => void save(angle, local.body)}>Retry</button>
              )}
              {!editing && recover && item && item !== "remove" && (
                <button className="list-action" type="button" disabled={busy} onClick={() => void save(angle)}>Save replacement</button>
              )}
            </section>
          );
        })}
      </div>
      {problem && <p className="photo-error" role="alert">{problem}</p>}
      <div className="photo-footer">
        {editing && <span>Photos upload after you save.</span>}
        {editing ? <button className="photo-primary" type="button" disabled={busy || !selected} onClick={() => void save()}>
          {busy ? "Saving…" : "Save"}
        </button> : <>
          <button className="photo-primary" type="button" disabled={busy || !run.ready} onClick={() => void runPhysiqueAssessment()}>
            {physique?.status === "running" ? "Running physique assessment…" : "Run physique assessment"}
          </button>
          {!pending && !busy && <button className="photo-link" type="button" onClick={() => {
            setPhysique(null);
            setEditing(true);
          }}>Edit photos</button>}
        </>}
      </div>
      {physique?.status === "running" && <p role="status">Analyzing your selected photos…</p>}
      {!editing && physique?.status === "error" && physique.revision === run.revision && (
        <p className="photo-error" role="alert">{physique.message}</p>
      )}
    </div>
  );
}
