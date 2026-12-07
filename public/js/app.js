import { buildArchitectureAnimationSequence, buildDiagramSvgString, parseArchitectureInput, } from './arch.js';
import { PROBLEM_TOPICS, TOPIC_PROBLEMS, generateChallengeFromSteps, verifyTopicSolution, } from './problems.js';
import { tracePythonExecution } from './tracer-py.js';
import { traceTypeScriptExecution } from './tracer-ts.js';
const LANGUAGE_META = {
    typescript: { label: 'TypeScript', filename: 'algorithm.ts', dotClass: 'w-2 h-2 rounded-full bg-sky-500', badgeText: 'TypeScript AST Tracer' },
    python: { label: 'Python', filename: 'main.py', dotClass: 'w-2 h-2 rounded-full bg-emerald-500', badgeText: 'Python Step Tracer' },
};
const DEFAULT_ARCH_DSL = `# Full-Stack Web Architecture
User [Actor] -> [access] Frontend [Browser]
Frontend -> [HTTP REST] Express API [Node/Express]
Express API -> [SQL Query] Database [Storage]`;
const DEFAULT_CODE = {
    typescript: `// TypeScript Binary Search with Pointer Visualizer
function binarySearch(nums: number[], target: number): number {
  let low: number = 0;
  let high: number = nums.length - 1;

  while (low <= high) {
    const mid: number = Math.floor((low + high) / 2);
    if (nums[mid] === target) return mid;
    else if (nums[mid] < target) low = mid + 1;
    else high = mid - 1;
  }
  return -1;
}

const sortedNums: number[] = [4, 11, 18, 25, 33, 42, 57, 68];
const foundIndex: number = binarySearch(sortedNums, 42);
console.log("Found target at index:", foundIndex);`,
    python: `# Python Binary Search with Pointer Visualizer
def binary_search(nums, target):
    low = 0
    high = len(nums) - 1

    while low <= high:
        mid = (low + high) // 2
        if nums[mid] == target:
            return mid
        elif nums[mid] < target:
            low = mid + 1
        else:
            high = mid - 1
    return -1

sorted_nums = [4, 11, 18, 25, 33, 42, 57, 68]
found_idx = binary_search(sorted_nums, 42)
print("Found target at index:", found_idx)`,
};
const STORAGE_EMAIL_KEY = 'lcv_user_email';
const STORAGE_PROGRESS_PREFIX = 'lcv_progress_';
const state = {
    userEmail: '',
    progressEvents: [],
    mode: 'architecture',
    selectedLanguage: 'typescript',
    problemSolvingMode: false,
    psSource: 'current',
    selectedTopic: PROBLEM_TOPICS[0],
    selectedProblemId: TOPIC_PROBLEMS[0].id,
    activeChallenge: null,
    challengeAnswered: false,
    architectureCode: DEFAULT_ARCH_DSL,
    codeByLanguage: { ...DEFAULT_CODE },
    currentTitle: 'Live Code & Architecture Visualizer',
    graph: null,
    selectedNodeId: null,
    archAnimSteps: [],
    archAnimIndex: -1,
    archAnimPlaying: false,
    archAnimTimer: null,
    archPacketRaf: null,
    activeLine: null,
    errorLine: null,
    zoom: 1,
    panX: 0,
    panY: 0,
    isPanning: false,
    panStartX: 0,
    panStartY: 0,
    executionHistory: [],
    stepIndex: 0,
    playTimer: null,
    debounceTimer: null,
};
const $ = (id) => document.getElementById(id);
const el = {
    loginScreen: $('login-screen'),
    loginForm: $('login-form'),
    loginEmailInput: $('login-email-input'),
    loginPasswordInput: $('login-password-input'),
    loginErrorBox: $('login-error-box'),
    userPill: $('user-pill'),
    userEmailLabel: $('user-email-label'),
    logoutBtn: $('logout-btn'),
    modeArchBtn: $('mode-arch-btn'),
    modeFlowBtn: $('mode-flow-btn'),
    psBtn: $('problem-solving-btn'),
    psTrack: $('ps-switch-track'),
    psThumb: $('ps-switch-thumb'),
    psSolvedBadge: $('ps-solved-badge'),
    psCard: $('problem-solving-card'),
    psModeTag: $('ps-mode-tag'),
    psSourceCurrentBtn: $('ps-source-current-btn'),
    psSourceTopicBtn: $('ps-source-topic-btn'),
    psCurrentPanel: $('ps-current-panel'),
    psTopicPanel: $('ps-topic-panel'),
    psCurrentTitle: $('ps-current-title'),
    psRefreshCurrentBtn: $('ps-refresh-current-btn'),
    psCurrentQuestion: $('ps-current-question'),
    psCurrentOptions: $('ps-current-options'),
    psCurrentFeedback: $('ps-current-feedback'),
    psTopicSelect: $('ps-topic-select'),
    psProblemSelect: $('ps-problem-select'),
    psLoadStarterBtn: $('ps-load-starter-btn'),
    psTopicProbTitle: $('ps-topic-prob-title'),
    psTopicProbDiff: $('ps-topic-prob-diff'),
    psTopicProbDesc: $('ps-topic-prob-desc'),
    psTopicProbEx: $('ps-topic-prob-ex'),
    psTopicAnswerInput: $('ps-topic-answer-input'),
    psTraceAnswerBtn: $('ps-trace-answer-btn'),
    psVerifyCodeBtn: $('ps-verify-code-btn'),
    psAttemptsLabel: $('ps-attempts-label'),
    psTopicFeedback: $('ps-topic-feedback'),
    languageBtn: $('language-btn'),
    languageDot: $('language-dot'),
    languageLabel: $('language-label'),
    languageMenu: $('language-menu'),
    fileTabDot: $('file-tab-dot'),
    fileTabName: $('file-tab-name'),
    parserKindBadge: $('parser-kind-badge'),
    lineCountLabel: $('line-count-label'),
    clearEditorBtn: $('clear-editor-btn'),
    editorGutter: $('editor-gutter'),
    editorHighlight: $('editor-highlight'),
    editorHighlightCode: $('editor-highlight-code'),
    codeEditor: $('code-editor'),
    archCanvasPanel: $('arch-canvas-panel'),
    archStatsText: $('arch-stats-text'),
    archAnimCaptionPill: $('arch-anim-caption-pill'),
    archAnimCaptionText: $('arch-anim-caption-text'),
    archAnimPlayBtn: $('arch-anim-play-btn'),
    archAnimPlayIcon: $('arch-anim-play-icon'),
    archAnimPlayLabel: $('arch-anim-play-label'),
    archAnimStepBtn: $('arch-anim-step-btn'),
    archAnimResetBtn: $('arch-anim-reset-btn'),
    archAnimCounter: $('arch-anim-counter'),
    archWarningPill: $('arch-warning-pill'),
    archWarningText: $('arch-warning-text'),
    svgViewport: $('svg-viewport'),
    svgTransformLayer: $('svg-transform-layer'),
    nodeInspectorCard: $('node-inspector-card'),
    inspectorCloseBtn: $('inspector-close-btn'),
    inspectorDot: $('inspector-dot'),
    inspectorComponent: $('inspector-component'),
    inspectorRuntime: $('inspector-runtime'),
    inspectorPort: $('inspector-port'),
    inspectorAuth: $('inspector-auth'),
    inspectorDetails: $('inspector-details'),
    zoomInBtn: $('zoom-in-btn'),
    zoomOutBtn: $('zoom-out-btn'),
    zoomFitBtn: $('zoom-fit-btn'),
    zoomLevelLabel: $('zoom-level-label'),
    codeFlowPanel: $('code-flow-panel'),
    flowActiveLinePill: $('flow-active-line-pill'),
    flowStepDesc: $('flow-step-desc'),
    flowStepBadge: $('flow-step-badge'),
    flowWhyText: $('flow-why-text'),
    flowErrorBanner: $('flow-error-banner'),
    flowErrTitle: $('flow-err-title'),
    flowErrLineBadge: $('flow-err-line-badge'),
    flowErrMsg: $('flow-err-msg'),
    flowErrHint: $('flow-err-hint'),
    stdinCard: $('stdin-card'),
    stdinPromptHint: $('stdin-prompt-hint'),
    runStdinBtn: $('run-stdin-btn'),
    stdinInput: $('stdin-input'),
    flowMemoryContainer: $('flow-memory-container'),
    flowVarsContainer: $('flow-vars-container'),
    flowConsoleContainer: $('flow-console-container'),
    flowStepSlider: $('flow-step-slider'),
    flowPlayBtn: $('flow-play-btn'),
    flowPauseBtn: $('flow-pause-btn'),
    flowPrevBtn: $('flow-prev-btn'),
    flowNextBtn: $('flow-next-btn'),
    flowResetBtn: $('flow-reset-btn'),
    flowSpeedSelect: $('flow-speed-select'),
    toastBanner: $('toast-banner'),
};
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let toastTimer;
function showToast(msg) {
    el.toastBanner.textContent = msg;
    el.toastBanner.classList.remove('hidden');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.toastBanner.classList.add('hidden'), 2600);
}
// ==================== AUTH & MYSQL PROGRESS STORAGE ====================
function readLegacyLocalProgress(email) {
    try {
        const raw = localStorage.getItem(STORAGE_PROGRESS_PREFIX + email);
        if (!raw)
            return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    }
    catch {
        return [];
    }
}
async function syncLegacyLocalProgressToMysql(email, serverEvents) {
    const legacyEvents = readLegacyLocalProgress(email);
    if (legacyEvents.length === 0)
        return serverEvents;
    try {
        const res = await fetch('/api/progress/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, events: legacyEvents }),
        });
        if (res.ok) {
            const data = (await res.json());
            localStorage.removeItem(STORAGE_PROGRESS_PREFIX + email);
            if (data.synced && data.synced > 0) {
                showToast(`Synced ${data.synced} saved attempt(s) from localStorage to MySQL`);
            }
            return Array.isArray(data.events) ? data.events : serverEvents;
        }
    }
    catch {
        // Keep legacy key untouched if sync fails so no data is lost
    }
    return serverEvents;
}
function completeLogin(email, events) {
    state.userEmail = email;
    localStorage.setItem(STORAGE_EMAIL_KEY, email);
    state.progressEvents = events;
    el.userEmailLabel.textContent = email;
    el.userPill.classList.remove('hidden');
    el.loginScreen.classList.add('hidden');
    refreshPerformanceUi();
}
async function signInWithCredentials(rawEmail, password) {
    const email = rawEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        el.loginErrorBox.textContent = 'Please enter a valid email address.';
        el.loginErrorBox.classList.remove('hidden');
        return;
    }
    if (!password || password.length < 4) {
        el.loginErrorBox.textContent = 'Password must be at least 4 characters.';
        el.loginErrorBox.classList.remove('hidden');
        return;
    }
    el.loginErrorBox.classList.add('hidden');
    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password }),
        });
        const data = (await res.json());
        if (!res.ok) {
            el.loginErrorBox.textContent = data.error || 'Login failed.';
            el.loginErrorBox.classList.remove('hidden');
            return;
        }
        const mergedEvents = await syncLegacyLocalProgressToMysql(email, Array.isArray(data.events) ? data.events : []);
        completeLogin(email, mergedEvents);
    }
    catch {
        el.loginErrorBox.textContent = 'Cannot reach server / MySQL database. Make sure the server and MySQL are running.';
        el.loginErrorBox.classList.remove('hidden');
    }
}
async function restoreSession(savedEmail) {
    const email = savedEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        return;
    try {
        const res = await fetch(`/api/progress?email=${encodeURIComponent(email)}`);
        if (!res.ok)
            return;
        const data = (await res.json());
        if (!data.exists) {
            localStorage.removeItem(STORAGE_EMAIL_KEY);
            return;
        }
        const mergedEvents = await syncLegacyLocalProgressToMysql(email, Array.isArray(data.events) ? data.events : []);
        completeLogin(email, mergedEvents);
    }
    catch {
        el.loginErrorBox.textContent = 'Cannot connect to MySQL database. Please start MySQL and try logging in.';
        el.loginErrorBox.classList.remove('hidden');
    }
}
async function recordSolveAttempt(solved, topic, source, problemId) {
    if (!state.userEmail)
        return;
    try {
        const res = await fetch('/api/progress', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: state.userEmail, solved, topic, language: state.selectedLanguage, source, problemId }),
        });
        if (!res.ok) {
            showToast('Failed to save progress to MySQL database.');
            return;
        }
        const data = (await res.json());
        if (Array.isArray(data.events)) {
            state.progressEvents = data.events;
            refreshPerformanceUi();
        }
    }
    catch {
        showToast('Database connection error: progress not saved.');
    }
}
// ==================== EDITOR HIGHLIGHTING ====================
function highlightLine(rawLine, mode) {
    const t = rawLine.trim();
    if ((t.startsWith('#') && !t.startsWith('#include')) || t.startsWith('//'))
        return `<span class="tok-comment">${escapeHtml(rawLine)}</span>`;
    if (mode === 'architecture' && (/->|-->/.test(rawLine) || /\[[^\]]+\]/.test(rawLine))) {
        const tokRe = /(-->|->|\[[^\]]+\])/g;
        let html = '', last = 0, m;
        while ((m = tokRe.exec(rawLine)) !== null) {
            if (m.index > last)
                html += escapeHtml(rawLine.slice(last, m.index));
            html += m[0].startsWith('[') ? `<span class="tok-tag">${escapeHtml(m[0])}</span>` : `<span class="tok-arrow">${escapeHtml(m[0])}</span>`;
            last = tokRe.lastIndex;
        }
        return (html + escapeHtml(rawLine.slice(last))) || '&nbsp;';
    }
    const codeRe = /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:async|await|function|const|let|var|for|while|do|if|elif|else|return|break|continue|pass|raise|try|except|finally|lambda|and|or|not|is|in|interface|type|as|def|class|import|from|export|true|false|null|undefined|True|False|None|self|print|len|range|enumerate|sorted|console|Math)\b|\b(?:number|string|boolean|void|unknown|never|Promise|Array|Record|int|float|str|bool|list|dict)\b|\b\d+(?:\.\d+)?\b|[A-Za-z_$][\w$]*(?=\s*\())/gm;
    let html = '', last = 0, m;
    while ((m = codeRe.exec(rawLine)) !== null) {
        if (m.index > last)
            html += escapeHtml(rawLine.slice(last, m.index));
        const tok = m[0];
        if (tok.startsWith('//') || tok.startsWith('#'))
            html += `<span class="tok-comment">${escapeHtml(tok)}</span>`;
        else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`'))
            html += `<span class="tok-string">${escapeHtml(tok)}</span>`;
        else if (/^\d/.test(tok))
            html += `<span class="tok-number">${escapeHtml(tok)}</span>`;
        else if (/^(number|string|boolean|void|unknown|never|Promise|Array|Record|int|float|str|bool|list|dict)$/.test(tok))
            html += `<span class="tok-type">${escapeHtml(tok)}</span>`;
        else if (/^(async|await|function|const|let|var|for|while|do|if|elif|else|return|break|continue|pass|raise|try|except|finally|lambda|and|or|not|is|in|interface|type|as|def|class|import|from|export|true|false|null|undefined|True|False|None|self|print|len|range|enumerate|sorted|console|Math)$/.test(tok))
            html += `<span class="tok-keyword">${escapeHtml(tok)}</span>`;
        else
            html += `<span class="tok-func">${escapeHtml(tok)}</span>`;
        last = codeRe.lastIndex;
    }
    return (html + escapeHtml(rawLine.slice(last))) || '&nbsp;';
}
function syncEditorScroll() {
    el.editorHighlight.scrollTop = el.codeEditor.scrollTop;
    el.editorHighlight.scrollLeft = el.codeEditor.scrollLeft;
    el.editorGutter.scrollTop = el.codeEditor.scrollTop;
}
function renderEditorBackdrop() {
    const lines = el.codeEditor.value.split(/\r?\n/);
    el.lineCountLabel.textContent = `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}`;
    const active = state.mode === 'code_flow' ? state.activeLine : null;
    const errLine = state.mode === 'code_flow' ? state.errorLine : null;
    const gutter = [], code = [];
    for (let i = 0; i < lines.length; i++) {
        const ln = i + 1;
        const cls = errLine === ln ? ' error-line' : active === ln ? ' active-line' : '';
        gutter.push(`<div class="gutter-line${cls}">${ln}</div>`);
        code.push(`<span class="code-line${cls}">${highlightLine(lines[i], state.mode)}</span>`);
    }
    el.editorGutter.innerHTML = gutter.join('');
    el.editorHighlightCode.innerHTML = code.join('');
    const focusLine = errLine || active;
    if (focusLine && focusLine > 0) {
        const top = (focusLine - 1) * 22;
        const vh = el.codeEditor.clientHeight || 300;
        if (top < el.codeEditor.scrollTop || top + 44 > el.codeEditor.scrollTop + vh) {
            el.codeEditor.scrollTop = Math.max(0, top - Math.floor(vh / 3));
        }
    }
    syncEditorScroll();
}
// ==================== ARCHITECTURE CANVAS & ANIMATION ====================
function applyTransform() {
    el.svgTransformLayer.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
    el.zoomLevelLabel.textContent = `${Math.round(state.zoom * 100)}%`;
}
function fitDiagramToViewport() {
    const svgEl = el.svgTransformLayer.querySelector('svg');
    if (!svgEl)
        return;
    const vp = el.svgViewport.getBoundingClientRect();
    const sw = Number(svgEl.getAttribute('width')) || 640;
    const sh = Number(svgEl.getAttribute('height')) || 340;
    if (vp.width <= 0 || vp.height <= 0) {
        state.zoom = 1;
        state.panX = 24;
        state.panY = 48;
        applyTransform();
        return;
    }
    const fit = Math.min(Math.max(Math.min((vp.width - 48) / sw, (vp.height - 72) / sh), 0.35), 1.35);
    state.zoom = Number(fit.toFixed(2));
    state.panX = Math.round((vp.width - sw * state.zoom) / 2);
    state.panY = Math.round(Math.max(36, (vp.height - sh * state.zoom) / 2));
    applyTransform();
}
function showNodeInspector(node) {
    state.selectedNodeId = node.id;
    el.inspectorComponent.textContent = node.meta.component;
    el.inspectorRuntime.textContent = node.meta.runtime;
    el.inspectorPort.textContent = node.meta.port;
    el.inspectorAuth.textContent = node.meta.auth;
    el.inspectorDetails.textContent = node.meta.details;
    el.inspectorDot.className = `w-2.5 h-2.5 rounded-full ${node.category === 'frontend' || node.category === 'user' ? 'bg-sky-500' : 'bg-emerald-500'}`;
    el.nodeInspectorCard.classList.remove('hidden');
    renderArchSvg();
}
function stopArchAnimation() {
    state.archAnimPlaying = false;
    if (state.archAnimTimer !== null) {
        window.clearTimeout(state.archAnimTimer);
        state.archAnimTimer = null;
    }
    if (state.archPacketRaf !== null) {
        cancelAnimationFrame(state.archPacketRaf);
        state.archPacketRaf = null;
    }
    el.archAnimPlayLabel.textContent = 'Animate';
    el.archAnimPlayIcon.innerHTML = '<path d="M8 5v14l11-7z"/>';
}
function animatePacket(edgeId, duration = 680) {
    if (state.archPacketRaf !== null)
        cancelAnimationFrame(state.archPacketRaf);
    const pathEl = el.svgTransformLayer.querySelector(`.arch-edge[data-edge-id="${edgeId}"] path.arch-edge-path`);
    const layer = el.svgTransformLayer.querySelector('#arch-packet-layer');
    if (!pathEl || !layer || typeof pathEl.getTotalLength !== 'function')
        return;
    const len = pathEl.getTotalLength();
    if (!len)
        return;
    layer.innerHTML = `<circle cx="0" cy="0" r="11" fill="#10B981" fill-opacity="0.24"></circle><circle cx="0" cy="0" r="5.5" fill="#059669" stroke="#FFFFFF" stroke-width="2"></circle>`;
    const circles = layer.querySelectorAll('circle');
    const start = performance.now();
    const tick = (now) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const pt = pathEl.getPointAtLength(eased * len);
        circles.forEach((c) => { c.setAttribute('cx', pt.x.toFixed(1)); c.setAttribute('cy', pt.y.toFixed(1)); });
        state.archPacketRaf = t < 1 && state.archAnimIndex >= 0 ? requestAnimationFrame(tick) : null;
    };
    state.archPacketRaf = requestAnimationFrame(tick);
}
function renderArchSvg() {
    if (!state.graph)
        return;
    const total = state.archAnimSteps.length;
    const active = state.archAnimIndex >= 0 && state.archAnimIndex < total;
    let activeNode = null, activeEdge = null;
    const visitedNodes = new Set(), visitedEdges = new Set();
    if (active) {
        for (let i = 0; i <= state.archAnimIndex; i++) {
            const s = state.archAnimSteps[i];
            if (s.type === 'node' && s.nodeId)
                visitedNodes.add(s.nodeId);
            if (s.type === 'edge' && s.edgeId)
                visitedEdges.add(s.edgeId);
        }
        const cur = state.archAnimSteps[state.archAnimIndex];
        if (cur.type === 'node')
            activeNode = cur.nodeId || null;
        if (cur.type === 'edge') {
            activeEdge = cur.edgeId || null;
            if (cur.fromId)
                visitedNodes.add(cur.fromId);
        }
    }
    el.svgTransformLayer.innerHTML = buildDiagramSvgString(state.graph, {
        selectedNodeId: state.selectedNodeId, animActive: active, activeAnimNodeId: activeNode, activeAnimEdgeId: activeEdge, visitedNodeIds: visitedNodes, visitedEdgeIds: visitedEdges,
    });
    el.svgTransformLayer.querySelectorAll('.arch-node').forEach((g) => {
        g.addEventListener('click', (e) => {
            e.stopPropagation();
            const found = state.graph?.nodes.find((n) => n.id === g.getAttribute('data-node-id'));
            if (found)
                showNodeInspector(found);
        });
    });
    const curNum = active ? state.archAnimIndex + 1 : 0;
    el.archAnimCounter.textContent = `${curNum} / ${total}`;
    if (active) {
        el.archAnimCaptionText.textContent = `Step ${curNum}/${total} • ${state.archAnimSteps[state.archAnimIndex].caption}`;
        el.archAnimCaptionPill.classList.remove('hidden');
    }
    else
        el.archAnimCaptionPill.classList.add('hidden');
    if (activeEdge)
        animatePacket(activeEdge);
}
function scheduleNextArchStep() {
    if (!state.archAnimPlaying || state.mode !== 'architecture')
        return;
    const cur = state.archAnimSteps[state.archAnimIndex];
    state.archAnimTimer = window.setTimeout(() => {
        if (!state.archAnimPlaying)
            return;
        if (state.archAnimIndex < state.archAnimSteps.length - 1) {
            state.archAnimIndex++;
            renderArchSvg();
            scheduleNextArchStep();
        }
        else {
            state.archAnimTimer = window.setTimeout(() => {
                if (!state.archAnimPlaying)
                    return;
                state.archAnimIndex = 0;
                renderArchSvg();
                scheduleNextArchStep();
            }, 1100);
        }
    }, cur?.type === 'edge' ? 760 : 680);
}
function startArchAnimation() {
    if (!state.graph || !state.archAnimSteps.length)
        return;
    stopArchAnimation();
    state.archAnimPlaying = true;
    el.archAnimPlayLabel.textContent = 'Pause';
    el.archAnimPlayIcon.innerHTML = '<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>';
    state.archAnimIndex = state.archAnimIndex < 0 || state.archAnimIndex >= state.archAnimSteps.length - 1 ? 0 : state.archAnimIndex + 1;
    renderArchSvg();
    scheduleNextArchStep();
}
function renderArchitectureDiagram(autoFit = false) {
    stopArchAnimation();
    const graph = parseArchitectureInput(el.codeEditor.value);
    state.graph = graph;
    state.archAnimSteps = buildArchitectureAnimationSequence(graph);
    state.archAnimIndex = -1;
    if (state.selectedNodeId && !graph.nodes.some((n) => n.id === state.selectedNodeId)) {
        state.selectedNodeId = null;
        el.nodeInspectorCard.classList.add('hidden');
    }
    if (graph.kind === 'callgraph') {
        const lm = graph.language === 'python' || graph.language === 'typescript' ? LANGUAGE_META[graph.language] : null;
        if (lm) {
            el.fileTabName.textContent = lm.filename;
            el.fileTabDot.className = lm.dotClass;
        }
        el.parserKindBadge.textContent = `Smart Call Graph (${graph.language.toUpperCase()})`;
        el.archStatsText.textContent = `${graph.lineCount} lines -> ${graph.nodes.length} functions · ${graph.edges.length} calls`;
    }
    else {
        el.fileTabName.textContent = 'architecture.txt';
        el.fileTabDot.className = 'w-2 h-2 rounded-full bg-emerald-500';
        el.parserKindBadge.textContent = 'Architecture DSL';
        el.archStatsText.textContent = `${graph.nodes.length} nodes · ${graph.edges.length} connections`;
    }
    if (graph.warnings.length) {
        el.archWarningText.textContent = graph.warnings[0];
        el.archWarningPill.classList.remove('hidden');
    }
    else
        el.archWarningPill.classList.add('hidden');
    renderArchSvg();
    if (autoFit)
        requestAnimationFrame(() => { fitDiagramToViewport(); if (state.archAnimSteps.length)
            startArchAnimation(); });
}
// ==================== QUIZ MODE ====================
function refreshPerformanceUi() {
    const totalSolved = state.progressEvents.filter((e) => e.solved).length;
    const totalAttempts = state.progressEvents.length;
    const rate = totalAttempts ? Math.round((totalSolved / totalAttempts) * 100) : 0;
    el.psSolvedBadge.textContent = `Solved: ${totalSolved}`;
    el.psAttemptsLabel.textContent = `Solved: ${totalSolved} · Rate: ${rate}%`;
}
function buildTopicSkeleton(starter, lang) {
    const sig = starter.split(/\r?\n/)[0] || '';
    return lang === 'python'
        ? `${sig}\n    # Write your solution here\n    pass`
        : `${sig}\n  // Write your solution here\n}`;
}
function renderTopicProblemDetails() {
    const problems = TOPIC_PROBLEMS.filter((p) => p.topic === state.selectedTopic);
    el.psProblemSelect.innerHTML = problems.map((p) => `<option value="${p.id}">${escapeHtml(p.title)}</option>`).join('');
    if (!problems.some((p) => p.id === state.selectedProblemId))
        state.selectedProblemId = problems[0].id;
    el.psProblemSelect.value = state.selectedProblemId;
    const prob = problems.find((p) => p.id === state.selectedProblemId) || problems[0];
    el.psTopicProbTitle.textContent = prob.title;
    el.psTopicProbDiff.textContent = prob.difficulty;
    el.psTopicProbDesc.textContent = prob.prompt;
    el.psTopicProbEx.textContent = `Example: ${prob.example}`;
    const starter = state.selectedLanguage === 'python' ? prob.starterPy : prob.starterTs;
    el.psTopicAnswerInput.value = buildTopicSkeleton(starter, state.selectedLanguage);
    el.psTopicFeedback.classList.add('hidden');
}
function refreshCurrentChallenge() {
    if (!state.problemSolvingMode || state.psSource !== 'current')
        return;
    const ch = generateChallengeFromSteps(state.executionHistory, state.stepIndex, state.selectedLanguage);
    state.activeChallenge = ch;
    state.challengeAnswered = false;
    el.psCurrentFeedback.classList.add('hidden');
    if (!ch) {
        el.psCurrentTitle.textContent = 'Challenge';
        el.psCurrentQuestion.textContent = 'Write at least 2 executable lines in the editor to generate a challenge from your current code.';
        el.psCurrentOptions.innerHTML = '';
        return;
    }
    el.psCurrentTitle.textContent = ch.title;
    el.psCurrentQuestion.textContent = ch.question;
    el.psCurrentOptions.innerHTML = ch.options
        .map((opt, idx) => `<button type="button" data-ch-idx="${idx}" class="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-300 text-left font-mono text-xs font-semibold text-slate-800 transition-colors">${escapeHtml(opt)}</button>`)
        .join('');
    el.psCurrentOptions.querySelectorAll('button[data-ch-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!state.activeChallenge || state.challengeAnswered)
                return;
            state.challengeAnswered = true;
            const chosen = state.activeChallenge.options[Number(btn.dataset.chIdx)];
            const isRight = chosen === state.activeChallenge.correctAnswer;
            el.psCurrentOptions.querySelectorAll('button[data-ch-idx]').forEach((b) => {
                const val = state.activeChallenge.options[Number(b.dataset.chIdx)];
                b.disabled = true;
                b.className = val === state.activeChallenge.correctAnswer
                    ? 'px-3 py-2 rounded-xl border border-emerald-500 bg-emerald-50 text-emerald-900 text-left font-mono text-xs font-semibold'
                    : val === chosen
                        ? 'px-3 py-2 rounded-xl border border-rose-400 bg-rose-50 text-rose-900 text-left font-mono text-xs font-semibold'
                        : 'px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-400 text-left font-mono text-xs font-semibold';
            });
            el.psCurrentFeedback.className = `text-xs font-semibold px-3 py-2 rounded-lg ${isRight ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`;
            el.psCurrentFeedback.textContent = isRight
                ? 'Correct answer!'
                : `Incorrect answer (answer: ${state.activeChallenge.correctAnswer})`;
            el.psCurrentFeedback.classList.remove('hidden');
            void recordSolveAttempt(isRight, 'Current Code', 'current', state.activeChallenge.id);
        });
    });
}
function setProblemSolvingSource(src) {
    state.psSource = src;
    el.psModeTag.textContent = src === 'current' ? 'Current Code' : state.selectedTopic;
    el.psSourceCurrentBtn.className = src === 'current' ? 'px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-600 text-white' : 'px-2.5 py-1 rounded-md text-xs font-semibold text-slate-600';
    el.psSourceTopicBtn.className = src === 'topic' ? 'px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-600 text-white' : 'px-2.5 py-1 rounded-md text-xs font-semibold text-slate-600';
    el.psCurrentPanel.classList.toggle('hidden', src !== 'current');
    el.psTopicPanel.classList.toggle('hidden', src !== 'topic');
    if (src === 'current')
        refreshCurrentChallenge();
    else
        renderTopicProblemDetails();
}
function setProblemSolvingMode(enabled) {
    state.problemSolvingMode = enabled;
    el.psBtn.setAttribute('aria-checked', String(enabled));
    el.psBtn.className = enabled
        ? 'inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-emerald-300 bg-emerald-50 text-xs font-semibold text-emerald-800 transition-colors'
        : 'inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors';
    el.psTrack.className = `w-7 h-4 rounded-full relative transition-colors inline-flex items-center p-0.5 ${enabled ? 'bg-emerald-600' : 'bg-slate-300'}`;
    el.psThumb.className = `w-3 h-3 rounded-full bg-white shadow-xs transition-transform ${enabled ? 'translate-x-3' : 'translate-x-0'}`;
    el.psSolvedBadge.classList.toggle('hidden', !enabled);
    el.psCard.classList.toggle('hidden', !enabled);
    if (enabled) {
        if (state.mode !== 'code_flow')
            setMode('code_flow');
        setProblemSolvingSource(state.psSource);
        refreshPerformanceUi();
    }
}
// ==================== CODE FLOW & DEBUGGER RENDERER ====================
const POINTER_NAMES = new Set(['low', 'mid', 'high', 'left', 'right', 'i', 'j', 'idx', 'top', 'foundIndex', 'found_idx']);
const POINTER_COLORS = {
    low: 'bg-sky-600 text-white', left: 'bg-sky-600 text-white', i: 'bg-sky-600 text-white',
    mid: 'bg-emerald-600 text-white', j: 'bg-emerald-600 text-white',
    high: 'bg-amber-600 text-white', right: 'bg-amber-600 text-white',
};
function stopAutoPlay() {
    if (state.playTimer !== null) {
        window.clearInterval(state.playTimer);
        state.playTimer = null;
    }
    el.flowPlayBtn.disabled = false;
    el.flowPauseBtn.disabled = true;
}
function renderCodeFlowStep() {
    const total = state.executionHistory.length;
    if (total === 0) {
        state.activeLine = null;
        el.flowStepBadge.textContent = 'Step 0 / 0';
        el.flowStepSlider.max = '0';
        el.flowStepSlider.value = '0';
        el.flowStepDesc.textContent = 'Write TypeScript or Python code on the left to trace';
        el.flowActiveLinePill.textContent = 'Line —';
        el.flowWhyText.textContent = 'Waiting for valid executable code.';
        el.flowMemoryContainer.innerHTML = '<div class="text-xs text-slate-400 italic">No arrays, lists, or objects allocated</div>';
        el.flowVarsContainer.innerHTML = '<div class="text-xs text-slate-400 italic">No variables yet</div>';
        el.flowConsoleContainer.innerHTML = '<div class="text-slate-500 italic">No console output yet...</div>';
        renderEditorBackdrop();
        return;
    }
    const idx = Math.max(0, Math.min(state.stepIndex, total - 1));
    state.stepIndex = idx;
    const step = state.executionHistory[idx];
    state.activeLine = step.line;
    el.flowStepBadge.textContent = `Step ${idx + 1} / ${total}`;
    el.flowStepSlider.max = String(total - 1);
    el.flowStepSlider.value = String(idx);
    el.flowStepDesc.textContent = step.description;
    el.flowActiveLinePill.textContent = `Line ${step.line}`;
    el.flowWhyText.textContent = step.reason;
    const ptrs = step.variables.filter((v) => v.numericValue !== null && POINTER_NAMES.has(v.name));
    const memChunks = [];
    for (const arr of step.arrays) {
        const cells = arr.items.map((item) => {
            const mPtrs = ptrs.filter((p) => p.numericValue === item.index);
            const badges = mPtrs.map((p) => `<span class="pointer-badge px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold shadow-xs ${POINTER_COLORS[p.name] || 'bg-slate-700 text-white'}">${escapeHtml(p.name)}</span>`).join('');
            const hl = item.highlighted || mPtrs.length > 0;
            return `<div class="flex flex-col items-center"><div class="min-h-[22px] flex flex-wrap justify-center gap-1 mb-1">${badges}</div><div class="min-w-[48px] h-11 px-2.5 rounded-xl border-2 flex items-center justify-center font-mono text-xs sm:text-sm font-bold ${hl ? 'bg-emerald-50 border-emerald-500 text-emerald-900 shadow-xs' : 'bg-white border-slate-300 text-slate-800'}">${escapeHtml(item.value)}</div><span class="text-[10px] font-mono text-slate-400 mt-1">[${item.index}]</span></div>`;
        }).join('');
        memChunks.push(`<div class="rounded-xl bg-slate-50 border border-slate-200 p-3"><div class="font-mono text-xs font-bold text-emerald-700 mb-2">${escapeHtml(arr.name)} <span class="text-slate-400 font-normal">[${arr.items.length}]</span></div><div class="flex flex-wrap gap-2.5">${cells || '<span class="text-xs text-slate-400 italic">[ empty ]</span>'}</div></div>`);
    }
    for (const obj of step.objects) {
        const rows = obj.entries.map((e) => `<div class="flex justify-between text-xs font-mono py-1 border-b border-slate-100 last:border-0"><span class="text-slate-600 font-semibold">${escapeHtml(e.key)}</span><span class="text-sky-700">${escapeHtml(e.value)}</span></div>`).join('');
        memChunks.push(`<div class="rounded-xl bg-slate-50 border border-slate-200 p-3"><div class="font-mono text-xs font-bold text-sky-700 mb-1.5">${escapeHtml(obj.name)}</div><div>${rows || '<span class="text-xs text-slate-400 italic">{}</span>'}</div></div>`);
    }
    el.flowMemoryContainer.innerHTML = memChunks.join('') || '<div class="text-xs text-slate-400 italic">No arrays, lists, or objects allocated yet</div>';
    el.flowVarsContainer.innerHTML = step.variables.length
        ? step.variables.map((v) => `<div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border ${v.changed ? 'bg-emerald-50 border-emerald-300 var-updated' : 'bg-slate-50 border-slate-200'}"><div class="flex items-center gap-2 min-w-0"><span class="font-mono text-xs font-bold text-slate-800 truncate">${escapeHtml(v.name)}</span><span class="px-1.5 py-0.5 rounded text-[10px] font-mono bg-white border border-slate-200 text-slate-500">${escapeHtml(v.type)}</span></div><span class="font-mono text-xs font-semibold ${v.changed ? 'text-emerald-700' : 'text-sky-700'} truncate max-w-[160px]">${escapeHtml(v.display)}</span></div>`).join('')
        : '<div class="text-xs text-slate-400 italic">No variables in active scope</div>';
    el.flowConsoleContainer.innerHTML = step.logs.length ? step.logs.map((l) => `<div><span class="text-emerald-400">&gt;</span> ${escapeHtml(l)}</div>`).join('') : '<div class="text-slate-500 italic">No console output yet...</div>';
    renderEditorBackdrop();
    if (state.problemSolvingMode && state.psSource === 'current' && !state.activeChallenge)
        refreshCurrentChallenge();
}
function rebuildCodeFlowTrace() {
    stopAutoPlay();
    state.activeChallenge = null;
    state.errorLine = null;
    const code = el.codeEditor.value;
    const rawIn = el.stdinInput.value;
    const stdin = rawIn === '' ? [] : rawIn.replace(/\r\n/g, '\n').split('\n');
    const res = state.selectedLanguage === 'python' ? tracePythonExecution(code, stdin) : traceTypeScriptExecution(code, stdin);
    if (res.needsInput) {
        el.flowErrorBanner.classList.add('hidden');
        el.stdinCard.classList.add('border-sky-500', 'ring-2', 'ring-sky-200');
        el.stdinPromptHint.textContent = `Waiting for input: "${res.inputPrompt || 'Enter line'}"`;
        state.executionHistory = res.steps;
        state.stepIndex = Math.max(0, res.steps.length - 1);
    }
    else if (!res.ok) {
        el.stdinCard.classList.remove('border-sky-500', 'ring-2', 'ring-sky-200');
        el.stdinPromptHint.textContent = 'Used when code calls input() / prompt()';
        const d = res.diagnostic;
        state.errorLine = d ? d.line : 1;
        el.flowErrTitle.textContent = `${d?.category || 'Error'} Detected`;
        el.flowErrLineBadge.textContent = `Line ${state.errorLine}`;
        el.flowErrMsg.textContent = d?.message || res.error || 'Execution error';
        el.flowErrHint.textContent = `Tip: ${d?.hint || 'Check syntax and variable types on this line.'}`;
        el.flowErrorBanner.classList.remove('hidden');
        state.executionHistory = res.steps;
        state.stepIndex = Math.max(0, res.steps.length - 1);
    }
    else {
        el.stdinCard.classList.remove('border-sky-500', 'ring-2', 'ring-sky-200');
        el.stdinPromptHint.textContent = 'Used when code calls input() / prompt()';
        el.flowErrorBanner.classList.add('hidden');
        state.executionHistory = res.steps;
        state.stepIndex = 0;
    }
    renderCodeFlowStep();
    if (state.problemSolvingMode && state.psSource === 'current')
        refreshCurrentChallenge();
}
function startAutoPlay() {
    if (!state.executionHistory.length)
        rebuildCodeFlowTrace();
    if (!state.executionHistory.length)
        return;
    if (state.stepIndex >= state.executionHistory.length - 1)
        state.stepIndex = 0;
    stopAutoPlay();
    el.flowPlayBtn.disabled = true;
    el.flowPauseBtn.disabled = false;
    const ms = Number(el.flowSpeedSelect.value) || 480;
    state.playTimer = window.setInterval(() => {
        if (state.stepIndex < state.executionHistory.length - 1) {
            state.stepIndex++;
            renderCodeFlowStep();
        }
        else
            stopAutoPlay();
    }, ms);
}
// ==================== LANGUAGE & MODE SWITCHING ====================
function setLanguage(lang, opts = {}) {
    if (!opts.skipEditor) {
        if (state.mode === 'code_flow')
            state.codeByLanguage[state.selectedLanguage] = el.codeEditor.value;
        else
            state.architectureCode = el.codeEditor.value;
    }
    state.selectedLanguage = lang;
    const meta = LANGUAGE_META[lang];
    el.languageLabel.textContent = meta.label;
    el.languageDot.className = meta.dotClass;
    el.languageMenu.querySelectorAll('button[data-lang-option]').forEach((b) => {
        b.className = b.dataset.langOption === lang
            ? 'w-full px-3.5 py-2 text-left text-xs font-bold text-emerald-700 bg-emerald-50 flex items-center justify-between'
            : 'w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-between';
    });
    if (opts.overrideCode !== undefined)
        state.codeByLanguage[lang] = opts.overrideCode;
    if (opts.skipEditor)
        return;
    if (state.mode === 'code_flow') {
        stopAutoPlay();
        el.codeEditor.value = state.codeByLanguage[lang];
        el.fileTabName.textContent = meta.filename;
        el.fileTabDot.className = meta.dotClass;
        el.parserKindBadge.textContent = meta.badgeText;
        renderEditorBackdrop();
        rebuildCodeFlowTrace();
        if (state.problemSolvingMode && state.psSource === 'topic')
            renderTopicProblemDetails();
        showToast(`Switched to ${meta.label} (${meta.filename})`);
    }
    else if (state.graph?.kind === 'callgraph') {
        el.codeEditor.value = state.codeByLanguage[lang];
        renderEditorBackdrop();
        renderArchitectureDiagram(true);
    }
}
function setMode(nextMode, opts = {}) {
    if (state.mode !== nextMode) {
        if (state.mode === 'architecture')
            state.architectureCode = el.codeEditor.value;
        else
            state.codeByLanguage[state.selectedLanguage] = el.codeEditor.value;
    }
    stopAutoPlay();
    stopArchAnimation();
    state.mode = nextMode;
    if (nextMode === 'architecture') {
        if (opts.overrideCode !== undefined)
            state.architectureCode = opts.overrideCode;
        el.codeEditor.value = state.architectureCode;
        el.modeArchBtn.className = 'px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-all bg-emerald-600 text-white shadow-sm';
        el.modeFlowBtn.className = 'px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-all text-slate-600 hover:text-slate-900';
        el.fileTabName.textContent = 'architecture.txt';
        el.fileTabDot.className = 'w-2 h-2 rounded-full bg-emerald-500';
        el.archCanvasPanel.classList.remove('hidden');
        el.codeFlowPanel.classList.add('hidden');
        state.activeLine = null;
        state.errorLine = null;
        renderEditorBackdrop();
        renderArchitectureDiagram(true);
    }
    else {
        if (opts.overrideCode !== undefined)
            state.codeByLanguage[state.selectedLanguage] = opts.overrideCode;
        const meta = LANGUAGE_META[state.selectedLanguage];
        el.codeEditor.value = state.codeByLanguage[state.selectedLanguage];
        el.modeFlowBtn.className = 'px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-all bg-emerald-600 text-white shadow-sm';
        el.modeArchBtn.className = 'px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-all text-slate-600 hover:text-slate-900';
        el.fileTabName.textContent = meta.filename;
        el.fileTabDot.className = meta.dotClass;
        el.parserKindBadge.textContent = meta.badgeText;
        el.archCanvasPanel.classList.add('hidden');
        el.codeFlowPanel.classList.remove('hidden');
        renderEditorBackdrop();
        rebuildCodeFlowTrace();
    }
}
function bindEvents() {
    el.loginForm.addEventListener('submit', (e) => { e.preventDefault(); void signInWithCredentials(el.loginEmailInput.value, el.loginPasswordInput.value); });
    el.logoutBtn.addEventListener('click', () => {
        localStorage.removeItem(STORAGE_EMAIL_KEY);
        state.userEmail = '';
        el.userPill.classList.add('hidden');
        el.loginEmailInput.value = '';
        el.loginPasswordInput.value = '';
        el.loginErrorBox.classList.add('hidden');
        el.loginScreen.classList.remove('hidden');
    });
    el.modeArchBtn.addEventListener('click', () => setMode('architecture'));
    el.modeFlowBtn.addEventListener('click', () => setMode('code_flow'));
    el.psBtn.addEventListener('click', () => setProblemSolvingMode(!state.problemSolvingMode));
    el.psSourceCurrentBtn.addEventListener('click', () => setProblemSolvingSource('current'));
    el.psSourceTopicBtn.addEventListener('click', () => setProblemSolvingSource('topic'));
    el.psRefreshCurrentBtn.addEventListener('click', () => {
        if (state.executionHistory.length > 1) {
            state.stepIndex = state.stepIndex < state.executionHistory.length - 2 ? state.stepIndex + 1 : 0;
            renderCodeFlowStep();
        }
        refreshCurrentChallenge();
    });
    el.psTopicSelect.innerHTML = PROBLEM_TOPICS.map((t) => `<option value="${t}">${t}</option>`).join('');
    el.psTopicSelect.addEventListener('change', () => { state.selectedTopic = el.psTopicSelect.value; el.psModeTag.textContent = state.selectedTopic; renderTopicProblemDetails(); });
    el.psProblemSelect.addEventListener('change', () => { state.selectedProblemId = el.psProblemSelect.value; renderTopicProblemDetails(); });
    el.psLoadStarterBtn.addEventListener('click', () => {
        const prob = TOPIC_PROBLEMS.find((p) => p.id === state.selectedProblemId);
        if (!prob)
            return;
        const starter = state.selectedLanguage === 'python' ? prob.starterPy : prob.starterTs;
        el.psTopicAnswerInput.value = starter;
        setMode('code_flow', { overrideCode: starter });
        showToast(`Loaded starter code for "${prob.title}"`);
    });
    el.psTraceAnswerBtn.addEventListener('click', () => {
        const code = el.psTopicAnswerInput.value.trim();
        if (!code)
            return showToast('Write your solution first');
        setMode('code_flow', { overrideCode: code });
        showToast('Loaded your answer into Left Editor for step-by-step visualization');
    });
    el.psVerifyCodeBtn.addEventListener('click', () => {
        const prob = TOPIC_PROBLEMS.find((p) => p.id === state.selectedProblemId);
        if (!prob)
            return;
        const candidateCode = el.psTopicAnswerInput.value.trim() ? el.psTopicAnswerInput.value : el.codeEditor.value;
        const res = verifyTopicSolution(prob, candidateCode, state.selectedLanguage);
        el.psTopicFeedback.className = `text-xs px-3 py-2.5 rounded-lg space-y-1 ${res.passed ? 'bg-emerald-50 text-emerald-900 border border-emerald-200' : 'bg-rose-50 text-rose-900 border border-rose-200'}`;
        el.psTopicFeedback.innerHTML = `<div class="font-bold">${escapeHtml(res.summary)}</div>${res.details.map((d) => `<div class="font-mono text-[11px]">${escapeHtml(d)}</div>`).join('')}`;
        el.psTopicFeedback.classList.remove('hidden');
        if (res.errorTrace?.diagnostic) {
            state.errorLine = res.errorTrace.diagnostic.line;
            renderEditorBackdrop();
        }
        void recordSolveAttempt(res.passed, prob.topic, 'topic', prob.id);
    });
    el.languageBtn.addEventListener('click', (e) => { e.stopPropagation(); el.languageMenu.classList.toggle('hidden'); });
    el.languageMenu.querySelectorAll('button[data-lang-option]').forEach((b) => {
        b.addEventListener('click', (e) => { e.stopPropagation(); el.languageMenu.classList.add('hidden'); if (b.dataset.langOption)
            setLanguage(b.dataset.langOption); });
    });
    el.codeEditor.addEventListener('input', () => {
        if (state.mode === 'architecture')
            state.architectureCode = el.codeEditor.value;
        else
            state.codeByLanguage[state.selectedLanguage] = el.codeEditor.value;
        renderEditorBackdrop();
        if (state.debounceTimer !== null)
            window.clearTimeout(state.debounceTimer);
        state.debounceTimer = window.setTimeout(() => {
            if (state.mode === 'architecture')
                renderArchitectureDiagram(false);
            else
                rebuildCodeFlowTrace();
        }, 300);
    });
    el.codeEditor.addEventListener('scroll', syncEditorScroll);
    el.codeEditor.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') {
            e.preventDefault();
            const s = el.codeEditor.selectionStart, end = el.codeEditor.selectionEnd;
            const indent = state.mode === 'code_flow' && state.selectedLanguage === 'python' ? '    ' : '  ';
            el.codeEditor.value = el.codeEditor.value.slice(0, s) + indent + el.codeEditor.value.slice(end);
            el.codeEditor.selectionStart = el.codeEditor.selectionEnd = s + indent.length;
            el.codeEditor.dispatchEvent(new Event('input'));
        }
    });
    el.clearEditorBtn.addEventListener('click', () => { el.codeEditor.value = ''; el.codeEditor.dispatchEvent(new Event('input')); el.codeEditor.focus(); });
    document.addEventListener('click', () => { el.languageMenu.classList.add('hidden'); });
    el.inspectorCloseBtn.addEventListener('click', () => { state.selectedNodeId = null; el.nodeInspectorCard.classList.add('hidden'); renderArchSvg(); });
    el.archAnimPlayBtn.addEventListener('click', () => (state.archAnimPlaying ? stopArchAnimation() : startArchAnimation()));
    el.archAnimStepBtn.addEventListener('click', () => {
        if (!state.archAnimSteps.length)
            return;
        stopArchAnimation();
        state.archAnimIndex = state.archAnimIndex >= state.archAnimSteps.length - 1 ? 0 : state.archAnimIndex + 1;
        renderArchSvg();
    });
    el.archAnimResetBtn.addEventListener('click', () => { stopArchAnimation(); state.archAnimIndex = -1; renderArchSvg(); });
    el.zoomInBtn.addEventListener('click', () => { state.zoom = Math.min(2.5, Number((state.zoom + 0.15).toFixed(2))); applyTransform(); });
    el.zoomOutBtn.addEventListener('click', () => { state.zoom = Math.max(0.25, Number((state.zoom - 0.15).toFixed(2))); applyTransform(); });
    el.zoomFitBtn.addEventListener('click', fitDiagramToViewport);
    el.svgViewport.addEventListener('mousedown', (e) => { if (e.button !== 0)
        return; state.isPanning = true; state.panStartX = e.clientX - state.panX; state.panStartY = e.clientY - state.panY; });
    window.addEventListener('mousemove', (e) => { if (!state.isPanning)
        return; state.panX = e.clientX - state.panStartX; state.panY = e.clientY - state.panStartY; applyTransform(); });
    window.addEventListener('mouseup', () => { state.isPanning = false; });
    el.svgViewport.addEventListener('wheel', (e) => {
        e.preventDefault();
        const r = el.svgViewport.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
        const next = Math.min(2.5, Math.max(0.25, state.zoom * (e.deltaY < 0 ? 1.1 : 0.9))), ratio = next / state.zoom;
        state.panX = mx - (mx - state.panX) * ratio;
        state.panY = my - (my - state.panY) * ratio;
        state.zoom = Number(next.toFixed(2));
        applyTransform();
    }, { passive: false });
    el.runStdinBtn.addEventListener('click', () => { rebuildCodeFlowTrace(); showToast('Executed with stdin input'); });
    el.flowPlayBtn.addEventListener('click', startAutoPlay);
    el.flowPauseBtn.addEventListener('click', stopAutoPlay);
    el.flowPrevBtn.addEventListener('click', () => { stopAutoPlay(); if (state.stepIndex > 0) {
        state.stepIndex--;
        renderCodeFlowStep();
    } });
    el.flowNextBtn.addEventListener('click', () => {
        stopAutoPlay();
        if (!state.executionHistory.length)
            rebuildCodeFlowTrace();
        if (state.stepIndex < state.executionHistory.length - 1) {
            state.stepIndex++;
            renderCodeFlowStep();
        }
    });
    el.flowResetBtn.addEventListener('click', () => { rebuildCodeFlowTrace(); });
    el.flowSpeedSelect.addEventListener('change', () => { if (state.playTimer !== null)
        startAutoPlay(); });
    el.flowStepSlider.addEventListener('input', () => { stopAutoPlay(); state.stepIndex = Number(el.flowStepSlider.value) || 0; renderCodeFlowStep(); });
}
async function init() {
    bindEvents();
    setLanguage('typescript', { skipEditor: true });
    const savedEmail = localStorage.getItem(STORAGE_EMAIL_KEY);
    if (savedEmail)
        await restoreSession(savedEmail);
    setMode('architecture', { overrideCode: DEFAULT_ARCH_DSL });
}
void init();
