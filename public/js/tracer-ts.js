import { buildErrorDiagnostic, isInputRequestError } from './diagnostics.js';
const MAX_STEPS = 4000;
const RETURN_SIGNAL = Symbol('RETURN');
const BREAK_SIGNAL = Symbol('BREAK');
const CONTINUE_SIGNAL = Symbol('CONTINUE');
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function isClosure(v) {
    return Boolean(v && typeof v === 'object' && v.__isClosure);
}
function isClassValue(v) {
    return Boolean(v && typeof v === 'object' && v.__isClass);
}
export function formatTsValue(val, depth = 0) {
    if (val === null)
        return 'null';
    if (val === undefined)
        return 'undefined';
    if (typeof val === 'string')
        return JSON.stringify(val);
    if (typeof val === 'number' || typeof val === 'boolean')
        return String(val);
    if (typeof val === 'function' || isClosure(val))
        return `fn ${isClosure(val) ? val.name : 'native'}()`;
    if (isClassValue(val))
        return `class ${val.name}`;
    if (val instanceof Error)
        return `${val.name}: ${val.message}`;
    if (val instanceof Set) {
        const items = Array.from(val).slice(0, 10).map((x) => formatTsValue(x, depth + 1));
        return `Set(${val.size}) { ${items.join(', ')} }`;
    }
    if (val instanceof Map) {
        const items = Array.from(val.entries()).slice(0, 6).map(([k, v]) => `${formatTsValue(k, depth + 1)} => ${formatTsValue(v, depth + 1)}`);
        return `Map(${val.size}) { ${items.join(', ')} }`;
    }
    if (Array.isArray(val)) {
        if (depth > 1)
            return `[Array(${val.length})]`;
        const items = val.slice(0, 12).map((x) => formatTsValue(x, depth + 1));
        if (val.length > 12)
            items.push('...');
        return `[${items.join(', ')}]`;
    }
    if (typeof val === 'object') {
        if (depth > 1)
            return '{...}';
        const entries = Object.entries(val).slice(0, 6).map(([k, v]) => `${k}: ${formatTsValue(v, depth + 1)}`);
        return `{ ${entries.join(', ')} }`;
    }
    return String(val);
}
function getValueType(val) {
    if (val === null)
        return 'null';
    if (Array.isArray(val))
        return `array[${val.length}]`;
    if (val instanceof Set)
        return `Set(${val.size})`;
    if (val instanceof Map)
        return `Map(${val.size})`;
    if (val instanceof Error)
        return val.name;
    if (isClosure(val))
        return 'function';
    if (isClassValue(val))
        return 'class';
    return typeof val;
}
function decodeVlq(segment) {
    const values = [];
    let i = 0;
    while (i < segment.length) {
        let result = 0, shift = 0, cont = true;
        while (cont && i < segment.length) {
            const digit = B64.indexOf(segment[i++]);
            if (digit < 0)
                break;
            cont = (digit & 32) !== 0;
            result += (digit & 31) << shift;
            shift += 5;
        }
        values.push((result & 1) === 1 ? -(result >> 1) : result >> 1);
    }
    return values;
}
function buildLineMap(sourceMapText) {
    const map = new Map();
    if (!sourceMapText)
        return map;
    try {
        const parsed = JSON.parse(sourceMapText);
        if (!parsed.mappings)
            return map;
        let origLine = 0;
        parsed.mappings.split(';').forEach((lineStr, genIdx) => {
            if (!lineStr)
                return;
            for (const seg of lineStr.split(',')) {
                const v = decodeVlq(seg);
                if (v.length >= 4) {
                    origLine += v[2];
                    if (!map.has(genIdx + 1))
                        map.set(genIdx + 1, origLine + 1);
                }
            }
        });
    }
    catch { /* ignore malformed sourcemap */ }
    return map;
}
function transpileTypeScript(sourceCode) {
    if (typeof ts !== 'undefined' && typeof ts.transpileModule === 'function') {
        const out = ts.transpileModule(sourceCode, {
            fileName: 'algorithm.ts',
            reportDiagnostics: true,
            compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None, sourceMap: true, removeComments: false },
        });
        const firstErr = (out.diagnostics || []).find((d) => d.category === ts.DiagnosticCategory.Error);
        if (firstErr && firstErr.file && firstErr.start !== undefined) {
            const pos = firstErr.file.getLineAndCharacterOfPosition(firstErr.start);
            const msg = ts.flattenDiagnosticMessageText(firstErr.messageText, ' ');
            return { jsCode: out.outputText, lineMap: buildLineMap(out.sourceMapText), syntaxError: { line: pos.line + 1, message: `SyntaxError: ${msg}` } };
        }
        return { jsCode: out.outputText, lineMap: buildLineMap(out.sourceMapText) };
    }
    return { jsCode: sourceCode, lineMap: new Map() };
}
export function traceTypeScriptExecution(sourceCode, stdinLines = []) {
    if (typeof acorn === 'undefined') {
        return { ok: false, error: 'Acorn parser not loaded.', diagnostic: buildErrorDiagnostic('Acorn parser not loaded', 1, 'typescript'), steps: [] };
    }
    const { jsCode, lineMap, syntaxError } = transpileTypeScript(sourceCode);
    if (syntaxError) {
        return {
            ok: false,
            error: `Line ${syntaxError.line}: ${syntaxError.message}`,
            diagnostic: buildErrorDiagnostic(syntaxError.message, syntaxError.line, 'typescript'),
            steps: [],
        };
    }
    const mapLine = (jsLine) => {
        const l = jsLine || 1;
        return lineMap.get(l) || l;
    };
    let ast;
    try {
        ast = acorn.parse(jsCode, { ecmaVersion: 2022, sourceType: 'script', locations: true, allowAwaitOutsideFunction: true });
    }
    catch (err) {
        const se = err;
        const line = mapLine(se.loc?.line);
        const msg = se.message || 'Invalid syntax';
        return { ok: false, error: `SyntaxError on line ${line}: ${msg}`, diagnostic: buildErrorDiagnostic(`SyntaxError: ${msg}`, line, 'typescript'), steps: [] };
    }
    const executionHistory = [];
    const logs = [];
    let stdinCursor = 0;
    let lastExecLine = 1;
    const globalScope = { parent: null, label: 'global', vars: new Map() };
    let activeScope = globalScope;
    const callStack = [{ name: 'global', argsText: '', scope: globalScope }];
    let changedVars = new Set();
    let arrayHighlights = new Map();
    let prevSnapshot = new Map();
    const builtins = {
        Math, Number, String, Boolean, Array, Object, JSON, Set, Map,
        Error, TypeError, RangeError, Date, RegExp, Infinity, NaN,
        parseInt, parseFloat, isNaN, isFinite,
        prompt: (msg) => {
            const p = msg !== undefined ? String(msg) : 'Enter input:';
            if (stdinCursor < stdinLines.length)
                return stdinLines[stdinCursor++];
            throw { __needsInput: true, prompt: p };
        },
        alert: (msg) => logs.push(`[alert] ${msg !== undefined ? String(msg) : ''}`),
        console: {
            log: (...args) => logs.push(args.map((a) => (typeof a === 'string' ? a : formatTsValue(a))).join(' ')),
            warn: (...args) => logs.push('[warn] ' + args.map((a) => (typeof a === 'string' ? a : formatTsValue(a))).join(' ')),
            error: (...args) => logs.push('[error] ' + args.map((a) => (typeof a === 'string' ? a : formatTsValue(a))).join(' ')),
        },
    };
    const resolveScope = (scope, name) => {
        let curr = scope;
        while (curr) {
            if (curr.vars.has(name))
                return curr;
            curr = curr.parent;
        }
        return null;
    };
    const getVar = (scope, name) => {
        const found = resolveScope(scope, name);
        if (found)
            return found.vars.get(name);
        if (Object.prototype.hasOwnProperty.call(builtins, name))
            return builtins[name];
        throw new ReferenceError(`${name} is not defined`);
    };
    const setVar = (scope, name, val) => {
        const found = resolveScope(scope, name);
        (found || scope).vars.set(name, val);
    };
    const findVarOwner = (targetObj) => {
        for (let i = callStack.length - 1; i >= 0; i--) {
            let s = callStack[i].scope;
            while (s) {
                for (const [k, v] of s.vars.entries())
                    if (v === targetObj)
                        return k;
                s = s.parent;
            }
        }
        return null;
    };
    const markArr = (arrRef, idx) => {
        if (!Array.isArray(arrRef) || typeof idx !== 'number')
            return;
        if (!arrayHighlights.has(arrRef))
            arrayHighlights.set(arrRef, new Set());
        arrayHighlights.get(arrRef).add(idx);
    };
    function captureStep(jsLine, description, reason, kind, conditionResult) {
        if (executionHistory.length >= MAX_STEPS)
            throw new Error(`Execution limit reached (${MAX_STEPS} steps). Check for infinite loops.`);
        const origLine = mapLine(jsLine);
        lastExecLine = origLine;
        const collected = [];
        const seen = new Set();
        let s = activeScope;
        while (s) {
            for (const [name, val] of s.vars.entries()) {
                if (name === 'this' || seen.has(name) || isClosure(val) || isClassValue(val))
                    continue;
                seen.add(name);
                const display = formatTsValue(val);
                const prev = prevSnapshot.get(name);
                collected.push({ name, value: val, display, type: getValueType(val), changed: changedVars.has(name) || (prev !== undefined && prev !== display) });
            }
            s = s.parent;
        }
        const arrays = [];
        const objects = [];
        const nextSnap = new Map();
        for (const item of collected) {
            nextSnap.set(item.name, item.display);
            if (Array.isArray(item.value)) {
                const hl = arrayHighlights.get(item.value) || new Set();
                arrays.push({ name: item.name, items: item.value.slice(0, 20).map((el, idx) => ({ index: idx, value: formatTsValue(el), highlighted: hl.has(idx) })), truncated: item.value.length > 20 });
            }
            else if (item.value instanceof Set) {
                arrays.push({ name: `${item.name} (Set)`, items: Array.from(item.value).slice(0, 20).map((el, idx) => ({ index: idx, value: formatTsValue(el), highlighted: false })), truncated: item.value.size > 20 });
            }
            else if (item.value instanceof Map) {
                objects.push({ name: `${item.name} (Map)`, entries: Array.from(item.value.entries()).slice(0, 10).map(([k, v]) => ({ key: formatTsValue(k), value: formatTsValue(v) })) });
            }
            else if (item.value && typeof item.value === 'object' && !(item.value instanceof Error)) {
                objects.push({ name: item.name, entries: Object.entries(item.value).slice(0, 10).map(([k, v]) => ({ key: k, value: formatTsValue(v) })) });
            }
        }
        prevSnapshot = nextSnap;
        const stackFrames = callStack.map((f, idx) => ({ name: f.name, argsText: f.argsText, isActive: idx === callStack.length - 1 }));
        executionHistory.push({
            line: origLine,
            description,
            reason,
            kind,
            conditionResult,
            variables: collected.map(({ name, value, display, type, changed }) => ({
                name, display, type, changed, numericValue: typeof value === 'number' && Number.isInteger(value) ? value : null,
            })),
            arrays,
            objects,
            callStack: stackFrames,
            logs: logs.slice(),
        });
        changedVars = new Set();
        arrayHighlights = new Map();
    }
    function buildClass(classNode, scope) {
        const idNode = classNode.id;
        const className = idNode ? String(idNode.name) : 'AnonymousClass';
        let superClass = null;
        if (classNode.superClass) {
            const sv = evalExpr(classNode.superClass, scope);
            if (isClassValue(sv))
                superClass = sv;
        }
        let constructorNode = null;
        const methods = new Map();
        const staticMethods = new Map();
        const fields = [];
        for (const member of classNode.body.body || []) {
            if (member.type === 'MethodDefinition') {
                const keyNode = member.key;
                const mName = String(keyNode.name || keyNode.value);
                if (member.static)
                    staticMethods.set(mName, { __isClosure: true, name: `${className}.${mName}`, node: member.value, closureScope: scope });
                else if (member.kind === 'constructor')
                    constructorNode = member.value;
                else
                    methods.set(mName, member.value);
            }
            else if (member.type === 'PropertyDefinition') {
                fields.push(member);
            }
        }
        return { __isClass: true, name: className, superClass, constructorNode, methods, staticMethods, fields, closureScope: scope };
    }
    function lookupClassMethod(cls, prop) {
        let curr = cls;
        while (curr) {
            const m = curr.methods.get(prop);
            if (m)
                return { owner: curr, fnNode: m };
            curr = curr.superClass;
        }
        return null;
    }
    function bindPattern(pattern, val, scope, isDecl, names) {
        const assign = (name, v) => {
            if (isDecl)
                scope.vars.set(name, v);
            else
                setVar(scope, name, v);
            changedVars.add(name);
            if (names)
                names.push(`${name}=${formatTsValue(v)}`);
        };
        if (pattern.type === 'Identifier')
            return assign(String(pattern.name), val);
        if (pattern.type === 'MemberExpression') {
            const { obj, prop } = evalMemberTarget(pattern, scope);
            obj[prop] = val;
            if (Array.isArray(obj) && typeof prop === 'number')
                markArr(obj, prop);
            const owner = findVarOwner(obj);
            if (owner)
                changedVars.add(owner);
            return;
        }
        if (pattern.type === 'AssignmentPattern') {
            const fv = val !== undefined ? val : evalExpr(pattern.right, scope);
            return bindPattern(pattern.left, fv, scope, isDecl, names);
        }
        if (pattern.type === 'ArrayPattern') {
            const arr = Array.isArray(val) ? val : val && typeof val === 'object' && Symbol.iterator in val ? Array.from(val) : [];
            const elts = pattern.elements;
            for (let i = 0; i < elts.length; i++) {
                const el = elts[i];
                if (!el)
                    continue;
                if (el.type === 'RestElement')
                    return bindPattern(el.argument, arr.slice(i), scope, isDecl, names);
                bindPattern(el, arr[i], scope, isDecl, names);
            }
            return;
        }
        if (pattern.type === 'ObjectPattern') {
            const obj = (val && typeof val === 'object' ? val : {});
            const used = new Set();
            for (const prop of pattern.properties) {
                if (prop.type === 'RestElement') {
                    const rest = {};
                    for (const [k, v] of Object.entries(obj))
                        if (!used.has(k))
                            rest[k] = v;
                    bindPattern(prop.argument, rest, scope, isDecl, names);
                    continue;
                }
                const keyNode = prop.key;
                const key = prop.computed ? String(evalExpr(keyNode, scope)) : String(keyNode.name || keyNode.value);
                used.add(key);
                bindPattern(prop.value, obj[key], scope, isDecl, names);
            }
        }
    }
    function hoistDeclarations(stmts, scope) {
        for (const stmt of stmts) {
            if (stmt.type === 'FunctionDeclaration' && stmt.id) {
                const name = String(stmt.id.name);
                scope.vars.set(name, { __isClosure: true, name, node: stmt, closureScope: scope });
            }
            else if (stmt.type === 'ClassDeclaration' && stmt.id) {
                const cls = buildClass(stmt, scope);
                scope.vars.set(cls.name, cls);
            }
        }
    }
    function invokeClosure(closure, args, callLine, thisArg) {
        const fnScope = { parent: closure.closureScope, label: closure.name, vars: new Map() };
        const finalThis = thisArg !== undefined ? thisArg : closure.boundThis;
        if (finalThis !== undefined)
            fnScope.vars.set('this', finalThis);
        const params = closure.node.params || [];
        const argPairs = [];
        for (let i = 0; i < params.length; i++) {
            const p = params[i];
            if (p.type === 'RestElement') {
                bindPattern(p.argument, args.slice(i), fnScope, true, argPairs);
                break;
            }
            bindPattern(p, i < args.length ? args[i] : undefined, fnScope, true, argPairs);
        }
        if (callStack.length > 64)
            throw new Error('Maximum call stack depth (64) exceeded.');
        const prev = activeScope;
        activeScope = fnScope;
        callStack.push({ name: closure.name, argsText: argPairs.join(', '), scope: fnScope });
        captureStep(closure.node.loc?.start.line || callLine, `Enter ${closure.name}(${argPairs.join(', ')})`, `Calling ${closure.name}() — pushing a new frame onto the call stack.`, 'call');
        let retVal = undefined;
        try {
            const body = closure.node.body;
            if (body.type === 'BlockStatement') {
                const res = execBlock(body, fnScope, false);
                if (res?.signal === RETURN_SIGNAL)
                    retVal = res.value;
            }
            else {
                retVal = evalExpr(body, fnScope);
            }
        }
        finally {
            callStack.pop();
            activeScope = prev;
        }
        return retVal;
    }
    function evalArgs(argNodes, scope) {
        const args = [];
        for (const a of argNodes) {
            if (a.type === 'SpreadElement')
                args.push(...evalExpr(a.argument, scope));
            else
                args.push(evalExpr(a, scope));
        }
        return args;
    }
    function evalMemberTarget(node, scope) {
        const obj = evalExpr(node.object, scope);
        if (obj === null || obj === undefined)
            throw new TypeError(`Cannot read properties of ${String(obj)}`);
        const propNode = node.property;
        const prop = node.computed ? evalExpr(propNode, scope) : String(propNode.name);
        return { obj: obj, prop };
    }
    function lookupMember(obj, prop) {
        if (Object.prototype.hasOwnProperty.call(obj, prop) || typeof obj[prop] !== 'function') {
            if (obj[prop] !== undefined)
                return typeof obj[prop] === 'function' ? obj[prop].bind(obj) : obj[prop];
        }
        const cls = obj.__classDef;
        if (cls && typeof prop === 'string') {
            const found = lookupClassMethod(cls, prop);
            if (found)
                return { __isClosure: true, name: `${found.owner.name}.${prop}`, node: found.fnNode, closureScope: found.owner.closureScope, boundThis: obj };
        }
        const val = obj[prop];
        return typeof val === 'function' ? val.bind(obj) : val;
    }
    function evalExpr(node, scope) {
        if (node.loc?.start.line)
            lastExecLine = mapLine(node.loc.start.line);
        switch (node.type) {
            case 'Literal': return node.value;
            case 'TemplateLiteral': {
                const quasis = node.quasis;
                const exprs = node.expressions;
                return quasis.reduce((acc, q, i) => acc + String(q.value.cooked || '') + (i < exprs.length ? String(evalExpr(exprs[i], scope)) : ''), '');
            }
            case 'Identifier': return node.name === 'undefined' ? undefined : getVar(scope, String(node.name));
            case 'ThisExpression': return getVar(scope, 'this');
            case 'AwaitExpression': return evalExpr(node.argument, scope);
            case 'ChainExpression': {
                try {
                    return evalExpr(node.expression, scope);
                }
                catch (err) {
                    if (err instanceof TypeError && /Cannot read properties/.test(err.message))
                        return undefined;
                    throw err;
                }
            }
            case 'ClassExpression': return buildClass(node, scope);
            case 'ArrayExpression': {
                const out = [];
                for (const el of node.elements) {
                    if (!el)
                        out.push(undefined);
                    else if (el.type === 'SpreadElement')
                        out.push(...evalExpr(el.argument, scope));
                    else
                        out.push(evalExpr(el, scope));
                }
                return out;
            }
            case 'ObjectExpression': {
                const obj = {};
                for (const p of node.properties) {
                    if (p.type === 'SpreadElement')
                        Object.assign(obj, evalExpr(p.argument, scope));
                    else {
                        const kn = p.key;
                        const k = p.computed ? String(evalExpr(kn, scope)) : String(kn.name || kn.value);
                        obj[k] = evalExpr(p.value, scope);
                    }
                }
                return obj;
            }
            case 'FunctionExpression':
            case 'ArrowFunctionExpression':
                return { __isClosure: true, name: node.id ? String(node.id.name) : 'arrow', node, closureScope: scope };
            case 'MemberExpression': {
                const { obj, prop } = evalMemberTarget(node, scope);
                if (Array.isArray(obj) && typeof prop === 'number')
                    markArr(obj, prop);
                return lookupMember(obj, prop);
            }
            case 'UnaryExpression': {
                const a = evalExpr(node.argument, scope);
                if (node.operator === '-')
                    return -a;
                if (node.operator === '+')
                    return +a;
                if (node.operator === '!')
                    return !a;
                if (node.operator === '~')
                    return ~a;
                if (node.operator === 'typeof')
                    return isClosure(a) ? 'function' : typeof a;
                throw new Error(`Unsupported unary operator: ${String(node.operator)}`);
            }
            case 'UpdateExpression': {
                const d = node.operator === '++' ? 1 : -1;
                const arg = node.argument;
                if (arg.type === 'Identifier') {
                    const name = String(arg.name);
                    const prev = Number(getVar(scope, name));
                    const next = prev + d;
                    setVar(scope, name, next);
                    changedVars.add(name);
                    return node.prefix ? next : prev;
                }
                const { obj, prop } = evalMemberTarget(arg, scope);
                const prev = Number(obj[prop]);
                const next = prev + d;
                obj[prop] = next;
                if (Array.isArray(obj) && typeof prop === 'number')
                    markArr(obj, prop);
                const owner = findVarOwner(obj);
                if (owner)
                    changedVars.add(owner);
                return node.prefix ? next : prev;
            }
            case 'BinaryExpression': {
                const l = evalExpr(node.left, scope);
                const r = evalExpr(node.right, scope);
                switch (node.operator) {
                    case '+': return l + r;
                    case '-': return l - r;
                    case '*': return l * r;
                    case '/': return l / r;
                    case '%': return l % r;
                    case '**': return l ** r;
                    case '===': return l === r;
                    case '!==': return l !== r;
                    case '==': return l == r;
                    case '!=': return l != r;
                    case '<': return l < r;
                    case '<=': return l <= r;
                    case '>': return l > r;
                    case '>=': return l >= r;
                    case '&': return l & r;
                    case '|': return l | r;
                    case '^': return l ^ r;
                    case '<<': return l << r;
                    case '>>': return l >> r;
                    case '>>>': return l >>> r;
                    case 'in': return l in r;
                    case 'instanceof': return isClassValue(r) ? l?.__classDef === r : l instanceof r;
                    default: throw new Error(`Unsupported operator: ${String(node.operator)}`);
                }
            }
            case 'LogicalExpression': {
                const l = evalExpr(node.left, scope);
                if (node.operator === '&&')
                    return l ? evalExpr(node.right, scope) : l;
                if (node.operator === '||')
                    return l ? l : evalExpr(node.right, scope);
                return l !== null && l !== undefined ? l : evalExpr(node.right, scope);
            }
            case 'ConditionalExpression':
                return evalExpr(node.test, scope) ? evalExpr(node.consequent, scope) : evalExpr(node.alternate, scope);
            case 'AssignmentExpression': {
                const rhs = evalExpr(node.right, scope);
                const op = String(node.operator);
                const calc = (c) => op === '=' ? rhs : op === '+=' ? c + rhs : op === '-=' ? c - rhs : op === '*=' ? c * rhs : op === '/=' ? c / rhs : op === '%=' ? c % rhs : op === '??=' ? (c ?? rhs) : rhs;
                const left = node.left;
                if (left.type === 'Identifier') {
                    const name = String(left.name);
                    const next = calc(op === '=' ? 0 : getVar(scope, name));
                    setVar(scope, name, next);
                    changedVars.add(name);
                    return next;
                }
                if (left.type === 'MemberExpression') {
                    const { obj, prop } = evalMemberTarget(left, scope);
                    const next = calc(obj[prop]);
                    obj[prop] = next;
                    if (Array.isArray(obj) && typeof prop === 'number')
                        markArr(obj, prop);
                    const owner = findVarOwner(obj);
                    if (owner)
                        changedVars.add(owner);
                    return next;
                }
                bindPattern(left, rhs, scope, false);
                return rhs;
            }
            case 'NewExpression': {
                const args = evalArgs(node.arguments, scope);
                const callee = evalExpr(node.callee, scope);
                if (isClassValue(callee)) {
                    const inst = {};
                    Object.defineProperty(inst, '__classDef', { value: callee, enumerable: false });
                    if (callee.constructorNode)
                        invokeClosure({ __isClosure: true, name: `new ${callee.name}`, node: callee.constructorNode, closureScope: callee.closureScope, boundThis: inst }, args, node.loc?.start.line, inst);
                    return inst;
                }
                if (typeof callee === 'function')
                    return new callee(...args);
                throw new TypeError('Target is not a constructor');
            }
            case 'CallExpression': {
                const args = evalArgs(node.arguments, scope);
                const cn = node.callee;
                const cl = node.loc?.start.line;
                if (cn.type === 'MemberExpression') {
                    const { obj, prop } = evalMemberTarget(cn, scope);
                    if (isClassValue(obj) && typeof prop === 'string' && obj.staticMethods.has(prop))
                        return invokeClosure(obj.staticMethods.get(prop), args, cl);
                    if (obj === Array && prop === 'from') {
                        const base = Array.from(args[0]);
                        return isClosure(args[1]) ? base.map((item, idx) => invokeClosure(args[1], [item, idx], cl)) : base;
                    }
                    if (Array.isArray(obj) && typeof prop === 'string' && isClosure(args[0])) {
                        const cb = args[0];
                        if (prop === 'map')
                            return obj.map((v, i) => { markArr(obj, i); return invokeClosure(cb, [v, i, obj], cl); });
                        if (prop === 'flatMap')
                            return obj.flatMap((v, i) => { markArr(obj, i); return invokeClosure(cb, [v, i, obj], cl); });
                        if (prop === 'filter')
                            return obj.filter((v, i) => { markArr(obj, i); return Boolean(invokeClosure(cb, [v, i, obj], cl)); });
                        if (prop === 'forEach') {
                            obj.forEach((v, i) => { markArr(obj, i); invokeClosure(cb, [v, i, obj], cl); });
                            return undefined;
                        }
                        if (prop === 'find')
                            return obj.find((v, i) => { markArr(obj, i); return Boolean(invokeClosure(cb, [v, i, obj], cl)); });
                        if (prop === 'findIndex')
                            return obj.findIndex((v, i) => { markArr(obj, i); return Boolean(invokeClosure(cb, [v, i, obj], cl)); });
                        if (prop === 'some')
                            return obj.some((v, i) => { markArr(obj, i); return Boolean(invokeClosure(cb, [v, i, obj], cl)); });
                        if (prop === 'every')
                            return obj.every((v, i) => { markArr(obj, i); return Boolean(invokeClosure(cb, [v, i, obj], cl)); });
                        if (prop === 'reduce')
                            return args.length >= 2 ? obj.reduce((a, v, i) => invokeClosure(cb, [a, v, i, obj], cl), args[1]) : obj.reduce((a, v, i) => invokeClosure(cb, [a, v, i, obj], cl));
                        if (prop === 'sort') {
                            obj.sort((a, b) => Number(invokeClosure(cb, [a, b], cl)));
                            const owner = findVarOwner(obj);
                            if (owner)
                                changedVars.add(owner);
                            return obj;
                        }
                    }
                    const method = lookupMember(obj, prop);
                    if (isClosure(method))
                        return invokeClosure(method, args, cl, obj);
                    if (typeof method === 'function') {
                        const res = method.apply(obj, args);
                        if (Array.isArray(obj) || obj instanceof Set || obj instanceof Map) {
                            const owner = findVarOwner(obj);
                            if (owner)
                                changedVars.add(owner);
                        }
                        return res;
                    }
                    throw new TypeError(`${String(prop)} is not a function`);
                }
                const cv = evalExpr(cn, scope);
                if (isClosure(cv))
                    return invokeClosure(cv, args, cl);
                if (typeof cv === 'function')
                    return cv(...args);
                throw new TypeError(`${String(cn.name || 'Expression')} is not a function`);
            }
            case 'SequenceExpression': {
                let last;
                for (const e of node.expressions)
                    last = evalExpr(e, scope);
                return last;
            }
            default:
                throw new Error(`Unsupported expression: ${node.type}`);
        }
    }
    function execBlock(blockNode, parentScope, newScope = true) {
        const scope = newScope ? { parent: parentScope, label: parentScope.label, vars: new Map() } : parentScope;
        const stmts = blockNode.body;
        hoistDeclarations(stmts, scope);
        for (const st of stmts) {
            const res = execStmt(st, scope);
            if (res?.signal)
                return res;
        }
        return null;
    }
    function execStmt(node, scope) {
        const prev = activeScope;
        activeScope = scope;
        const jl = node.loc?.start.line;
        if (jl)
            lastExecLine = mapLine(jl);
        try {
            switch (node.type) {
                case 'EmptyStatement':
                case 'FunctionDeclaration': return null;
                case 'ClassDeclaration': {
                    const cls = buildClass(node, scope);
                    if (cls.name)
                        scope.vars.set(cls.name, cls);
                    return null;
                }
                case 'BlockStatement': return execBlock(node, scope, true);
                case 'VariableDeclaration': {
                    const parts = [];
                    for (const d of node.declarations) {
                        const val = d.init ? evalExpr(d.init, scope) : undefined;
                        bindPattern(d.id, val, scope, true, parts);
                    }
                    captureStep(jl, `Declare ${parts.join(', ')}`, `Initializing variable(s) in current scope: ${parts.join(', ')}.`, 'declare');
                    return null;
                }
                case 'ExpressionStatement': {
                    const expr = node.expression;
                    const val = evalExpr(expr, scope);
                    let desc = `Execute line ${mapLine(jl)}`;
                    let reason = 'Evaluating statement expression.';
                    let kind = 'other';
                    if (expr.type === 'AssignmentExpression') {
                        kind = 'assign';
                        const lname = expr.left.type === 'Identifier' ? String(expr.left.name) : 'target';
                        desc = `Set ${lname} = ${formatTsValue(val)}`;
                        reason = `Updating ${lname} to ${formatTsValue(val)} for subsequent steps.`;
                    }
                    else if (expr.type === 'UpdateExpression') {
                        kind = 'assign';
                        desc = `Update counter -> ${formatTsValue(val)}`;
                        reason = 'Incrementing/decrementing variable value.';
                    }
                    else if (expr.type === 'CallExpression') {
                        kind = 'call';
                        const ce = expr.callee;
                        const fnName = ce.type === 'MemberExpression' ? `${String(ce.object.name || 'obj')}.${String(ce.property.name)}` : String(ce.name || 'fn');
                        desc = `Call ${fnName}()`;
                        reason = fnName.startsWith('console.') ? 'Printing formatted output to the Console panel.' : `Invoking ${fnName}() to execute its logic.`;
                    }
                    captureStep(jl, desc, reason, kind);
                    return null;
                }
                case 'IfStatement': {
                    const cond = Boolean(evalExpr(node.test, scope));
                    captureStep(jl, `Check condition -> ${cond}`, cond ? 'Condition evaluated to true, so execution enters the if-branch.' : node.alternate ? 'Condition evaluated to false, so execution jumps to the else-branch.' : 'Condition evaluated to false, skipping the if-block.', 'condition', cond);
                    if (cond)
                        return execStmt(node.consequent, scope);
                    if (node.alternate)
                        return execStmt(node.alternate, scope);
                    return null;
                }
                case 'ForStatement': {
                    const loopScope = { parent: scope, label: scope.label, vars: new Map() };
                    const init = node.init;
                    if (init) {
                        if (init.type === 'VariableDeclaration') {
                            for (const d of init.declarations)
                                bindPattern(d.id, d.init ? evalExpr(d.init, loopScope) : undefined, loopScope, true);
                        }
                        else
                            evalExpr(init, loopScope);
                    }
                    activeScope = loopScope;
                    while (true) {
                        activeScope = loopScope;
                        const cond = node.test ? Boolean(evalExpr(node.test, loopScope)) : true;
                        captureStep(jl, `For loop check -> ${cond}`, cond ? 'Loop condition is true — executing loop body.' : 'Loop condition is false — exiting for loop.', 'condition', cond);
                        if (!cond)
                            break;
                        const res = execStmt(node.body, loopScope);
                        if (res?.signal === BREAK_SIGNAL)
                            break;
                        if (res?.signal === RETURN_SIGNAL)
                            return res;
                        if (node.update)
                            evalExpr(node.update, loopScope);
                    }
                    return null;
                }
                case 'ForOfStatement': {
                    const rv = evalExpr(node.right, scope);
                    const iter = Array.isArray(rv) ? rv : rv && typeof rv === 'object' && Symbol.iterator in rv ? Array.from(rv) : [];
                    const ln = node.left;
                    for (const item of iter) {
                        const isc = { parent: scope, label: scope.label, vars: new Map() };
                        activeScope = isc;
                        bindPattern(ln.type === 'VariableDeclaration' ? ln.declarations[0].id : ln, item, isc, ln.type === 'VariableDeclaration');
                        captureStep(jl, `for..of item = ${formatTsValue(item)}`, `Iterating next element (${formatTsValue(item)}) from collection.`, 'assign');
                        const res = execStmt(node.body, isc);
                        if (res?.signal === BREAK_SIGNAL)
                            break;
                        if (res?.signal === RETURN_SIGNAL)
                            return res;
                    }
                    return null;
                }
                case 'ForInStatement': {
                    const rv = evalExpr(node.right, scope);
                    const keys = rv && typeof rv === 'object' ? Object.keys(rv) : [];
                    const ln = node.left;
                    for (const k of keys) {
                        const isc = { parent: scope, label: scope.label, vars: new Map() };
                        activeScope = isc;
                        bindPattern(ln.type === 'VariableDeclaration' ? ln.declarations[0].id : ln, k, isc, ln.type === 'VariableDeclaration');
                        captureStep(jl, `for..in key = ${formatTsValue(k)}`, `Iterating object key ${formatTsValue(k)}.`, 'assign');
                        const res = execStmt(node.body, isc);
                        if (res?.signal === BREAK_SIGNAL)
                            break;
                        if (res?.signal === RETURN_SIGNAL)
                            return res;
                    }
                    return null;
                }
                case 'WhileStatement': {
                    while (true) {
                        const cond = Boolean(evalExpr(node.test, scope));
                        captureStep(jl, `While check -> ${cond}`, cond ? 'While condition is true — continuing iteration.' : 'While condition is false — exiting loop.', 'condition', cond);
                        if (!cond)
                            break;
                        const res = execStmt(node.body, scope);
                        if (res?.signal === BREAK_SIGNAL)
                            break;
                        if (res?.signal === RETURN_SIGNAL)
                            return res;
                    }
                    return null;
                }
                case 'DoWhileStatement': {
                    while (true) {
                        const res = execStmt(node.body, scope);
                        if (res?.signal === BREAK_SIGNAL)
                            break;
                        if (res?.signal === RETURN_SIGNAL)
                            return res;
                        const cond = Boolean(evalExpr(node.test, scope));
                        captureStep(jl, `Do-while check -> ${cond}`, cond ? 'Post-condition is true — repeating loop.' : 'Post-condition is false — exiting loop.', 'condition', cond);
                        if (!cond)
                            break;
                    }
                    return null;
                }
                case 'SwitchStatement': {
                    const disc = evalExpr(node.discriminant, scope);
                    captureStep(jl, `Switch on ${formatTsValue(disc)}`, `Matching switch expression (${formatTsValue(disc)}) against case branches.`, 'condition');
                    let matched = false;
                    const cases = node.cases;
                    for (const c of cases) {
                        if (!matched && c.test && evalExpr(c.test, scope) === disc)
                            matched = true;
                        if (matched || !c.test) {
                            for (const st of c.consequent) {
                                const res = execStmt(st, scope);
                                if (res?.signal === BREAK_SIGNAL)
                                    return null;
                                if (res?.signal)
                                    return res;
                            }
                        }
                    }
                    return null;
                }
                case 'TryStatement': {
                    let pending = null;
                    try {
                        const r = execBlock(node.block, scope, true);
                        if (r?.signal)
                            pending = r;
                    }
                    catch (err) {
                        if (isInputRequestError(err))
                            throw err;
                        const handler = node.handler;
                        if (handler) {
                            const cs = { parent: scope, label: 'catch', vars: new Map() };
                            if (handler.param)
                                bindPattern(handler.param, err, cs, true);
                            captureStep(handler.loc?.start.line || jl, `Caught ${formatTsValue(err)}`, 'Exception thrown in try-block — handling inside catch.', 'other');
                            const cr = execBlock(handler.body, cs, false);
                            if (cr?.signal)
                                pending = cr;
                        }
                        else
                            throw err;
                    }
                    finally {
                        if (node.finalizer) {
                            const fr = execBlock(node.finalizer, scope, true);
                            if (fr?.signal)
                                pending = fr;
                        }
                    }
                    return pending;
                }
                case 'ThrowStatement': {
                    const tv = evalExpr(node.argument, scope);
                    captureStep(jl, `Throw ${formatTsValue(tv)}`, 'Throwing error to nearest catch handler.', 'other');
                    throw tv;
                }
                case 'ReturnStatement': {
                    const val = node.argument ? evalExpr(node.argument, scope) : undefined;
                    captureStep(jl, `Return ${formatTsValue(val)}`, `Returning ${formatTsValue(val)} to caller and popping stack frame.`, 'return');
                    return { signal: RETURN_SIGNAL, value: val };
                }
                case 'BreakStatement':
                    captureStep(jl, 'Break', 'Breaking out of the enclosing loop/switch immediately.', 'other');
                    return { signal: BREAK_SIGNAL };
                case 'ContinueStatement':
                    captureStep(jl, 'Continue', 'Skipping remaining body and advancing to next iteration.', 'other');
                    return { signal: CONTINUE_SIGNAL };
                case 'LabeledStatement': return execStmt(node.body, scope);
                default: throw new Error(`Unsupported statement: ${node.type}`);
            }
        }
        finally {
            activeScope = prev;
        }
    }
    try {
        const body = ast.body;
        hoistDeclarations(body, globalScope);
        for (const stmt of body) {
            const res = execStmt(stmt, globalScope);
            if (res?.signal === RETURN_SIGNAL)
                break;
        }
        if (executionHistory.length === 0)
            captureStep(1, 'Program completed', 'Top-level script finished with no executable steps.', 'other');
        return { ok: true, steps: executionHistory };
    }
    catch (err) {
        if (isInputRequestError(err))
            return { ok: false, needsInput: true, inputPrompt: err.prompt, steps: executionHistory };
        const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        return { ok: false, error: msg, diagnostic: buildErrorDiagnostic(msg, lastExecLine, 'typescript'), steps: executionHistory };
    }
}
