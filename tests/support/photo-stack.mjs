import { createServer } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { photoTestDatabase } from '../../../fitconnect-backend/apps/base-project/test/support/photo-test-stack.mjs';
import { apiKey, fixtureResponse } from '../../../fitconnect-backend/apps/base-project/test/support/musclewiki-fixture.mjs';

const backend = new URL('../../../fitconnect-backend/', import.meta.url);
execFileSync('pnpm', ['--filter', '@fitconnect/base-project', 'build'], {
  cwd: backend, stdio: 'inherit',
});
const { mockPhysiqueResult } = await import(
  new URL('apps/base-project/test/support/physique-fixture.mjs', backend)
);
const db = await photoTestDatabase();
process.env.DATABASE_URL = db.databaseUrl;
process.env.MUSCLEWIKI_API_KEY = apiKey;
process.env.FILE_STORAGE_URL = 'http://127.0.0.1:4301';
process.env.FILE_STORAGE_KEY = 'synthetic-photo-test-storage-key';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:4301';
process.env.AI_INTERNAL_TOKEN = 'synthetic-assessment-test-token';
const { AssessmentPhotoRepository } = await import(
  new URL('apps/base-project/dist/repositories/assessment-photo.repo.js', backend)
);
const photoRepository = new AssessmentPhotoRepository(db.pool);
let api;
let analysisRequests = 0;
let exerciseRequests = 0;
let videoRequests = 0;
const demo = await readFile(new URL('./exercise-demo.mp4', import.meta.url));
let failNextAssessment = false;
async function startApi() {
  const appUrl = new URL('apps/base-project/dist/app.js', backend).href;
  api = spawn(process.execPath, ['--input-type=module', '-e', `
    const realNow = Date.now;
    let playbackClockOffset = 0;
    Date.now = () => realNow() + playbackClockOffset;
    process.on('message', ({ clockOffset }) => {
      playbackClockOffset = clockOffset;
      process.send('clock-updated');
    });
    const fetchHttp = globalThis.fetch;
    globalThis.fetch = (input, options) => {
      const url = new URL(input);
      if (url.origin === 'https://api.musclewiki.com') {
        return fetchHttp('http://127.0.0.1:4301/musclewiki' + url.pathname + url.search, options);
      }
      return fetchHttp(input, options);
    };
    const { app } = await import(${JSON.stringify(appUrl)});
    process.once('SIGTERM', () => {
      void app.close().finally(() => {
        if (process.connected) process.disconnect();
      });
    });
    await app.listen({ port: 4300, host: '127.0.0.1' });
    process.send('ready');
  `], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  await Promise.race([
    once(api, 'message'),
    once(api, 'exit').then(() => { throw new Error('Fixture API stopped before readiness'); }),
  ]);
}
async function stopApi() {
  if (!api || api.exitCode !== null) return;
  const child = api;
  const exited = once(child, 'exit');
  child.kill();
  const forceExit = setTimeout(() => child.kill('SIGKILL'), 3_000).unref();
  try {
    await exited;
  } finally {
    clearTimeout(forceExit);
  }
}
const objects = new Map();
const putKeys = [];

const fixture = createServer((request, response) => {
  void handle(request, response).catch(() => {
    response.writeHead(500).end();
  });
});
async function handle(request, response) {
  const url = new URL(request.url, 'http://127.0.0.1:4301');
  const cors = {
    'access-control-allow-origin': 'http://127.0.0.1:3300',
    'access-control-allow-methods': 'PUT',
    'access-control-allow-headers': 'content-type, if-none-match',
  };
  if (request.method === 'OPTIONS') {
    response.writeHead(204, cors).end();
    return;
  }
  if (url.pathname === '/puts') {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(putKeys));
    return;
  }
  if (url.pathname.startsWith('/musclewiki/')) {
    if (request.headers['x-api-key'] !== apiKey) {
      response.writeHead(401).end();
      return;
    }
    const lookup = new URL(url.pathname.slice('/musclewiki'.length) + url.search, 'https://api.musclewiki.com');
    if (lookup.pathname.startsWith('/stream/videos/branded/')) {
      videoRequests++;
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
      const start = range ? Number(range[1]) : 0;
      const end = range?.[2] ? Math.min(Number(range[2]), demo.length - 1) : demo.length - 1;
      const bytes = demo.subarray(start, end + 1);
      response.writeHead(range ? 206 : 200, {
        'cache-control': 'no-store', 'content-type': 'video/mp4',
        'content-length': bytes.length, 'accept-ranges': 'bytes',
        ...(range ? { 'content-range': `bytes ${start}-${end}/${demo.length}` } : {}),
      }).end(bytes);
      return;
    }
    exerciseRequests++;
    const data = fixtureResponse(lookup);
    response.writeHead(data === null ? 404 : 200, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    return;
  }
  if (url.pathname === '/exercise-lookup-counts' && request.method === 'GET') {
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ exerciseRequests, videoRequests }));
    return;
  }
  if (url.pathname === '/exercise-lookup-db' && request.method === 'GET') {
    const { rows } = await db.pool.query(
      `SELECT r.id, r.setup_revision AS "revision", count(a.request_order)::int AS "requests",
              count(*) FILTER (WHERE a.is_retry)::int AS "retries"
       FROM exercise_lookup_runs r LEFT JOIN exercise_lookup_requests a ON a.lookup_id=r.id
       WHERE r.assessment_id=$1 GROUP BY r.id ORDER BY r.started_at DESC`,
      [url.searchParams.get('assessmentId')]
    );
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(rows));
    return;
  }
  if (url.pathname === '/exercise-playback-clock' && request.method === 'POST') {
    const clockOffset = url.searchParams.get('expired') === 'true' ? 31 * 60 * 1000 : 0;
    const updated = once(api, 'message');
    api.send({ clockOffset });
    await updated;
    response.writeHead(204).end();
    return;
  }
  const bytes = Buffer.concat(await Array.fromAsync(request));
  if (request.method === 'PUT') {
    const key = url.searchParams.get('key');
    if (!key || request.headers['if-none-match'] !== '*') {
      response.writeHead(403, cors).end();
      return;
    }
    if (objects.has(key)) {
      response.writeHead(412, cors).end();
      return;
    }
    objects.set(key, bytes);
    putKeys.push(key);
    response.writeHead(200, cors).end();
    return;
  }
  const input = JSON.parse(bytes.toString());
  if (url.pathname === '/restart-api') {
    await stopApi();
    await startApi();
    response.writeHead(204).end();
    return;
  }
  if (url.pathname === '/analysis-count') {
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(analysisRequests));
    return;
  }
  if (url.pathname === '/cleanup-deleted') {
    await db.pool.query(
      'UPDATE assessment_photo_cleanup SET not_before=now() WHERE deletion_run_id=$1', [input.runId]
    );
    while (await photoRepository.cleanOne(async (key) => { objects.delete(key); })) {}
    response.writeHead(204).end();
    return;
  }
  if (url.pathname === '/fail-next-assessment') {
    failNextAssessment = true;
    response.writeHead(204).end();
    return;
  }
  if (url.pathname === '/internal/workout-exercise-catalog') {
    if (request.headers.authorization !== `Bearer ${process.env.AI_INTERNAL_TOKEN}`) {
      response.writeHead(401).end();
      return;
    }
    const ids = new Set(Object.values(input.availableExercises).flat().map(({ id }) => id));
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      muscleWikiExercises: ids.size, freeExerciseDbRecords: input.freeExerciseDb.length,
    }));
    return;
  }
  if (url.pathname === '/internal/physique-assessments') {
    analysisRequests++;
    if (request.headers.authorization !== `Bearer ${process.env.AI_INTERNAL_TOKEN}` ||
        !input.photos.every(({ downloadUrl }) => objects.has(new URL(downloadUrl).searchParams.get('key')))) {
      response.writeHead(400).end();
      return;
    }
    if (failNextAssessment) {
      failNextAssessment = false;
      response.writeHead(503, { 'content-type': 'application/json' }).end(
        JSON.stringify({ detail: { code: 'model_timeout' } })
      );
      return;
    }
    const result = mockPhysiqueResult(input.runId, input.photos.map(({ angle }) => angle));
    result.sections.upper_chest = {
      visibility: 'visible',
      observation: `Synthetic contour fixture result ${analysisRequests}`,
      supportingAngle: result.angles[0],
      limitations: [],
    };
    result.sections.front_deltoids = {
      visibility: 'partially_visible',
      observation: 'synthetic_detail'.repeat(25),
      supportingAngle: result.angles[0],
      limitations: ['pose'],
    };
    result.sections.quadriceps.limitations = ['crop', 'view_unavailable'];
    result.sections.biceps_short_head.limitations = ['pose', 'section_indistinguishable'];
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      version: input.version, result,
    }));
    return;
  }
  if (url.pathname === '/read') {
    const image = objects.get(input.key);
    if (!image) {
      response.writeHead(503).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'image/jpeg' }).end(image);
    return;
  }
  if (url.pathname === '/deliver') {
    const attemptId = input.key.split('/').at(-1).slice(0, -4);
    if (input.fail) {
      await photoRepository.applyCompletion({ attemptId, sourceKey: input.key,
        status: 'failed', code: 'invalid_image' });
    } else {
      const processedKey = `processed/${attemptId}.jpg`;
      objects.set(processedKey, objects.get(input.key));
      await photoRepository.applyCompletion({ attemptId, sourceKey: input.key,
        processedKey, status: 'ready', width: 20, height: 30 });
    }
  }
  if (url.pathname === '/sign-download') {
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      url: 'https://storage.example/processed?' + new URLSearchParams({ key: input.key }),
    }));
    return;
  }
  const result = url.pathname === '/sign'
    ? { url: 'http://127.0.0.1:4301/put?' + new URLSearchParams({ key: input.key }),
        headers: { 'content-type': 'image/jpeg', 'if-none-match': '*' } }
    : { exists: objects.has(input.key) };
  response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(result));
}
fixture.listen(4301, '127.0.0.1');
await startApi();

const next = spawn('pnpm', ['exec', 'next', 'dev', '--hostname', '127.0.0.1', '--port', '3300'], {
  cwd: fileURLToPath(new URL('../../', import.meta.url)),
  env: { ...process.env, FITCONNECT_E2E: '1', FITCONNECT_API_URL: 'http://127.0.0.1:4300', FITCONNECT_WEB_ORIGIN: 'http://127.0.0.1:3300' },
  stdio: 'inherit',
});
let closing = false;
async function shutdown(code) {
  if (closing) return;
  closing = true;
  next.kill();
  fixture.close();
  await stopApi();
  await db.close();
  process.exitCode = code;
}
next.once('exit', (code) => void shutdown(code ?? 0));
process.once('SIGINT', () => void shutdown(0));
process.once('SIGTERM', () => void shutdown(0));
