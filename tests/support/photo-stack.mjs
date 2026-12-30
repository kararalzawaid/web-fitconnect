import { createServer } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { photoTestDatabase } from '../../../fitconnect-backend/apps/base-project/test/support/photo-test-stack.mjs';

const backend = new URL('../../../fitconnect-backend/', import.meta.url);
execFileSync('pnpm', ['--filter', '@fitconnect/base-project', 'build'], {
  cwd: backend, stdio: 'inherit',
});
const db = await photoTestDatabase();
process.env.DATABASE_URL = db.databaseUrl;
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
async function startApi() {
  const appUrl = new URL('apps/base-project/dist/app.js', backend).href;
  api = spawn(process.execPath, ['--input-type=module', '-e', `
    const { app } = await import(${JSON.stringify(appUrl)});
    process.on('SIGTERM', () => void app.close());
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
  const exited = once(api, 'exit');
  api.kill();
  api.disconnect();
  await exited;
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
  if (url.pathname === '/seed-legacy-assessment') {
    const groups = ['chest', 'shoulders', 'biceps', 'triceps', 'abdominals', 'back', 'legs'];
    const result = {
      runId: input.runId, angles: ['front'], status: 'complete', mode: 'mock', guidelineVersion: '1',
      muscleGroups: Object.fromEntries(groups.map(group => [group, { visibility: 'unclear', observation: null }])),
    };
    await db.pool.query(
      'INSERT INTO assessment_results (run_id,version,photo_revision,result) VALUES ($1,1,1,$2)',
      [input.runId, result]
    );
    await db.pool.query("INSERT INTO assessment_result_photos VALUES ($1,'front',$2)", [input.runId, input.attemptId]);
    response.writeHead(204).end();
    return;
  }
  if (url.pathname === '/internal/physique-assessments') {
    analysisRequests++;
    if (request.headers.authorization !== `Bearer ${process.env.AI_INTERNAL_TOKEN}` ||
        !input.photos.every(({ downloadUrl }) => objects.has(new URL(downloadUrl).searchParams.get('key')))) {
      response.writeHead(400).end();
      return;
    }
    const legacy = input.version === 1;
    const groups = [
      ...(legacy ? ['chest'] : ['upper_chest', 'lower_chest']),
      'shoulders', 'biceps', 'triceps', 'abdominals', 'back', 'legs',
    ];
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      version: input.version,
      result: {
        runId: input.runId, angles: input.photos.map(({ angle }) => angle),
        status: 'complete', mode: 'mock', guidelineVersion: String(input.version),
        [legacy ? 'muscleGroups' : 'regions']: Object.fromEntries(groups.map((group) => [group, {
          visibility: group === 'upper_chest' ? 'visible' : 'unclear',
          observation: group === 'upper_chest' ? `Front view fixture result ${analysisRequests}` : null,
          ...(legacy ? {} : { limitations: group === 'legs' ? ['crop', 'view_unavailable'] : [] }),
        }])),
      },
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
