// Full server/browser smoke: actual Express routes, compiler, solver and Graphviz.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright');

// The tools are released together, with the same version.
const { version } = require('../package.json');

const serverSource = path.resolve(__dirname, '..');
const output = path.join(serverSource, 'test-results', 'java-server');

async function executable(name) {
  for (const directory of (process.env.PATH || '').split(path.delimiter)) {
    if (!directory) continue;
    const file = path.join(directory, name);
    try {
      await fs.access(file, fs.constants.X_OK);
      if ((await fs.stat(file)).isFile()) return await fs.realpath(file);
    } catch {}
  }
  throw new Error(`Required executable is missing: ${name}`);
}

async function until(action, description, timeout = 60000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await action();
    if (result) return result;
    await delay(150);
  }
  throw new Error(`Timed out: ${description}`);
}

async function unusedPort() {
  const socket = net.createServer();
  await new Promise((resolve, reject) => socket.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}

async function fixture() {
  assert.notEqual(process.platform, 'win32', 'This server smoke harness currently requires Linux or macOS');
  assert.ok(process.env.CLAFER_TOOLS, 'Set CLAFER_TOOLS to an installed Java Clafer tools directory');
  const bundle = path.resolve(process.env.CLAFER_TOOLS);
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'clafer-moo Java '));
  const app = path.join(work, 'Server');
  const commands = path.join(work, 'runtime commands');
  const attempts = path.join(work, 'legacy-attempts');
  await fs.mkdir(output, { recursive: true });
  await fs.cp(serverSource, app, { recursive: true, filter: file => {
    const relative = path.relative(serverSource, file).split(path.sep);
    return !relative.some(part => ['node_modules', '.git', 'uploads', 'cache', 'test', 'test-results'].includes(part));
  } });
  await fs.mkdir(path.join(app, 'uploads'));
  await fs.mkdir(path.join(app, 'cache'));
  await fs.symlink(path.join(serverSource, 'node_modules'), path.join(app, 'node_modules'), 'dir');
  await fs.mkdir(commands);
  for (const file of ['claferc', 'claferc.jar', 'clafersg', 'clafersg.jar']) {
    await fs.copyFile(path.join(bundle, file), path.join(commands, file));
    if (!file.endsWith('.jar')) await fs.chmod(path.join(commands, file), 0o755);
  }
  for (const name of ['java', 'dot', 'dirname', 'readlink', 'uname']) {
    await fs.symlink(await executable(name), path.join(commands, name));
  }
  const trap = path.join(commands, 'clafer');
  await fs.writeFile(trap, '#!/bin/sh\nprintf attempted >> "$CLAFER_SMOKE_ATTEMPTS"\nexit 86\n', { mode: 0o755 });
  const env = { ...process.env, PATH: commands, CLAFER_SMOKE_ATTEMPTS: attempts,
    JAVA_TOOL_OPTIONS: `-Dclafer.executable="${trap}"` };
  delete env.JDK_JAVA_OPTIONS;
  delete env._JAVA_OPTIONS;
  // Prove the tripwire works before trusting the absence of fallback attempts.
  const probe = spawnSync(trap, [], { env });
  assert.equal(probe.status, 86);
  assert.match(await fs.readFile(attempts, 'utf8'), /attempted/);
  await fs.unlink(attempts);
  const configFile = path.join(app, 'config.json');
  const config = JSON.parse(await fs.readFile(configFile, 'utf8'));
  assert.equal(config.compiler, 'claferc', 'The app must retain its Java compiler default');
  config.port = await unusedPort();
  await fs.writeFile(configFile, JSON.stringify(config));
  await fs.writeFile(path.join(app, 'Examples', 'SmokeBase.cfr'), 'abstract Base\n  child ?\n');
  const child = spawn(process.execPath, ['ClaferMooVisualizer.js'], { cwd: app, env, detached: true,
    stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  let spawnError;
  child.on('error', error => { spawnError = error; });
  child.stdout.on('data', chunk => { log += chunk; });
  child.stderr.on('data', chunk => { log += chunk; });
  const base = `http://127.0.0.1:${config.port}`;
  const request = async (route, data) => {
    const response = await fetch(base + route, data === undefined
      ? { signal: AbortSignal.timeout(10000) }
      : { method: 'POST', body: data instanceof FormData ? data : new URLSearchParams(data),
          signal: AbortSignal.timeout(10000) });
    assert.equal(response.status, 200, `${route}: ${await response.clone().text()}`);
    return response;
  };
  const noFallback = async () => {
    await assert.rejects(fs.access(attempts), { code: 'ENOENT' }, 'Haskell compiler was invoked');
  };
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      try { process.kill(-child.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
      await Promise.race([new Promise(resolve => child.once('close', resolve)), delay(2000)]);
      try { process.kill(-child.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
    await fs.writeFile(path.join(output, 'server.log'), log);
    await fs.rm(work, { recursive: true, force: true });
  };
  try {
    await until(async () => {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null) throw new Error(`Server exited before readiness:\n${log}`);
      try { return (await fetch(base + '/initdata', { signal: AbortSignal.timeout(1000) })).ok; }
      catch { return false; }
    }, 'server startup');
    return { app, base, request, noFallback, close };
  } catch (error) { await close(); throw error; }
}

const paretoModel = `Product
  cost -> integer
  gain -> integer
  [ cost >= 1 && cost <= 3 ]
  [ gain = cost ]
<< minimize Product.cost >>
<< maximize Product.gain >>
`;

async function submit(server, key, source, extra = {}) {
  assert.equal(await (await server.request('/upload', { windowKey: key, fileExt: '.cfr',
    exampleFlag: '2', claferText: source, ss: 'none', optimizationBackend: 'choco_moo',
    optimizerScope: '1', optimizerMaxInt: '7', optimize: 'on', useCache: 'on', ...extra })).text(), 'OK');
  let compilation;
  const result = await until(async () => {
    const response = await server.request('/poll', { windowKey: key, command: 'ping' });
    const value = await response.json();
    if (value.compiled_formats) compilation = value;
    if (value.optimizer_instances !== undefined || value.temporal || value.message?.startsWith('Error') || value.message === 'Compiled') return value;
  }, 'compiler/optimizer response');
  return { compilation, result };
}

function successful(compilation) {
  assert.ok(compilation, 'Compiler stage must return its artifacts');
  const formats = Object.fromEntries(compilation.compiled_formats.map(value => [value.id, value]));
  assert.deepEqual(Object.keys(formats).sort(), ['alloy', 'clafer_source', 'graph', 'html', 'json', 'rich_explicit_clafer']);
  for (const value of Object.values(formats)) {
    assert.equal(value.message, 'OK', compilation.compiler_message);
    assert.ok(value.result.length, value.id);
  }
  assert.ok(JSON.parse(formats.json.result).iModule);
  return formats;
}

function solutions(result) {
  assert.equal(result.optimizer_message, 'Backend successfully executed', result.compiler_message);
  return result.optimizer_instances.split(/\r?\n/).filter(line => line.startsWith('{')).map(JSON.parse);
}
function descendants(node) { return (node.elements || []).flatMap(c => [c, ...descendants(c)]); }
function numeric(value) {
  if (value && value.type === 'real') {
    const [n, d = '1'] = value.exact.split('/');
    return Number(n) / Number(d);
  }
  if (value && value.type === 'bv') return Number(value.unsigned ?? value.hex);
  return Number(value);
}
function declaration(node) {
  return node.declarationUid ?? node.uid.replace(/\$[0-9]+$/, '');
}
function points(result) {
  return solutions(result).map(model => {
    const nodes = descendants(model);
    return ['cost', 'gain'].map(uid => numeric(nodes.find(n => declaration(n) === uid).value));
  }).sort((a,b) => a[0] - b[0]);
}

function bikePoints(result) {
  return solutions(result).map(model => {
    const nodes = descendants(model);
    return ['total', 'Bike__weight'].map(uid => numeric(nodes.find(n => declaration(n) === uid).value));
  }).sort((a,b) => a[0] - b[0]);
}
const bikeFront = [[282.5,9.8],[287.8675,9.85],[305.0887,10.05],[310.4562,10.1],[321.485,11],[326.8525,11.05]];

async function cacheWritten(server, expected) {
  await until(async () => {
    const files = await fs.readdir(path.join(server.app, 'cache'));
    const contents = await Promise.all(files.map(file => fs.readFile(path.join(server.app, 'cache', file), 'utf8')));
    return contents.includes(expected);
  }, 'cache write');
}

test('MooVisualizer optimizes, caches and displays Java results through the real server', { timeout: 180000 }, async () => {
  const server = await fixture();
  let browser;
  let context;
  let page;
  try {
    const init = await (await server.request('/initdata')).json();
    assert.ok(init.versions.includes(`claferc v${version}.`), init.versions);
    assert.ok(init.versions.includes(`clafersg v${version}.`), init.versions);
    const first = await submit(server, 'smoke-front', paretoModel);
    const formats = successful(first.compilation);
    assert.deepEqual(points(first.result), [[1,1],[2,2],[3,3]]);
    assert.equal(first.result.optimizer_from_cache, false);
    assert.equal(await (await server.request('/saveformat?windowKey=smoke-front&fileid=json')).text(), formats.json.result);
    const exported = await server.request('/saveinstances', { windowKey: 'smoke-front', data: first.result.optimizer_instances });
    assert.match(exported.headers.get('content-disposition'), /attachment/);
    assert.equal(await exported.text(), first.result.optimizer_instances);
    await cacheWritten(server, first.result.optimizer_instances);
    const cached = await submit(server, 'smoke-cached', paretoModel);
    successful(cached.compilation);
    assert.equal(cached.result.optimizer_from_cache, true);
    assert.deepEqual(points(cached.result), [[1,1],[2,2],[3,3]]);
    const edited = await submit(server, 'smoke-edited', paretoModel.replace('cost <= 3', 'cost <= 2'));
    assert.equal(edited.result.optimizer_from_cache, false);
    assert.deepEqual(points(edited.result), [[1,1],[2,2]]);
    // the explicit backends give the same front, each cached apart from auto's
    for (const optimizationBackend of ['choco_only_moo', 'z3_moo']) {
      const chosen = await submit(server, 'smoke-' + optimizationBackend.replaceAll('_', '-'), paretoModel, { optimizationBackend });
      assert.equal(chosen.result.optimizer_from_cache, false, optimizationBackend);
      assert.deepEqual(points(chosen.result), [[1,1],[2,2],[3,3]], optimizationBackend);
    }

    const importedModel = '//# OPTIONS --import=Examples/SmokeBase.cfr\nProduct : Base\n<< minimize Product.cost >>\n<< maximize Product.gain >>\n';
    await fs.writeFile(path.join(server.app, 'Examples', 'SmokeBase.cfr'), 'abstract Base\n  cost -> integer = 1\n  gain -> integer = 1\n');
    const before = await submit(server, 'smoke-import-before', importedModel);
    assert.deepEqual(points(before.result), [[1,1]]);
    await fs.writeFile(path.join(server.app, 'Examples', 'SmokeBase.cfr'), 'abstract Base\n  cost -> integer = 2\n  gain -> integer = 3\n');
    const after = await submit(server, 'smoke-import-after', importedModel);
    assert.equal(after.result.optimizer_from_cache, false);
    assert.deepEqual(points(after.result), [[2,3]]);

    const bounded = await submit(server, 'smoke-bounds', paretoModel, { optimizerMaxInt: '1' });
    assert.equal(bounded.result.optimizer_from_cache, false, 'Changed integer bounds cannot reuse an old Pareto front');
    assert.deepEqual(points(bounded.result), [[1,1]]);
    await cacheWritten(server, bounded.result.optimizer_instances);
    const boundedAgain = await submit(server, 'smoke-bounds-repeat', paretoModel, { optimizerMaxInt: '1' });
    assert.equal(boundedAgain.result.optimizer_from_cache, true);
    assert.deepEqual(points(boundedAgain.result), [[1,1]]);
    const modelOptionBounded = await submit(server, 'smoke-model-options',
      '//# OPTIONS --maxint=1\n' + paretoModel, { optimizerMaxInt: '' });
    assert.equal(modelOptionBounded.result.optimizer_from_cache, false, 'Changed //# OPTIONS bounds cannot reuse an old Pareto front');
    assert.deepEqual(points(modelOptionBounded.result), [[1,1]]);
    const withoutCache = await submit(server, 'smoke-no-cache', paretoModel, { useCache: '' });
    assert.equal(withoutCache.result.optimizer_from_cache, false);
    assert.deepEqual(points(withoutCache.result), [[1,1],[2,2],[3,3]]);
    const invalid = await submit(server, 'smoke-invalid', 'Bad : Missing\n');
    assert.match(invalid.result.compiler_message, /Missing/);
    assert.equal(invalid.result.optimize, false);
    assert.equal(invalid.result.optimizer_instances, undefined);
    assert.equal(invalid.result.compiler_claferJSON, '');
    const recovered = await submit(server, 'smoke-invalid', paretoModel);
    assert.deepEqual(points(recovered.result), [[1,1],[2,2],[3,3]]);
    const unsat = await submit(server, 'smoke-unsat', paretoModel + '[ no Product ]\n');
    assert.deepEqual(points(unsat.result), []);
    // Alloy cannot express decimals: only its own output fails, and Choco-solver optimizes the model
    const decimal = await submit(server, 'smoke-decimal', 'Product ?\n  cost -> decimal = 1.5\n<< min Product.cost >>\n', { useCache: '' });
    const decimalFormats = Object.fromEntries(decimal.compilation.compiled_formats.map(value => [value.id, value]));
    assert.equal(decimalFormats.alloy.message, 'compile_error');
    assert.equal(decimalFormats.json.message, 'OK');
    assert.equal(decimal.result.optimizer_message, 'Backend successfully executed');
    assert.ok(solutions(decimal.result).length > 0);
    const temporal = await submit(server, 'smoke-temporal', 'A ?\n[ X some A ]\n');
    assert.equal(temporal.result.temporal, true);
    assert.equal(temporal.result.optimize, false);
    assert.equal(temporal.result.optimizer_instances, undefined);

    // clafersg chooses Z3 for reals, and Z3 prints the Pareto front as Choco-solver does
    const bikeReal = await fs.readFile(path.join(serverSource, 'Examples', 'BikeReal.cfr'), 'utf8');
    const real = await submit(server, 'smoke-real', bikeReal, { optimizerScope: '25', optimizerMaxInt: '127' });
    assert.deepEqual(bikePoints(real.result), bikeFront);

    browser = await chromium.launch({ headless: true });
    context = await browser.newContext({ viewport: { width: 1600, height: 1100 }, acceptDownloads: true });
    await context.tracing.start({ screenshots: true, snapshots: true });
    page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(server.base);
    await page.locator('#help .window-closeButton').click();
    async function edit(source) {
      await page.evaluate(source => { ace.edit('console_editor').setValue(''); ace.edit('clafer_editor').setValue(source, -1); }, source);
      const result = page.waitForResponse(async response => {
        if (!response.url().endsWith('/poll')) return false;
        const value = await response.json();
        return value.optimizer_instances !== undefined || value.message === 'Compiled' || value.message?.startsWith('Error');
      });
      await page.locator('#submitText').click();
      return (await result).json();
    }
    assert.deepEqual(points(await edit(paretoModel)), [[1,1],[2,2],[3,3]]);
    await page.waitForFunction(() => document.querySelector('#instancecount')?.textContent === '3');
    assert.match(await page.locator('#goals').innerText(), /cost/);
    assert.match(await page.locator('#goals').innerText(), /gain/);
    assert.ok(await page.locator('#mdGraph svg').count());
    const upperCost = page.locator('#goals input[id$="max"]').first();
    await upperCost.fill('2');
    await upperCost.press('ArrowLeft');
    await page.waitForFunction(() => document.querySelector('#instancematch')?.textContent === '2');
    await upperCost.fill('');
    await upperCost.press('ArrowLeft');
    await page.waitForFunction(() => document.querySelector('#instancematch')?.textContent === '3');
    await page.locator('#table th.instance-id').nth(0).click();
    await page.locator('#table th.instance-id').nth(1).click();
    await page.waitForFunction(() => document.querySelectorAll('#table th.instance-id.selected').length === 2);
    assert.match(await page.locator('#mdVariantComparer').innerText(), /cost/);
    assert.ok(await page.locator('#mdSpiderChart svg').count());
    const selectedReady = page.waitForEvent('download');
    await page.locator('#saveSelected').click();
    const selected = await fs.readFile(await (await selectedReady).path(), 'utf8');
    assert.equal(selected.trim().split(/\r?\n/).filter(Boolean).map(JSON.parse).length, 2);
    await page.locator('#clearSelection').click();
    await page.waitForFunction(() => document.querySelectorAll('#table th.instance-id.selected').length === 0);
    const downloadReady = page.waitForEvent('download');
    await page.locator('#saveAll').click();
    const download = await downloadReady;
    const data = await fs.readFile(await download.path(), 'utf8');
    assert.match(data, /Product/);
    assert.deepEqual(points(await edit(paretoModel.replace('cost <= 3', 'cost <= 2'))), [[1,1],[2,2]]);
    await page.waitForFunction(() => document.querySelector('#instancecount')?.textContent === '2');
    await page.locator('#optimize').uncheck();
    assert.equal((await edit(paretoModel)).message, 'Compiled');
    await page.waitForFunction(() => ace.edit('console_editor').getValue().includes('Now add instances'));
    await page.locator('#claferFile').setInputFiles({ name: 'variants.data', mimeType: 'text/plain', buffer: Buffer.from(data) });
    const importedData = page.waitForResponse(async response => response.url().endsWith('/poll') && (await response.json()).optimizer_instances_only === true);
    await page.locator('#submitFile').click();
    await importedData;
    await page.waitForFunction(() => document.querySelector('#instancecount')?.textContent === '3');
    assert.match(await page.locator('#goals').innerText(), /cost/);
    assert.match(await page.locator('#goals').innerText(), /gain/);
    assert.ok(await page.locator('#mdGraph svg').count());
    assert.match(await page.evaluate(() => ace.edit('clafer_editor').getValue()), /Product/);
    await page.locator('#optimize').check();
    const failed = await edit('Bad : Missing\n');
    assert.match(failed.compiler_message, /Missing/);
    await page.waitForFunction(() => ace.edit('console_editor').getValue().includes('Missing'));
    const modal = page.locator('#error .window-closeButton');
    if (await modal.isVisible()) await modal.click();
    assert.deepEqual(points(await edit(paretoModel.replace('cost <= 3', 'cost <= 2'))), [[1,1],[2,2]]);
    await page.waitForFunction(() => document.querySelector('#instancecount')?.textContent === '2');
    assert.deepEqual(bikePoints(await edit(bikeReal)), bikeFront);
    await page.waitForFunction(() => document.querySelector('#instancecount')?.textContent === '6');
    // the ranges of the objectives, total and then weight, which a Z3 run without Choco-solver's text left undefined
    assert.deepEqual(await page.locator('#goals input').evaluateAll(inputs => inputs.map(input => input.placeholder)),
      ['282.5', '326.8525', '9.8', '11.05']);
    assert.deepEqual(pageErrors, []);
    await page.screenshot({ path: path.join(output, 'browser.png'), fullPage: true });
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    try {
      if (context) await context.tracing.stop({ path: path.join(output, 'browser-trace.zip') });
    } finally {
      if (browser) await browser.close();
      await server.noFallback().finally(() => server.close());
    }
  }
});
