// Docker Desktop for launches that use docker (service/docker.ts): which commands count, and starting and waiting
// with docker and open faked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dockerProbe, ensureDocker, scriptRunsDocker, shellCommands, usesDocker, type DockerState, type DockerTools } from '../service/docker.ts';

test('usesDocker: docker or docker-compose as the program, through env, or in a shell -c script', () => {
  assert.equal(usesDocker(['docker', 'compose', 'up', '--build']), true);
  assert.equal(usesDocker(['docker-compose', 'up']), true);
  assert.equal(usesDocker(['/usr/local/bin/docker', 'compose', 'up']), true);
  assert.equal(usesDocker(['env', 'COMPOSE_PROFILES=dev', 'docker', 'compose', 'up']), true);
  assert.equal(usesDocker(['bash', '-c', 'exec docker compose up --build']), true);
  assert.equal(usesDocker(['/bin/sh', '-lc', 'docker-compose up']), true);
  assert.equal(usesDocker(['npm', 'run', 'dev']), false);
  assert.equal(usesDocker(['python3', 'docker.py']), false);
  assert.equal(usesDocker(['bash', 'docker.sh']), false, 'a script file, not -c');
  assert.equal(usesDocker(['bash', '-c']), false);
  assert.equal(usesDocker([]), false);
});

test('scriptRunsDocker: docker run as a command anywhere in the script', () => {
  const yes = [
    'docker compose up',
    'cd api && docker compose up --build',
    'FOO=1 BAR=2 docker compose up',
    'if ! docker info >/dev/null 2>&1; then open -a Docker; fi; exec docker compose up --build',
    'npm run build; docker-compose up',
    'echo start\ndocker compose up',
    'id=$(docker ps -q); echo $id',
    'echo "running $(docker ps -q)"',
    'echo `docker ps -q`',
    "'docker' compose up",
    'sudo docker compose up',
    '(cd api; docker compose up)',
  ];
  const no = [
    'echo docker',
    'echo "start docker compose up"',
    "echo 'docker; docker-compose'",
    'npm run docker:up',
    './run-docker.sh',
    'mydocker up',
    'cat docker-compose.yml',
    '# docker compose up\nnpm run dev',
    'grep docker README.md | wc -l',
    'echo "it\'s not \\"docker\\" here"',
  ];
  for (const s of yes) assert.equal(scriptRunsDocker(s), true, s);
  for (const s of no) assert.equal(scriptRunsDocker(s), false, s);
});

test('shellCommands: quotes keep their separators, substitutions are commands of their own', () => {
  assert.deepEqual(shellCommands('a; b && c | d'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(shellCommands('echo "x; y" && z'), ['echo "x; y"', 'z']);
  assert.deepEqual(shellCommands('echo "v=$(docker ps)" end'), ['docker ps', 'echo "v=" end']);
});

/** Fake docker and open: info answers from a script of states (the last repeats); time moves only by sleep. */
function fakeTools(states: DockerState[], startError?: string) {
  let t = 0;
  const calls: string[] = [];
  const tools: DockerTools = {
    info: async () => { calls.push('info'); return states.length > 1 ? states.shift()! : states[0]; },
    start: async () => { calls.push('open'); return startError; },
    sleep: async (ms) => { t += ms; },
    now: () => t,
  };
  return { tools, calls, elapsed: () => t };
}
const env = {};

test('ensureDocker: Docker already up → nothing written, Docker Desktop not opened', async () => {
  const { tools, calls } = fakeTools(['up']);
  const out: string[] = [];
  assert.equal(await ensureDocker(env, (s) => out.push(s), () => false, { tools }), undefined);
  assert.deepEqual(calls, ['info']);
  assert.deepEqual(out, []);
});

test('ensureDocker: no docker at all → nothing to start, the spawn reports it', async () => {
  const { tools, calls } = fakeTools(['missing']);
  assert.equal(await ensureDocker(env, () => {}, () => false, { tools }), undefined);
  assert.deepEqual(calls, ['info']);
});

test('ensureDocker: down → opens Docker Desktop, polls every 2 s until it answers, says so in the output', async () => {
  const { tools, calls, elapsed } = fakeTools(['down', 'down', 'down', 'up']);
  const out: string[] = [];
  assert.equal(await ensureDocker(env, (s) => out.push(s), () => false, { tools }), undefined);
  assert.deepEqual(calls, ['info', 'open', 'info', 'info', 'info']);
  assert.equal(elapsed(), 6000);
  assert.deepEqual(out, ['Docker is not running; starting Docker Desktop…\n', 'Docker is up.\n']);
});

test('ensureDocker: still down after the budget → an error, also written to the output', async () => {
  const { tools, calls, elapsed } = fakeTools(['down']);
  const out: string[] = [];
  const err = await ensureDocker(env, (s) => out.push(s), () => false, { tools });
  assert.match(err ?? '', /did not start within 120s/);
  assert.equal(elapsed(), 120_000);
  assert.equal(calls.filter((c) => c === 'open').length, 1, 'opened once');
  assert.equal(out.at(-1), `${err}\n`);
});

test('ensureDocker: Docker Desktop cannot be opened → an error at once', async () => {
  const { tools, calls } = fakeTools(['down'], 'Unable to find application named \'Docker\'');
  const err = await ensureDocker(env, () => {}, () => false, { tools });
  assert.match(err ?? '', /could not be started: Unable to find application/);
  assert.deepEqual(calls, ['info', 'open']);
});

test('ensureDocker: a launch stopped while waiting ends the wait quietly', async () => {
  const { tools, calls } = fakeTools(['down']);
  let stopped = false;
  const sleep = tools.sleep;
  tools.sleep = async (ms) => { await sleep(ms); stopped = true; };
  assert.equal(await ensureDocker(env, () => {}, () => stopped, { tools }), undefined);
  assert.deepEqual(calls, ['info', 'open']);
});

test('dockerProbe: never waits; asks in the background when over 30 s old, forgets after 2 minutes', async () => {
  let t = 0;
  let asked = 0;
  let state: DockerState = 'down';
  const probe = dockerProbe(async () => { asked++; return state; }, () => t);
  const settle = () => new Promise((r) => setImmediate(r));
  assert.equal(probe(), undefined, 'not known yet: no note');
  assert.equal(asked, 1);
  assert.equal(probe(), undefined, 'one question at a time');
  assert.equal(asked, 1);
  await settle();
  assert.equal(probe(), false);
  t = 20_000; assert.equal(probe(), false); assert.equal(asked, 1, 'a fresh answer is used as it is');
  state = 'up';
  t = 31_000; assert.equal(probe(), false, 'the old answer while the new one comes'); assert.equal(asked, 2);
  await settle();
  assert.equal(probe(), true);
  const quiet = dockerProbe(async () => 'up', () => t);
  quiet(); await settle();
  t += 121_000;
  assert.equal(quiet(), undefined, 'an answer over 2 minutes old is not shown');
});
