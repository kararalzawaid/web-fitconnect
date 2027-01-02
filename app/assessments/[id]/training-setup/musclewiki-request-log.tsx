import type { ExerciseLookupLog, MuscleWikiRequest } from "@/lib/training-setup/exercise-contract";

const requestErrors = {
  timeout: "Timed out",
  aborted: "Cancelled",
  network_error: "Network error",
  invalid_response: "Invalid response",
};

const outcomes = {
  complete: "Completed",
  partial: "Partial results",
  provider_unavailable: "Provider unavailable",
  interrupted: "Interrupted",
};

function CallTotal({ usage }: { usage: ExerciseLookupLog["usage"] }) {
  const retries = usage.retries === 1 ? "retry" : "retries";
  const total = usage.limit === null ? usage.total : `${usage.total} of ${usage.limit}`;
  return (
    <>{total} MuscleWiki calls used · {usage.list} list · {usage.detail} detail · {usage.retries} {retries}</>
  );
}

function RequestRow({ request }: { request: MuscleWikiRequest }) {
  const { filters, error, status, resultCount, retry } = request;
  return (
    <tr>
      <td>{request.order}{retry && <small>Retry</small>}</td>
      <td><code>GET {request.endpoint}</code></td>
      <td>
        {filters ? (
          <>
            {filters.muscles.join(", ")}
            <small>{filters.category ?? "All equipment"} · {filters.difficulty || "Any difficulty"} · {filters.lang && `${filters.lang} · `}limit {filters.limit} · offset {filters.offset}</small>
          </>
        ) : <>Exercise {request.exerciseId}</>}
      </td>
      <td>{status !== null && <>HTTP {status}</>}{error && <small>{requestErrors[error]}</small>}</td>
      <td className="musclewiki-log-number">{request.durationMs} ms</td>
      <td className="musclewiki-log-number">{resultCount ?? "—"}</td>
    </tr>
  );
}

function RequestDetails({ run, recent }: { run: ExerciseLookupLog; recent?: boolean }) {
  const started = new Date(run.startedAt);
  return (
    <details className="musclewiki-log-entry">
      <summary>
        {recent ? "View requests" : <><time dateTime={run.startedAt}>{started.toLocaleString()}</time> · Revision {run.setupRevision} · {run.usage.total} calls</>}
      </summary>
      {!recent && <p><CallTotal usage={run.usage} /></p>}
      <p className="musclewiki-log-context">
        Training revision {run.setupRevision} · {run.outcome ? outcomes[run.outcome] : "In progress or interrupted"}
        {recent && <> · <time dateTime={run.startedAt}>{started.toLocaleString()}</time></>}
      </p>
      {run.requests.length ? (
        <div className="musclewiki-log-scroll" tabIndex={0} role="region" aria-label="Upstream requests">
          <table>
            <thead>
              <tr><th scope="col">#</th><th scope="col">Endpoint</th><th scope="col">Filters or exercise ID</th><th scope="col">Status</th><th scope="col">Duration</th><th scope="col">Results</th></tr>
            </thead>
            <tbody>{run.requests.map((request) => <RequestRow key={request.order} request={request} />)}</tbody>
          </table>
        </div>
      ) : <p>No MuscleWiki data requests were dispatched.</p>}
    </details>
  );
}

export function MuscleWikiRequestLog({ runs, state }: {
  runs: ExerciseLookupLog[];
  state: "loading" | "ready" | "unavailable";
}) {
  const [latest, ...older] = runs;
  return (
    <section className="musclewiki-log" aria-label="MuscleWiki request log">
      <h3>MuscleWiki request log</h3>
      {latest && (
        <>
          <p role="status"><CallTotal usage={latest.usage} /></p>
          <RequestDetails key={latest.id} run={latest} recent />
        </>
      )}
      {!latest && state !== "unavailable" && <p>{state === "loading" ? "Loading recent lookups…" : "No lookups yet."}</p>}
      {state === "unavailable" && <p role="status">Saved lookup history is unavailable.</p>}
      {older.length > 0 && (
        <details className="musclewiki-log-entry">
          <summary>Recent lookups</summary>
          {older.map((run) => <RequestDetails key={run.id} run={run} />)}
        </details>
      )}
    </section>
  );
}
