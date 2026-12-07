const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const acorn = require('acorn');

const { app, isValidMode, isValidLanguage, isValidEmail } = require('../dist/server');
const { pool } = require('../dist/db');

// Load compiled ES module helpers via dynamic import()
async function loadClientModules() {
  globalThis.ts = ts;
  globalThis.acorn = acorn;
  const arch = await import('../public/js/arch.js');
  const tracerTs = await import('../public/js/tracer-ts.js');
  const tracerPy = await import('../public/js/tracer-py.js');
  const problems = await import('../public/js/problems.js');
  return { arch, tracerTs, tracerPy, problems };
}

async function run() {
  console.log('Running verification suite...\n');

  // 1. Server validators
  assert.strictEqual(isValidEmail('student@example.com'), true);
  assert.strictEqual(isValidEmail('bad-email'), false);
  assert.strictEqual(isValidMode('architecture'), true);
  assert.strictEqual(isValidMode('code_flow'), true);
  assert.strictEqual(isValidMode('invalid'), false);
  assert.strictEqual(isValidLanguage('dsl'), true);
  assert.strictEqual(isValidLanguage('python'), true);
  assert.strictEqual(isValidLanguage('typescript'), true);
  assert.strictEqual(isValidLanguage('javascript'), false);
  console.log('[PASS] Backend email, mode, and 2-language (TypeScript/Python) validators');

  // 2. HTML UI assertions
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.ok(html.includes('id="login-screen"') && html.includes('id="login-email-input"') && html.includes('id="login-password-input"'), 'Email & password login gate missing');
  assert.ok(html.includes('>Login<') || html.includes('Login\n'), 'Login button text missing');
  assert.ok(html.includes('>Logout<'), 'Logout button missing');
  assert.ok(!html.includes('Your daily, weekly'), 'Email stats subtitle should be removed');
  assert.ok(html.includes('data-lang-option="typescript"') && html.includes('data-lang-option="python"'), 'TS & Python options missing');
  assert.ok(!html.includes('data-lang-option="javascript"'), 'Only TypeScript and Python should be in language menu');
  assert.ok(!html.includes('id="export-btn"') && !html.includes('id="export-menu"'), 'Export option should be removed');
  assert.ok(!html.includes('id="editor-hint-text"') && !html.includes('id="sync-status-label"'), 'Editor footer status bar should be removed');
  assert.ok(html.includes('id="problem-solving-card"') && html.includes('Quiz Mode') && html.includes('>Next<'), 'Quiz Mode card or Next button missing');
  assert.ok(html.includes('id="ps-topic-answer-input"') && !html.includes('flow-stack-container'), 'Topic answer box missing or Call Stack still present');
  assert.ok(!html.includes('Performance Analytics'), 'Performance Analytics section should be removed');
  assert.ok(html.includes('id="flow-why-banner"') && html.includes('id="flow-error-banner"'), 'Why-this-line and friendly error banners missing');
  assert.ok(!html.includes('save-share-btn') && !html.includes('share-modal'), 'Save & Share should be removed');
  console.log('[PASS] UI HTML structure verified (Email login, TS+Python, Quiz Mode, Next, no Export/editor footer)');

  const { arch, tracerTs, tracerPy, problems } = await loadClientModules();

  // 3. Architecture DSL + sequential animation
  const g = arch.parseArchitectureInput('User [Actor] -> [access] Frontend [Browser]\nFrontend -> [REST] API [Node]');
  assert.strictEqual(g.kind, 'dsl');
  assert.strictEqual(g.nodes.length, 3);
  assert.strictEqual(g.edges.length, 2);
  const anim = arch.buildArchitectureAnimationSequence(g);
  assert.strictEqual(anim.length, 5);
  const svg = arch.buildDiagramSvgString(g, { includeBackground: true, animActive: true, activeAnimEdgeId: anim[1].edgeId });
  assert.ok(svg.includes('arch-edge-active') && svg.includes('arch-packet-layer'));
  console.log('[PASS] Architecture parser + sequential animation SVG verified');

  // 4. TypeScript tracer + why reasons + error diagnostic
  const tsRes = tracerTs.traceTypeScriptExecution(`
function sumTo(n: number): number {
  let acc = 0;
  for (let i = 1; i <= n; i++) acc += i;
  return acc;
}
console.log(sumTo(4));
`);
  assert.strictEqual(tsRes.ok, true, tsRes.error);
  assert.strictEqual(tsRes.steps[tsRes.steps.length - 1].logs[0], '10');
  assert.ok(tsRes.steps.every((s) => typeof s.reason === 'string' && s.reason.length > 0), 'Every TS step must explain why it executed');

  const tsErr = tracerTs.traceTypeScriptExecution(`const x = 1;\nconsole.log(unknownVar);`);
  assert.strictEqual(tsErr.ok, false);
  assert.strictEqual(tsErr.diagnostic.line, 2);
  assert.strictEqual(tsErr.diagnostic.category, 'ReferenceError');
  console.log(`[PASS] TypeScript tracer (${tsRes.steps.length} steps, why-explanations, line-2 ReferenceError diagnostic)`);

  // 5. Python tracer + stdlib + why reasons + error diagnostics
  const pyRes = tracerPy.tracePythonExecution(`
from collections import Counter
import bisect

arr = [1, 3, 5, 7]
pos = bisect.bisect_left(arr, 4)
cnt = Counter("aab")
squares = [x * x for x in range(1, 4)]
print(pos, cnt["a"], squares)
`);
  assert.strictEqual(pyRes.ok, true, pyRes.error);
  assert.strictEqual(pyRes.steps[pyRes.steps.length - 1].logs[0], '2 2 [1, 4, 9]');
  assert.ok(pyRes.steps.every((s) => typeof s.reason === 'string' && s.reason.length > 0), 'Every Python step must explain why it executed');

  const pyErr = tracerPy.tracePythonExecution(`x = 10\ny = x // 0`);
  assert.strictEqual(pyErr.ok, false);
  assert.strictEqual(pyErr.diagnostic.line, 2);
  assert.strictEqual(pyErr.diagnostic.category, 'ZeroDivisionError');
  console.log(`[PASS] Python tracer (${pyRes.steps.length} steps, why-explanations, line-2 ZeroDivisionError diagnostic)`);

  // 6. Problem Solving mode (Current Code + Topic Verification + Daily/Weekly/Monthly buckets)
  const ch = problems.generateChallengeFromSteps(tsRes.steps, 0, 'typescript');
  assert.ok(ch && ch.options.includes(ch.correctAnswer), 'Current-code challenge should generate valid options');

  const binProb = problems.TOPIC_PROBLEMS.find((p) => p.id === 'search-binary');
  const pyCheck = problems.verifyTopicSolution(binProb, binProb.starterPy, 'python');
  assert.strictEqual(pyCheck.passed, true, pyCheck.summary);
  const tsCheck = problems.verifyTopicSolution(binProb, binProb.starterTs, 'typescript');
  assert.strictEqual(tsCheck.passed, true, tsCheck.summary);

  const today = new Date();
  const dKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const sampleEvents = [
    { date: dKey, timestamp: Date.now(), solved: true, topic: 'Sorting & Searching', language: 'python', source: 'topic', problemId: 'search-binary' },
    { date: dKey, timestamp: Date.now(), solved: false, topic: 'Current Code', language: 'typescript', source: 'current', problemId: 'c1' },
  ];
  assert.strictEqual(problems.buildPerformanceBuckets(sampleEvents, 'daily').overallRate, 50);
  assert.strictEqual(problems.buildPerformanceBuckets(sampleEvents, 'weekly').totalSolved, 1);
  assert.strictEqual(problems.buildPerformanceBuckets(sampleEvents, 'monthly').totalAttempts, 2);
  console.log('[PASS] Problem Solving mode (Current Code + Topic runner + Daily/Weekly/Monthly metrics)');

  // 7. Express HTTP API verification
  await new Promise((resolve, reject) => {
    const server = app.listen(0, async () => {
      try {
        const base = `http://127.0.0.1:${server.address().port}`;
        assert.strictEqual((await fetch(`${base}/`)).status, 200);
        assert.strictEqual((await fetch(`${base}/js/app.js`)).status, 200);
        assert.strictEqual((await fetch(`${base}/vendor/acorn.js`)).status, 200);
        assert.strictEqual((await fetch(`${base}/vendor/typescript.js`)).status, 200);

        const loginRes = await fetch(`${base}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'tester@example.com', password: 'password123' }),
        });
        assert.strictEqual(loginRes.status, 200);

        const badPassRes = await fetch(`${base}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'tester@example.com', password: 'wrongpass' }),
        });
        assert.strictEqual(badPassRes.status, 401);

        const progRes = await fetch(`${base}/api/progress`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'tester@example.com', solved: true, topic: 'Sorting & Searching', language: 'python', source: 'topic', problemId: 'search-binary' }),
        });
        assert.strictEqual(progRes.status, 201);
        const progData = await progRes.json();
        assert.ok(progData.events.length >= 1);

        const getProgRes = await fetch(`${base}/api/progress?email=${encodeURIComponent('tester@example.com')}`);
        assert.strictEqual(getProgRes.status, 200);
        const getProgData = await getProgRes.json();
        assert.strictEqual(getProgData.exists, true);
        assert.ok(getProgData.events.length >= 1);

        const syncTs = Date.now() - 10000;
        const syncRes = await fetch(`${base}/api/progress/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'tester@example.com',
            events: [
              { date: dKey, timestamp: syncTs, solved: true, topic: 'Current Code', language: 'typescript', source: 'current', problemId: 'sync-test-1' },
            ],
          }),
        });
        assert.strictEqual(syncRes.status, 200);
        const syncData = await syncRes.json();
        assert.ok(syncData.events.some((e) => e.problemId === 'sync-test-1'));

        console.log('[PASS] Express + MySQL API endpoints (/api/auth/login, /api/progress, /api/progress/sync, static assets)');
        server.closeAllConnections?.();
        server.close(resolve);
      } catch (err) {
        server.closeAllConnections?.();
        server.close(() => reject(err));
      }
    });
  });

  await pool.end();
  console.log('\nAll verification checks passed!');
}

run().catch(async (err) => {
  console.error('[FAIL]', err);
  try { await pool.end(); } catch {}
  process.exit(1);
});
