const SVG_NS = 'http://www.w3.org/2000/svg';
const CONTROL_KEYWORDS = new Set([
    'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'catch', 'try', 'finally',
    'return', 'throw', 'typeof', 'instanceof', 'new', 'delete', 'await', 'yield',
    'super', 'this', 'import', 'from', 'export', 'class', 'interface', 'type',
    'print', 'len', 'range', 'str', 'int', 'float', 'bool', 'list', 'dict', 'set',
    'tuple', 'console', 'log', 'warn', 'error', 'push', 'pop', 'map', 'filter',
    'reduce', 'forEach', 'slice', 'splice', 'join', 'split', 'trim', 'Math', 'Date',
]);
const NODE_STYLES = {
    user: { fill: '#FFFFFF', stroke: '#0284C7', badgeBg: '#E0F2FE', badgeText: '#0369A1', iconColor: '#0284C7', defaultTag: 'Actor' },
    frontend: { fill: '#F0F9FF', stroke: '#0284C7', badgeBg: '#E0F2FE', badgeText: '#0369A1', iconColor: '#0284C7', defaultTag: 'Browser' },
    api: { fill: '#ECFDF5', stroke: '#059669', badgeBg: '#D1FAE5', badgeText: '#065F46', iconColor: '#059669', defaultTag: 'Express API' },
    database: { fill: '#FFFFFF', stroke: '#059669', badgeBg: '#ECFDF5', badgeText: '#047857', iconColor: '#059669', defaultTag: 'Database' },
    service: { fill: '#FFFFFF', stroke: '#64748B', badgeBg: '#F1F5F9', badgeText: '#334155', iconColor: '#475569', defaultTag: 'Module' },
};
function makeNodeId(label) {
    return 'node_' + label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}
function escapeXml(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function truncateLabel(text, maxLen = 24) {
    return text.length > maxLen ? text.slice(0, maxLen - 1) + '…' : text;
}
function inferNodeCategory(name, tag) {
    const s = `${name} ${tag}`.toLowerCase();
    if (/(mysql|postgres|sqlite|mongo|redis|db\b|database|sql|storage|table|bucket|cache)/.test(s))
        return 'database';
    if (/(user|client|actor|customer|student|admin|visitor|person|mobile)/.test(s))
        return 'user';
    if (/(frontend|browser|react|vue|angular|next|ui|web\s*app|html|spa|vite)/.test(s))
        return 'frontend';
    if (/(api|express|node|server|backend|gateway|service|controller|middleware|auth|jwt|worker|queue)/.test(s))
        return 'api';
    return 'service';
}
function buildNodeMeta(label, tag, category, language) {
    const lower = `${label} ${tag}`.toLowerCase();
    const portMatch = lower.match(/\b(3000|3306|5173|5432|6379|8080|8000|443|80)\b/);
    const defaults = {
        user: {
            component: label,
            runtime: tag || 'End-User Client',
            port: 'HTTPS (443)',
            auth: /admin/.test(lower) ? 'Role-Based Admin Auth' : 'Email Session',
            details: 'Initiates interactive requests to the frontend application.',
        },
        frontend: {
            component: label,
            runtime: tag || 'Browser SPA (HTML5 / TypeScript)',
            port: portMatch ? portMatch[1] : '3000 / Static',
            auth: 'Session + CORS',
            details: 'Renders the split-screen visualizer, traces TS & Python, and communicates via REST.',
        },
        api: {
            component: label,
            runtime: tag || 'Node.js + Express (TypeScript)',
            port: portMatch ? portMatch[1] : '3000',
            auth: /auth|jwt|gateway/.test(lower) ? 'JWT / Email Guard' : 'CORS + Type-Safe Middleware',
            details: 'Validates payloads, stores user progress, and handles shared snippets.',
        },
        database: {
            component: label,
            runtime: /redis/.test(lower) ? 'Redis Store' : 'JSON / MySQL Storage',
            port: portMatch ? portMatch[1] : /redis/.test(lower) ? '6379' : '3306',
            auth: 'Server-side Store',
            details: 'Persists user email sessions, daily/weekly/monthly solve analytics, and snippets.',
        },
        service: {
            component: label,
            runtime: language ? `${language.toUpperCase()} Function` : tag || 'Application Module',
            port: 'In-Process Call',
            auth: 'Internal Scope',
            details: `Function or service module (${tag || 'helper'}) extracted from source structure.`,
        },
    };
    return defaults[category];
}
function parseNodeToken(rawToken) {
    const cleaned = rawToken.trim();
    const match = cleaned.match(/^(.+?)\s*\[([^\]]+)\]\s*$/);
    return match ? { label: match[1].trim(), tag: match[2].trim() } : { label: cleaned, tag: '' };
}
function detectInputKind(text) {
    const lines = text.split(/\r?\n/);
    let arrowLines = 0;
    let codeSignals = 0;
    let funcDecls = 0;
    for (const raw of lines) {
        const t = raw.trim();
        if (!t || t.startsWith('#') || t.startsWith('//'))
            continue;
        if (/->|-->/.test(t) && !/=>/.test(t))
            arrowLines++;
        if (/^(?:export\s+)?(?:async\s+)?function\s+[A-Za-z_$][\w$]*\s*\(/.test(t)) {
            funcDecls++;
            codeSignals += 2;
        }
        else if (/^(?:export\s+)?(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::\s*[^=]+)?=>/.test(t)) {
            funcDecls++;
            codeSignals += 2;
        }
        else if (/^(?:async\s+)?def\s+[A-Za-z_]\w*\s*\(/.test(t)) {
            funcDecls++;
            codeSignals += 2;
        }
        else if (/^(?:interface|type|if|for|while|switch|return|const|let|var|import|class)\b/.test(t) || /[;{}]$/.test(t))
            codeSignals++;
    }
    if (funcDecls >= 2 && arrowLines === 0)
        return 'callgraph';
    if (arrowLines > 0 && funcDecls < 2)
        return 'dsl';
    if (lines.length >= 15 && codeSignals >= 6 && arrowLines === 0)
        return 'callgraph';
    return 'dsl';
}
function parseArchitectureDSL(text) {
    const lines = text.split(/\r?\n/);
    const nodeMap = new Map();
    const edges = [];
    const warnings = [];
    const upsert = (label, tag) => {
        const clean = label.trim();
        if (!clean)
            return null;
        const id = makeNodeId(clean);
        const existing = nodeMap.get(id);
        if (existing) {
            if (tag && !existing.tag) {
                existing.tag = tag;
                existing.category = inferNodeCategory(existing.label, tag);
                existing.meta = buildNodeMeta(existing.label, tag, existing.category);
            }
            return existing;
        }
        const category = inferNodeCategory(clean, tag);
        const node = { id, label: clean, tag, category, meta: buildNodeMeta(clean, tag, category) };
        nodeMap.set(id, node);
        return node;
    };
    lines.forEach((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line || line.startsWith('#') || line.startsWith('//') || line.startsWith('--'))
            return;
        if (!/--+>/.test(line) && !/->/.test(line)) {
            const solo = parseNodeToken(line);
            if (solo.label && /^[A-Za-z0-9 _./-]+$/.test(solo.label))
                upsert(solo.label, solo.tag);
            else
                warnings.push(`Line ${idx + 1}: Ignored unrecognized syntax`);
            return;
        }
        const segs = line.split(/\s*--+>\s*|\s*->\s*/);
        let prev = null;
        for (let s = 0; s < segs.length; s++) {
            let seg = segs[s].trim();
            let edgeLabel = '';
            if (s > 0) {
                const m = seg.match(/^\[([^\]]+)\]\s*(.+)$/);
                if (m) {
                    edgeLabel = m[1].trim();
                    seg = m[2].trim();
                }
            }
            const parsed = parseNodeToken(seg);
            if (!parsed.label)
                continue;
            const curr = upsert(parsed.label, parsed.tag);
            if (prev && curr)
                edges.push({ id: `edge_${edges.length + 1}`, from: prev.id, to: curr.id, label: edgeLabel });
            prev = curr;
        }
    });
    return { kind: 'dsl', language: 'dsl', lineCount: lines.length, nodes: Array.from(nodeMap.values()), edges, warnings };
}
function parseCodeCallGraph(rawCode) {
    const isPython = /^\s*(?:async\s+)?def\s+[A-Za-z_]\w*\s*\(/m.test(rawCode);
    const language = isPython ? 'python' : 'typescript';
    const lines = rawCode.split(/\r?\n/);
    const functions = [];
    const seen = new Set();
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        if (!trimmed)
            continue;
        if (isPython) {
            const m = line.match(/^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/);
            if (m && !seen.has(m[2])) {
                const indent = m[1].length;
                let endLine = lines.length - 1;
                for (let j = i + 1; j < lines.length; j++) {
                    if (!lines[j].trim())
                        continue;
                    const nextIndent = (lines[j].match(/^(\s*)/) || ['', ''])[1].length;
                    if (nextIndent <= indent) {
                        endLine = j - 1;
                        break;
                    }
                }
                functions.push({ name: m[2], startLine: i, endLine });
                seen.add(m[2]);
            }
            continue;
        }
        const fnMatch = trimmed.match(/^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]+>)?\s*\(/) ||
            trimmed.match(/^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::\s*[^=]+)?=>\s*\{?/);
        if (fnMatch && !seen.has(fnMatch[1])) {
            let depth = 0, opened = false, endLine = lines.length - 1;
            for (let j = i; j < lines.length; j++) {
                for (const ch of lines[j]) {
                    if (ch === '{') {
                        depth++;
                        opened = true;
                    }
                    else if (ch === '}' && opened && --depth <= 0) {
                        endLine = j;
                        j = lines.length;
                        break;
                    }
                }
            }
            functions.push({ name: fnMatch[1], startLine: i, endLine });
            seen.add(fnMatch[1]);
        }
    }
    const edges = [];
    const edgeSet = new Set();
    const callRegex = /(?:^|[^.\w$])([A-Za-z_$][\w$]*)\s*\(/g;
    for (const fn of functions) {
        const body = lines.slice(fn.startLine + 1, fn.endLine + 1).join('\n');
        callRegex.lastIndex = 0;
        let m;
        while ((m = callRegex.exec(body)) !== null) {
            const callee = m[1];
            if (!callee || CONTROL_KEYWORDS.has(callee) || callee === fn.name || !seen.has(callee))
                continue;
            const key = `${fn.name}->${callee}`;
            if (!edgeSet.has(key)) {
                edgeSet.add(key);
                edges.push({ id: `call_${edges.length + 1}`, from: makeNodeId(fn.name), to: makeNodeId(callee), label: 'calls' });
            }
        }
    }
    const inDeg = new Map();
    const outDeg = new Map();
    functions.forEach((f) => { inDeg.set(makeNodeId(f.name), 0); outDeg.set(makeNodeId(f.name), 0); });
    edges.forEach((e) => { inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1); outDeg.set(e.from, (outDeg.get(e.from) || 0) + 1); });
    const nodes = functions.map((fn) => {
        const id = makeNodeId(fn.name);
        const isEntry = (inDeg.get(id) || 0) === 0 && (outDeg.get(id) || 0) > 0;
        const isLeaf = (outDeg.get(id) || 0) === 0;
        let category = 'api';
        let tag = 'function';
        if (fn.name === 'main' || isEntry) {
            category = 'frontend';
            tag = 'entry';
        }
        else if (/(db|sql|query|save|persist|insert|fetch|read)/i.test(fn.name) && isLeaf) {
            category = 'database';
            tag = 'I/O leaf';
        }
        else if (isLeaf) {
            category = 'service';
            tag = 'helper';
        }
        const label = `${fn.name}()`;
        const meta = buildNodeMeta(label, tag, category, language);
        meta.details = `Defined at line ${fn.startLine + 1} (${language.toUpperCase()}). In-degree: ${inDeg.get(id) || 0}, Out-degree: ${outDeg.get(id) || 0}.`;
        return { id, label, tag, category, lineNumber: fn.startLine + 1, meta };
    });
    return { kind: 'callgraph', language, lineCount: lines.length, nodes, edges, warnings: [] };
}
export function parseArchitectureInput(text) {
    return detectInputKind(text) === 'callgraph' ? parseCodeCallGraph(text) : parseArchitectureDSL(text);
}
function renderIconSvg(category, x, y, color) {
    if (category === 'user') {
        return `<g transform="translate(${x}, ${y})"><circle cx="14" cy="14" r="14" fill="#E0F2FE"/><circle cx="14" cy="10.5" r="4" fill="none" stroke="${color}" stroke-width="1.8"/><path d="M7.5 21c.8-3.4 3.2-5 6.5-5s5.7 1.6 6.5 5" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/></g>`;
    }
    if (category === 'frontend') {
        return `<g transform="translate(${x}, ${y})"><rect width="28" height="28" rx="7" fill="#E0F2FE"/><rect x="5" y="7" width="18" height="14" rx="2.5" fill="none" stroke="${color}" stroke-width="1.7"/><line x1="5" y1="11.5" x2="23" y2="11.5" stroke="${color}" stroke-width="1.5"/><circle cx="8" cy="9.2" r="0.9" fill="${color}"/><circle cx="10.8" cy="9.2" r="0.9" fill="${color}"/></g>`;
    }
    if (category === 'database') {
        return `<g transform="translate(${x}, ${y})"><rect width="28" height="28" rx="7" fill="#D1FAE5"/><ellipse cx="14" cy="9" rx="7.5" ry="2.8" fill="none" stroke="${color}" stroke-width="1.7"/><path d="M6.5 9v10c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8V9" fill="none" stroke="${color}" stroke-width="1.7"/><path d="M6.5 14c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8" fill="none" stroke="${color}" stroke-width="1.5"/></g>`;
    }
    if (category === 'api') {
        return `<g transform="translate(${x}, ${y})"><rect width="28" height="28" rx="7" fill="#D1FAE5"/><rect x="6" y="7" width="16" height="6" rx="1.8" fill="none" stroke="${color}" stroke-width="1.6"/><rect x="6" y="15.5" width="16" height="6" rx="1.8" fill="none" stroke="${color}" stroke-width="1.6"/><circle cx="9.2" cy="10" r="1" fill="${color}"/><circle cx="9.2" cy="18.5" r="1" fill="${color}"/></g>`;
    }
    return `<g transform="translate(${x}, ${y})"><rect width="28" height="28" rx="7" fill="#F1F5F9"/><path d="M10.5 10.5L7 14l3.5 3.5M17.5 10.5L21 14l-3.5 3.5M15 9.5l-2 9" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}
function computeGraphLayout(graph) {
    const { nodes, edges } = graph;
    if (nodes.length === 0)
        return { positions: new Map(), width: 640, height: 340, orientation: 'horizontal' };
    const adj = new Map();
    const inDeg = new Map();
    nodes.forEach((n) => { adj.set(n.id, []); inDeg.set(n.id, 0); });
    edges.forEach((e) => {
        if (adj.has(e.from) && inDeg.has(e.to)) {
            adj.get(e.from).push(e.to);
            inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1);
        }
    });
    const layerOf = new Map();
    const queue = nodes.filter((n) => (inDeg.get(n.id) || 0) === 0).map((n) => n.id);
    if (queue.length === 0)
        queue.push(nodes[0].id);
    queue.forEach((id) => layerOf.set(id, 0));
    for (let head = 0; head < queue.length; head++) {
        const curr = queue[head];
        const cl = layerOf.get(curr) || 0;
        for (const nxt of adj.get(curr) || []) {
            if (!layerOf.has(nxt)) {
                layerOf.set(nxt, cl + 1);
                queue.push(nxt);
            }
            else if ((layerOf.get(nxt) || 0) < cl + 1 && cl + 1 <= nodes.length)
                layerOf.set(nxt, cl + 1);
        }
    }
    nodes.forEach((n) => { if (!layerOf.has(n.id))
        layerOf.set(n.id, 0); });
    const layers = [];
    nodes.forEach((n) => {
        const l = layerOf.get(n.id) || 0;
        if (!layers[l])
            layers[l] = [];
        layers[l].push(n);
    });
    const isCall = graph.kind === 'callgraph' || nodes.length > 7;
    const orientation = isCall ? 'vertical' : 'horizontal';
    const NODE_W = isCall ? 236 : 220;
    const NODE_H = 74;
    const GAP_X = isCall ? 44 : 96;
    const GAP_Y = isCall ? 76 : 46;
    const PAD = 48;
    const positions = new Map();
    const nonEmpty = layers.filter(Boolean);
    const maxPerLayer = Math.max(...nonEmpty.map((l) => l.length), 1);
    if (orientation === 'horizontal') {
        const maxH = maxPerLayer * NODE_H + (maxPerLayer - 1) * GAP_Y;
        nonEmpty.forEach((ln, lIdx) => {
            const lh = ln.length * NODE_H + (ln.length - 1) * GAP_Y;
            const startY = PAD + (maxH - lh) / 2;
            ln.forEach((n, nIdx) => positions.set(n.id, { x: PAD + lIdx * (NODE_W + GAP_X), y: startY + nIdx * (NODE_H + GAP_Y), w: NODE_W, h: NODE_H }));
        });
        return { positions, width: Math.max(PAD * 2 + nonEmpty.length * NODE_W + Math.max(0, nonEmpty.length - 1) * GAP_X, 420), height: Math.max(PAD * 2 + maxH, 260), orientation };
    }
    const maxW = maxPerLayer * NODE_W + (maxPerLayer - 1) * GAP_X;
    nonEmpty.forEach((ln, lIdx) => {
        const lw = ln.length * NODE_W + (ln.length - 1) * GAP_X;
        const startX = PAD + (maxW - lw) / 2;
        ln.forEach((n, nIdx) => positions.set(n.id, { x: startX + nIdx * (NODE_W + GAP_X), y: PAD + lIdx * (NODE_H + GAP_Y), w: NODE_W, h: NODE_H }));
    });
    return { positions, width: Math.max(PAD * 2 + maxW, 420), height: Math.max(PAD * 2 + nonEmpty.length * NODE_H + Math.max(0, nonEmpty.length - 1) * GAP_Y, 260), orientation };
}
export function buildArchitectureAnimationSequence(graph) {
    if (!graph.nodes.length)
        return [];
    const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
    const outEdges = new Map();
    const inDeg = new Map();
    graph.nodes.forEach((n) => { outEdges.set(n.id, []); inDeg.set(n.id, 0); });
    graph.edges.forEach((e) => {
        if (outEdges.has(e.from) && inDeg.has(e.to)) {
            outEdges.get(e.from).push(e);
            inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1);
        }
    });
    const roots = graph.nodes.filter((n) => (inDeg.get(n.id) || 0) === 0);
    const queue = roots.length > 0 ? roots.slice() : [graph.nodes[0]];
    const visitedEdges = new Set();
    const visitedNodes = new Set();
    const steps = [];
    while (queue.length > 0 || visitedNodes.size < graph.nodes.length) {
        if (queue.length === 0) {
            const next = graph.nodes.find((n) => !visitedNodes.has(n.id));
            if (!next)
                break;
            queue.push(next);
        }
        const curr = queue.shift();
        if (!visitedNodes.has(curr.id)) {
            visitedNodes.add(curr.id);
            steps.push({ type: 'node', nodeId: curr.id, caption: `${curr.label} ${(inDeg.get(curr.id) || 0) === 0 ? 'initiates flow' : 'active'}` });
        }
        for (const edge of outEdges.get(curr.id) || []) {
            if (visitedEdges.has(edge.id))
                continue;
            visitedEdges.add(edge.id);
            const target = nodeById.get(edge.to);
            if (!target)
                continue;
            steps.push({
                type: 'edge',
                edgeId: edge.id,
                fromId: curr.id,
                toId: target.id,
                caption: `${curr.label} --${edge.label ? `[${edge.label}]` : 'request'}--> ${target.label}`,
            });
            if (!visitedNodes.has(target.id)) {
                visitedNodes.add(target.id);
                steps.push({ type: 'node', nodeId: target.id, caption: `${target.label} ${target.category === 'database' ? 'processes query' : 'handles step'}` });
                queue.push(target);
            }
            else {
                steps.push({ type: 'node', nodeId: target.id, caption: `${target.label} receives payload` });
            }
        }
    }
    return steps;
}
export function buildDiagramSvgString(graph, opts = {}) {
    const { positions, width, height, orientation } = computeGraphLayout(graph);
    if (graph.nodes.length === 0) {
        return `<svg xmlns="${SVG_NS}" viewBox="0 0 600 320" width="600" height="320">${opts.includeBackground ? '<rect width="600" height="320" fill="#F8FAFC"/>' : ''}<text x="300" y="152" text-anchor="middle" font-family="Inter, sans-serif" font-size="15" font-weight="600" fill="#475569">Start typing DSL or paste TypeScript / Python functions</text><text x="300" y="178" text-anchor="middle" font-family="Inter, sans-serif" font-size="12.5" fill="#94A3B8">Example: User [Actor] -&gt; [access] Frontend [Browser]</text></svg>`;
    }
    const visitedNodes = opts.visitedNodeIds || new Set();
    const visitedEdges = opts.visitedEdgeIds || new Set();
    const defs = `<defs><marker id="arrow-emerald" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#059669"/></marker><marker id="arrow-slate" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#64748B"/></marker><filter id="card-shadow" x="-10%" y="-12%" width="120%" height="130%"><feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#0F172A" flood-opacity="0.06"/></filter></defs>`;
    const bg = opts.includeBackground ? `<rect width="${width}" height="${height}" fill="#F8FAFC"/><pattern id="export-dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.15" fill="#CBD5E1"/></pattern><rect width="${width}" height="${height}" fill="url(#export-dots)"/>` : '';
    const edgeXml = graph.edges.map((edge) => {
        const fb = positions.get(edge.from), tb = positions.get(edge.to);
        if (!fb || !tb)
            return '';
        let x1, y1, x2, y2, pathD, lx, ly;
        if (orientation === 'horizontal') {
            if (tb.x >= fb.x) {
                x1 = fb.x + fb.w;
                y1 = fb.y + fb.h / 2;
                x2 = tb.x - 3;
                y2 = tb.y + tb.h / 2;
                const dx = Math.max(36, Math.abs(x2 - x1) * 0.45);
                pathD = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                lx = (x1 + x2) / 2;
                ly = (y1 + y2) / 2 - 12;
            }
            else {
                x1 = fb.x + fb.w / 2;
                y1 = fb.y + fb.h;
                x2 = tb.x + tb.w / 2;
                y2 = tb.y + tb.h + 4;
                const ay = Math.max(y1, y2) + 46;
                pathD = `M ${x1} ${y1} C ${x1} ${ay}, ${x2} ${ay}, ${x2} ${y2}`;
                lx = (x1 + x2) / 2;
                ly = ay - 10;
            }
        }
        else if (tb.y >= fb.y) {
            x1 = fb.x + fb.w / 2;
            y1 = fb.y + fb.h;
            x2 = tb.x + tb.w / 2;
            y2 = tb.y - 3;
            const dy = Math.max(28, Math.abs(y2 - y1) * 0.45);
            pathD = `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
            lx = (x1 + x2) / 2;
            ly = (y1 + y2) / 2;
        }
        else {
            x1 = fb.x + fb.w;
            y1 = fb.y + fb.h / 2;
            x2 = tb.x + tb.w + 4;
            y2 = tb.y + tb.h / 2;
            const ax = Math.max(x1, x2) + 48;
            pathD = `M ${x1} ${y1} C ${ax} ${y1}, ${ax} ${y2}, ${x2} ${y2}`;
            lx = ax - 8;
            ly = (y1 + y2) / 2;
        }
        const isCall = graph.kind === 'callgraph';
        const isAct = Boolean(opts.animActive && opts.activeAnimEdgeId === edge.id);
        const isVis = Boolean(opts.animActive && visitedEdges.has(edge.id));
        const stroke = isAct ? '#059669' : isVis ? '#0284C7' : isCall ? '#64748B' : '#059669';
        const marker = isAct ? 'url(#arrow-emerald)' : isCall && !isVis ? 'url(#arrow-slate)' : 'url(#arrow-emerald)';
        const cls = isAct ? 'arch-edge arch-edge-active' : opts.animActive && !isVis ? 'arch-edge arch-edge-dimmed' : 'arch-edge';
        let labelXml = '';
        if (edge.label) {
            const txt = truncateLabel(edge.label, 20);
            const pw = Math.max(54, txt.length * 7.2 + 18);
            labelXml = `<g><rect x="${lx - pw / 2}" y="${ly - 11}" width="${pw}" height="22" rx="11" fill="${isAct ? '#ECFDF5' : '#FFFFFF'}" stroke="${isAct ? '#059669' : '#CBD5E1'}" stroke-width="${isAct ? '1.5' : '1'}"/><text x="${lx}" y="${ly + 3.5}" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" font-weight="600" fill="${isAct ? '#065F46' : '#0F172A'}">${escapeXml(txt)}</text></g>`;
        }
        return `<g class="${cls}" data-edge-id="${escapeXml(edge.id)}"><path class="arch-edge-path" d="${pathD}" fill="none" stroke="${stroke}" stroke-width="${isAct ? '3' : '2'}" marker-end="${marker}"/>${labelXml}</g>`;
    }).join('');
    const nodeXml = graph.nodes.map((node) => {
        const b = positions.get(node.id);
        if (!b)
            return '';
        const st = NODE_STYLES[node.category];
        const tag = truncateLabel(node.tag || st.defaultTag, 18);
        const title = truncateLabel(node.label, 25);
        const isSel = opts.selectedNodeId === node.id;
        const isAct = Boolean(opts.animActive && opts.activeAnimNodeId === node.id);
        const isVis = Boolean(opts.animActive && visitedNodes.has(node.id));
        const cls = opts.animActive && !isAct && !isVis ? 'arch-node arch-node-dimmed' : 'arch-node';
        return `<g class="${cls}" data-node-id="${escapeXml(node.id)}" filter="url(#card-shadow)">
      ${isAct ? `<rect class="arch-active-halo" x="${b.x - 5}" y="${b.y - 5}" width="${b.w + 10}" height="${b.h + 10}" rx="16" fill="none" stroke="#10B981" stroke-width="3"/>` : ''}
      ${isSel && !isAct ? `<rect x="${b.x - 4}" y="${b.y - 4}" width="${b.w + 8}" height="${b.h + 8}" rx="15" fill="none" stroke="#10B981" stroke-width="2.5" stroke-dasharray="5 3"/>` : ''}
      <rect class="node-card-bg" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="12" fill="${isAct ? '#ECFDF5' : st.fill}" stroke="${isAct ? '#059669' : st.stroke}" stroke-width="${isAct ? '2.4' : '1.8'}"/>
      ${isAct ? `<circle cx="${b.x + b.w - 13}" cy="${b.y + 13}" r="4.5" fill="#10B981"/>` : ''}
      ${renderIconSvg(node.category, b.x + 14, b.y + 14, st.iconColor)}
      <text x="${b.x + 52}" y="${b.y + 30}" font-family="Inter, sans-serif" font-size="13.5" font-weight="700" fill="#0F172A">${escapeXml(title)}</text>
      <rect x="${b.x + 52}" y="${b.y + 40}" width="${Math.max(46, tag.length * 6.8 + 14)}" height="20" rx="6" fill="${st.badgeBg}"/>
      <text x="${b.x + 59}" y="${b.y + 53.5}" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="600" fill="${st.badgeText}">${escapeXml(tag)}</text>
    </g>`;
    }).join('');
    return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${defs}${bg}<g class="diagram-edges">${edgeXml}</g><g class="diagram-nodes">${nodeXml}</g><g id="arch-packet-layer"></g></svg>`;
}
export function buildCodeFlowSnapshotSvg(step, stepIndex, totalSteps, langLabel) {
    const vars = step ? step.variables : [];
    const arrays = step ? step.arrays : [];
    const stack = step ? step.callStack : [];
    const width = 760;
    const height = Math.max(440, 180 + Math.max(vars.length, 3) * 34 + arrays.length * 80);
    const varRows = vars.slice(0, 10).map((v, i) => {
        const y = 148 + i * 32;
        return `<rect x="36" y="${y}" width="320" height="26" rx="6" fill="${v.changed ? '#ECFDF5' : '#F8FAFC'}" stroke="${v.changed ? '#10B981' : '#E2E8F0'}"/><text x="48" y="${y + 17}" font-family="JetBrains Mono, monospace" font-size="12" font-weight="600" fill="#0F172A">${escapeXml(v.name)}</text><text x="344" y="${y + 17}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="12" fill="#0284C7">${escapeXml(truncateLabel(v.display, 26))}</text>`;
    }).join('');
    const stackRows = stack.slice(0, 6).map((f, i) => {
        const y = 148 + i * 34;
        return `<rect x="388" y="${y}" width="336" height="28" rx="6" fill="${f.isActive ? '#E0F2FE' : '#F8FAFC'}" stroke="#CBD5E1"/><text x="400" y="${y + 18}" font-family="JetBrains Mono, monospace" font-size="12" font-weight="600" fill="#0369A1">${escapeXml(f.name)}(${escapeXml(truncateLabel(f.argsText, 24))})</text>`;
    }).join('');
    const arrStartY = 176 + Math.max(vars.length, stack.length, 2) * 34;
    const arrBlocks = arrays.slice(0, 4).map((arr, idx) => {
        const baseY = arrStartY + idx * 78;
        const cells = arr.items.slice(0, 12).map((item, cIdx) => {
            const cx = 36 + cIdx * 56;
            return `<rect x="${cx}" y="${baseY + 22}" width="50" height="34" rx="6" fill="${item.highlighted ? '#D1FAE5' : '#FFFFFF'}" stroke="${item.highlighted ? '#059669' : '#CBD5E1'}" stroke-width="1.5"/><text x="${cx + 25}" y="${baseY + 43}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="12" font-weight="700" fill="#0F172A">${escapeXml(truncateLabel(item.value, 6))}</text><text x="${cx + 25}" y="${baseY + 67}" text-anchor="middle" font-family="Inter, sans-serif" font-size="10" fill="#64748B">[${cIdx}]</text>`;
        }).join('');
        return `<text x="36" y="${baseY + 14}" font-family="JetBrains Mono, monospace" font-size="12.5" font-weight="700" fill="#059669">${escapeXml(arr.name)}[]</text>${cells}`;
    }).join('');
    return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
    <rect width="${width}" height="${height}" fill="#F8FAFC"/>
    <rect x="20" y="20" width="${width - 40}" height="82" rx="10" fill="#FFFFFF" stroke="#E2E8F0"/>
    <text x="36" y="45" font-family="Inter, sans-serif" font-size="15" font-weight="700" fill="#0F172A">${escapeXml(langLabel)} Code Flow — Step ${stepIndex + 1} / ${totalSteps}</text>
    <text x="36" y="67" font-family="JetBrains Mono, monospace" font-size="12" fill="#059669">Line ${step ? step.line : '-'}: ${escapeXml(truncateLabel(step ? step.description : '', 72))}</text>
    <text x="36" y="87" font-family="Inter, sans-serif" font-size="11.5" fill="#475569">Why: ${escapeXml(truncateLabel(step ? step.reason : '', 82))}</text>
    <text x="36" y="132" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="#334155">Variables &amp; Scope</text>${varRows}
    <text x="388" y="132" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="#334155">Call Stack</text>${stackRows}${arrBlocks}
  </svg>`;
}
export function downloadSvgFile(svgString, filename) {
    const url = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: filename });
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function downloadRasterFile(svgString, filename, format, scale = 2) {
    return new Promise((resolve, reject) => {
        const svgEl = new DOMParser().parseFromString(svgString, 'image/svg+xml').documentElement;
        const w = Number(svgEl.getAttribute('width')) || 800;
        const h = Number(svgEl.getAttribute('height')) || 500;
        const svgUrl = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }));
        const img = new Image();
        img.onload = () => {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = w * scale;
                canvas.height = h * scale;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#F8FAFC';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.scale(scale, scale);
                ctx.drawImage(img, 0, 0, w, h);
                const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
                canvas.toBlob((blob) => {
                    URL.revokeObjectURL(svgUrl);
                    if (!blob)
                        return reject(new Error(`${format.toUpperCase()} export failed.`));
                    const outUrl = URL.createObjectURL(blob);
                    const link = Object.assign(document.createElement('a'), { href: outUrl, download: filename });
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                    setTimeout(() => URL.revokeObjectURL(outUrl), 1000);
                    resolve();
                }, mime, 0.95);
            }
            catch (err) {
                URL.revokeObjectURL(svgUrl);
                reject(err);
            }
        };
        img.onerror = () => { URL.revokeObjectURL(svgUrl); reject(new Error('Failed to render SVG to image.')); };
        img.src = svgUrl;
    });
}
