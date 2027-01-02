"use client";

import { useState } from "react";
import type { Playback } from "@/lib/training-setup/exercise-contract";

const expiryMessage = "This demo link has expired. Reopen the exercise to get a new link.";

export function ExerciseDemo({ path, name, playback }: { path: string; name: string; playback: Playback }) {
  const [playing, setPlaying] = useState(false);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState("");
  const source = `${path}/exercise-video/${encodeURIComponent(playback.handle)}`;

  async function check() {
    if (Date.now() >= Date.parse(playback.expiresAt)) return 410;
    try {
      return (await fetch(source, { method: "HEAD", cache: "no-store" })).status;
    } catch {
      return 503;
    }
  }

  function showError(status: number) {
    setProblem(status === 410 ? expiryMessage : status === 409
      ? "Training setup changed. Generate exercises for the confirmed setup."
      : "This video couldn’t play.");
  }

  async function play() {
    if (checking) return;
    setChecking(true);
    setProblem("");
    const status = await check();
    if (status === 204) setPlaying(true);
    else showError(status);
    setChecking(false);
  }

  return (
    <>
      {problem && <p role="alert">{problem}</p>}
      {playing ? (
        <video aria-label={`${name} video demo`} src={source} controls autoPlay muted playsInline
          preload="none" controlsList="nodownload" onError={() => {
            setPlaying(false);
            void check().then(showError);
          }} />
      ) : (
        <button type="button" className="list-action" onClick={() => void play()} disabled={checking || problem === expiryMessage}>
          {checking ? "Checking demo…" : "Play"}
        </button>
      )}
    </>
  );
}
