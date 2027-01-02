// @vitest-environment node
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, expect, it } from 'vitest';

const environment = {
  ...process.env, GIT_AUTHOR_NAME: 'KNote', GIT_AUTHOR_EMAIL: 'knote@example.test', GIT_COMMITTER_NAME: 'KNote', GIT_COMMITTER_EMAIL: 'knote@example.test',
};
let folder = '';
let running: ChildProcess | null = null;

function git(cwd: string, ...options: string[]): string {
  const { status, stdout, stderr } = spawnSync('git', options, { cwd, env: environment, encoding: 'utf8' });
  if (status !== 0) throw new Error(`git ${options.join(' ')}: ${stderr}`);
  return stdout.trim();
}

/** A tiny KNote: the version goes in its code, and `broken` says how it fails. */
function write(source: string, version: string, broken: '' | 'build' | 'start' | 'place' = ''): void {
  mkdirSync(join(source, 'server'), { recursive: true });
  cpSync(resolve('server/ptero.sh'), join(source, 'server/ptero.sh'));
  cpSync(resolve('server/cross-origin-isolation.ts'), join(source, 'server/cross-origin-isolation.ts'));
  writeFileSync(join(source, '.gitignore'), 'dist/\nnode_modules/\n');
  writeFileSync(join(source, '.gitattributes'), '* -text\n');
  writeFileSync(join(source, 'package.json'), JSON.stringify({ name: 'small', private: true, scripts: { build: 'bun build.ts' } }));
  writeFileSync(join(source, 'build.ts'), broken === 'build' ? 'process.exit(1);' : `
    import { mkdirSync, writeFileSync } from 'node:fs';
    mkdirSync('dist/assets', { recursive: true }); mkdirSync('node_modules', { recursive: true });
    writeFileSync('dist/assets/index-${version}.js', '${version}');
    writeFileSync('dist/index.html', '<div id="app"></div><script src="/assets/index-${version}.js"></script>');`);
  const fails = broken === 'start' ? 'true' : broken === 'place' ? '!process.env.KNOTE_TRIAL' : 'false';
  writeFileSync(join(source, 'server/start.ts'), `
    import { file, serve } from 'bun';
    if (${fails}) process.exit(1);
    serve({ hostname: process.env.HOST || '127.0.0.1', port: Number(process.env.SERVER_PORT), async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === '/healthz') return Response.json({ service: 'KNote' });
      if (path === '/auth/session') return Response.json({ configured: false });
      for (const found of [file('dist' + (path === '/' ? '/index.html' : path)), file(process.env.KNOTE_RETIRED_ASSETS + path.replace('/assets', ''))]) {
        if (await found.exists()) return new Response(found);
      }
      return new Response(null, { status: 404 });
    } });`);
}

afterEach(async () => {
  if (running && running.exitCode === null) {
    const closed = new Promise((done) => running!.once('exit', done));
    running.kill('SIGTERM');
    await closed;
  }
  running = null;
  if (folder) rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

// It runs where KNote does. Git Bash on Windows handles processes in its own way.
it.skipIf(process.platform === 'win32')('only deploys what passed its tests, and goes back when a version fails', async () => {
  folder = mkdtempSync(join(tmpdir(), 'knote-ptero-'));
  const [origin, source, app] = ['origin.git', 'source', 'app'].map((name) => join(folder, name));
  git(folder, 'init', '-q', '--bare', '-b', 'main', origin);
  git(folder, 'init', '-q', '-b', 'main', source);
  const publish = (version: string, { verified = true, broken = '' as Parameters<typeof write>[2] } = {}) => {
    write(source, version, broken);
    git(source, 'add', '-A');
    git(source, 'commit', '-q', '-m', version);
    git(source, 'push', '-q', origin, 'HEAD:refs/heads/main', ...(verified ? ['HEAD:refs/knote/verified/main'] : []));
  };
  publish('v1');
  writeFileSync(join(folder, '.env'), '');
  git(folder, 'clone', '-q', origin, app);
  spawnSync('bun', ['build.ts'], { cwd: app });

  const port = await new Promise<number>((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => { const { port } = server.address() as AddressInfo; server.close(() => done(port)); });
  });
  let output = '';
  running = spawn('bash', ['server/ptero.sh'], { cwd: app, env: { ...environment, KNOTE_HOME: folder, KNOTE_POLL_SECONDS: '1', SERVER_PORT: String(port), GIT_BRANCH: 'main' } });
  for (const stream of [running.stdout, running.stderr]) stream?.on('data', (text) => { output += text; });
  const ask = (path: string) => fetch(`http://127.0.0.1:${port}${path}`).then((response) => response.ok ? response.text() : '', () => '');
  const until = async (check: () => boolean | Promise<boolean>) => {
    for (const limit = Date.now() + 40_000; !await check();) {
      if (Date.now() > limit || running?.exitCode !== null) throw new Error(`It did not happen:\n${output}`);
      await new Promise((done) => setTimeout(done, 100));
    }
  };
  const serves = (version: string) => until(async () => (await ask('/')).includes(`index-${version}.js`));
  await serves('v1');

  // Without its tests it waits. Once they pass it goes in, and the code of the previous one is still there.
  publish('v2', { verified: false });
  await until(() => output.includes('Waiting for the tests of'));
  expect(await ask('/')).toContain('index-v1.js');
  git(source, 'push', '-q', origin, 'HEAD:refs/knote/verified/main');
  await serves('v2');
  await until(() => output.split('KNote HTTP OK').length === 3);
  expect(await ask('/assets/index-v1.js')).toBe('v1');

  // What does not build or does not start never takes its place, and is given up after three attempts.
  for (const broken of ['build', 'start'] as const) {
    output = '';
    publish(`no-${broken}`, { broken });
    await until(async () => {
      expect(await ask('/')).toContain('index-v2.js');
      return output.includes('(3 of 3)');
    });
  }

  // It answers on trial but not in its place: the previous one returns, and it is not tried again.
  output = '';
  publish('no-place', { broken: 'place' });
  await until(() => output.includes('going back to the previous version'));
  await serves('v2');
  await until(() => output.includes('KNote HTTP OK'));
  await new Promise((done) => setTimeout(done, 3_000));
  expect(output.split('Preparing KNote')).toHaveLength(2);
  expect(git(app, 'log', '-1', '--format=%s')).toBe('v2');

  // And a good one goes in again afterwards, leaving nothing behind.
  publish('v3');
  await serves('v3');
  await until(() => output.split('KNote HTTP OK').length === 3 && !readdirSync(folder).some((name) => name.startsWith('.knote-build.')));
  expect(await ask('/assets/index-v2.js')).toBe('v2');
}, 180_000);
