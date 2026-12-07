import { buildErrorDiagnostic, isInputRequestError } from './diagnostics.js';
const MAX_STEPS = 4000;
const PY_RETURN = Symbol('PY_RETURN');
const PY_BREAK = Symbol('PY_BREAK');
const PY_CONTINUE = Symbol('PY_CONTINUE');
const isPyClosure = (v) => Boolean(v && typeof v === 'object' && v.__isPyClosure);
const isPyClass = (v) => Boolean(v && typeof v === 'object' && v.__isPyClass);
export function formatPyValue(val, depth = 0) {
    if (val === null || val === undefined)
        return 'None';
    if (val === true)
        return 'True';
    if (val === false)
        return 'False';
    if (typeof val === 'string')
        return JSON.stringify(val);
    if (typeof val === 'number')
        return String(val);
    if (isPyClosure(val))
        return `<fn ${val.name}>`;
    if (isPyClass(val))
        return `<class ${val.name}>`;
    if (typeof val === 'function')
        return `<builtin ${val.name || 'fn'}>`;
    if (val instanceof Error)
        return val.message;
    if (Array.isArray(val)) {
        if (depth > 1)
            return `[list(${val.length})]`;
        const items = val.slice(0, 12).map((x) => formatPyValue(x, depth + 1));
        if (val.length > 12)
            items.push('...');
        return `[${items.join(', ')}]`;
    }
    if (val instanceof Set)
        return `{${Array.from(val).slice(0, 10).map((x) => formatPyValue(x, depth + 1)).join(', ')}}`;
    if (typeof val === 'object') {
        if (depth > 1)
            return '{...}';
        return `{${Object.entries(val).slice(0, 6).map(([k, v]) => `${JSON.stringify(k)}: ${formatPyValue(v, depth + 1)}`).join(', ')}}`;
    }
    return String(val);
}
function getPyType(val) {
    if (val === null || val === undefined)
        return 'NoneType';
    if (typeof val === 'boolean')
        return 'bool';
    if (typeof val === 'number')
        return Number.isInteger(val) ? 'int' : 'float';
    if (typeof val === 'string')
        return 'str';
    if (Array.isArray(val))
        return `list[${val.length}]`;
    if (val instanceof Set)
        return `set[${val.size}]`;
    if (typeof val === 'object')
        return 'dict';
    return typeof val;
}
function tokenizePython(code) {
    const lines = code.replace(/\r\n/g, '\n').split('\n');
    const tokens = [];
    const indentStack = [0];
    let bracketDepth = 0;
    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
        const raw = lines[lineIdx];
        const lineNum = lineIdx + 1;
        let i = 0, indent = 0;
        while (i < raw.length && (raw[i] === ' ' || raw[i] === '\t')) {
            indent += raw[i] === '\t' ? 4 : 1;
            i++;
        }
        if (i >= raw.length || raw[i] === '#')
            continue;
        if (bracketDepth === 0) {
            const prev = indentStack[indentStack.length - 1];
            if (indent > prev) {
                indentStack.push(indent);
                tokens.push({ type: 'INDENT', value: '', line: lineNum });
            }
            else if (indent < prev) {
                while (indentStack.length > 1 && indent < indentStack[indentStack.length - 1]) {
                    indentStack.pop();
                    tokens.push({ type: 'DEDENT', value: '', line: lineNum });
                }
                if (indent !== indentStack[indentStack.length - 1])
                    throw new SyntaxError(`IndentationError on line ${lineNum}`);
            }
        }
        while (i < raw.length) {
            const ch = raw[i];
            if (ch === ' ' || ch === '\t') {
                i++;
                continue;
            }
            if (ch === '#')
                break;
            const isF = (ch === 'f' || ch === 'F') && (raw[i + 1] === '"' || raw[i + 1] === "'");
            if (isF || ch === '"' || ch === "'") {
                if (isF)
                    i++;
                const q = raw[i++];
                let s = '';
                while (i < raw.length) {
                    if (raw[i] === '\\' && i + 1 < raw.length) {
                        const e = raw[i + 1];
                        s += e === 'n' ? '\n' : e === 't' ? '\t' : e;
                        i += 2;
                        continue;
                    }
                    if (raw[i] === q) {
                        i++;
                        break;
                    }
                    s += raw[i++];
                }
                tokens.push({ type: isF ? 'FSTRING' : 'STRING', value: s, line: lineNum });
                continue;
            }
            if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(raw[i + 1] || ''))) {
                let num = '';
                while (i < raw.length && /[0-9._]/.test(raw[i])) {
                    if (raw[i] !== '_')
                        num += raw[i];
                    i++;
                }
                tokens.push({ type: 'NUMBER', value: num, line: lineNum });
                continue;
            }
            if (/[A-Za-z_]/.test(ch)) {
                let id = '';
                while (i < raw.length && /[A-Za-z0-9_]/.test(raw[i]))
                    id += raw[i++];
                tokens.push({ type: 'NAME', value: id, line: lineNum });
                continue;
            }
            const three = raw.slice(i, i + 3), two = raw.slice(i, i + 2);
            if (['//=', '**=', '<<=', '>>='].includes(three)) {
                tokens.push({ type: 'OP', value: three, line: lineNum });
                i += 3;
                continue;
            }
            if (['==', '!=', '<=', '>=', '//', '**', '<<', '>>', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '->'].includes(two)) {
                tokens.push({ type: 'OP', value: two, line: lineNum });
                i += 2;
                continue;
            }
            if (ch === '(' || ch === '[' || ch === '{')
                bracketDepth++;
            if ((ch === ')' || ch === ']' || ch === '}') && bracketDepth > 0)
                bracketDepth--;
            tokens.push({ type: 'OP', value: ch, line: lineNum });
            i++;
        }
        if (bracketDepth === 0 && tokens.length > 0 && tokens[tokens.length - 1].type !== 'NEWLINE') {
            tokens.push({ type: 'NEWLINE', value: '\n', line: lineNum });
        }
    }
    while (indentStack.length > 1) {
        indentStack.pop();
        tokens.push({ type: 'DEDENT', value: '', line: lines.length });
    }
    tokens.push({ type: 'EOF', value: '', line: lines.length });
    return tokens;
}
function parsePythonTokens(tokens) {
    let pos = 0;
    const peek = (off = 0) => tokens[Math.min(pos + off, tokens.length - 1)];
    const match = (type, val) => {
        const t = peek();
        if (t.type !== type || (val !== undefined && t.value !== val))
            return false;
        pos++;
        return true;
    };
    const expect = (type, val) => {
        const t = peek();
        if (t.type !== type || (val !== undefined && t.value !== val)) {
            throw new SyntaxError(`SyntaxError on line ${t.line}: expected ${val || type}, got "${t.value || t.type}"`);
        }
        pos++;
        return t;
    };
    const AUG_OPS = new Set(['+=', '-=', '*=', '/=', '//=', '%=', '**=', '&=', '|=', '^=', '<<=', '>>=']);
    function parseSuite() {
        if (match('NEWLINE')) {
            expect('INDENT');
            const stmts = [];
            while (peek().type !== 'DEDENT' && peek().type !== 'EOF') {
                if (match('NEWLINE'))
                    continue;
                stmts.push(parseStmt());
            }
            match('DEDENT');
            return stmts;
        }
        const stmt = parseSimple();
        match('NEWLINE');
        return [stmt];
    }
    function parseStmt() {
        const t = peek();
        if (t.type === 'NAME') {
            if (t.value === 'def')
                return parseFuncDef();
            if (t.value === 'class')
                return parseClassDef();
            if (t.value === 'if')
                return parseIf();
            if (t.value === 'while')
                return parseWhile();
            if (t.value === 'for')
                return parseFor();
            if (t.value === 'try')
                return parseTry();
        }
        const s = parseSimple();
        match('NEWLINE');
        return s;
    }
    function parseSimple() {
        const t = peek();
        if (t.type === 'NAME') {
            if (t.value === 'return') {
                pos++;
                const has = peek().type !== 'NEWLINE' && peek().type !== 'EOF' && peek().type !== 'DEDENT';
                return { type: 'Return', value: has ? parseTupleOrExpr() : null, line: t.line };
            }
            if (t.value === 'break') {
                pos++;
                return { type: 'Break', line: t.line };
            }
            if (t.value === 'continue') {
                pos++;
                return { type: 'Continue', line: t.line };
            }
            if (t.value === 'pass') {
                pos++;
                return { type: 'Pass', line: t.line };
            }
            if (t.value === 'raise') {
                pos++;
                const expr = peek().type !== 'NEWLINE' && peek().type !== 'EOF' ? parseExpr() : null;
                return { type: 'Raise', expr, line: t.line };
            }
            if (t.value === 'del') {
                pos++;
                const targets = [parsePrimary()];
                while (match('OP', ','))
                    targets.push(parsePrimary());
                return { type: 'Delete', targets, line: t.line };
            }
            if (t.value === 'assert') {
                pos++;
                const test = parseExpr();
                return { type: 'Assert', test, msg: match('OP', ',') ? parseExpr() : null, line: t.line };
            }
            if (t.value === 'global' || t.value === 'nonlocal') {
                pos++;
                const names = [expect('NAME').value];
                while (match('OP', ','))
                    names.push(expect('NAME').value);
                return { type: 'Global', names, line: t.line };
            }
            if (t.value === 'import') {
                pos++;
                const modName = expect('NAME').value;
                const alias = match('NAME', 'as') ? expect('NAME').value : modName;
                return { type: 'Import', modName, alias, line: t.line };
            }
            if (t.value === 'from') {
                pos++;
                const modName = expect('NAME').value;
                expect('NAME', 'import');
                const names = [];
                do {
                    names.push(expect('NAME').value);
                } while (match('OP', ','));
                return { type: 'FromImport', modName, names, line: t.line };
            }
        }
        const first = parseTupleOrExpr();
        if (peek().type === 'OP' && AUG_OPS.has(peek().value)) {
            const op = peek().value;
            pos++;
            return { type: 'AugAssign', target: first, op, value: parseTupleOrExpr(), line: t.line };
        }
        if (first.type === 'Name' && match('OP', ':')) {
            while (peek().type !== 'NEWLINE' && peek().type !== 'EOF' && !(peek().type === 'OP' && peek().value === '='))
                pos++;
        }
        if (match('OP', '=')) {
            const targets = [first];
            let rhs = parseTupleOrExpr();
            while (match('OP', '=')) {
                targets.push(rhs);
                rhs = parseTupleOrExpr();
            }
            return { type: 'Assign', targets, value: rhs, line: t.line };
        }
        return { type: 'ExprStmt', expr: first, line: t.line };
    }
    function parseFuncDef() {
        const dt = expect('NAME', 'def');
        const name = expect('NAME').value;
        expect('OP', '(');
        const params = [];
        while (!(peek().type === 'OP' && peek().value === ')')) {
            const isKwRest = match('OP', '**');
            const isRest = !isKwRest && match('OP', '*');
            const pName = expect('NAME').value;
            if (match('OP', ':')) {
                let d = 0;
                while (!(d === 0 && peek().type === 'OP' && [',', ')', '='].includes(peek().value)) && peek().type !== 'EOF') {
                    if (peek().type === 'OP' && ['(', '['].includes(peek().value))
                        d++;
                    if (peek().type === 'OP' && [')', ']'].includes(peek().value))
                        d--;
                    pos++;
                }
            }
            params.push({ name: pName, defaultExpr: match('OP', '=') ? parseExpr() : null, isRest, isKwRest });
            if (!match('OP', ','))
                break;
        }
        expect('OP', ')');
        if (match('OP', '->'))
            while (peek().type === 'OP' ? peek().value !== ':' : peek().type !== 'EOF')
                pos++;
        expect('OP', ':');
        return { type: 'FunctionDef', name, params, body: parseSuite(), line: dt.line };
    }
    function parseClassDef() {
        const ct = expect('NAME', 'class');
        const name = expect('NAME').value;
        let baseExpr = null;
        if (match('OP', '(')) {
            if (!(peek().type === 'OP' && peek().value === ')')) {
                baseExpr = parseExpr();
                while (!(peek().type === 'OP' && peek().value === ')') && peek().type !== 'EOF')
                    pos++;
            }
            expect('OP', ')');
        }
        expect('OP', ':');
        return { type: 'ClassDef', name, baseExpr, body: parseSuite(), line: ct.line };
    }
    function parseIf() {
        const it = expect('NAME', 'if');
        const test = parseExpr();
        expect('OP', ':');
        const body = parseSuite();
        const elifs = [];
        while (peek().type === 'NAME' && peek().value === 'elif') {
            const et = expect('NAME', 'elif');
            const eTest = parseExpr();
            expect('OP', ':');
            elifs.push({ test: eTest, body: parseSuite(), line: et.line });
        }
        let orelse = [];
        if (match('NAME', 'else')) {
            expect('OP', ':');
            orelse = parseSuite();
        }
        return { type: 'If', test, body, elifs, orelse, line: it.line };
    }
    function parseWhile() {
        const wt = expect('NAME', 'while');
        const test = parseExpr();
        expect('OP', ':');
        const body = parseSuite();
        let orelse = [];
        if (match('NAME', 'else')) {
            expect('OP', ':');
            orelse = parseSuite();
        }
        return { type: 'While', test, body, orelse, line: wt.line };
    }
    function parseFor() {
        const ft = expect('NAME', 'for');
        const target = parseTargetList();
        expect('NAME', 'in');
        const iter = parseTupleOrExpr();
        expect('OP', ':');
        const body = parseSuite();
        let orelse = [];
        if (match('NAME', 'else')) {
            expect('OP', ':');
            orelse = parseSuite();
        }
        return { type: 'For', target, iter, body, orelse, line: ft.line };
    }
    function parseTargetList() {
        const first = parsePrimary();
        if (!match('OP', ','))
            return first;
        const elts = [first];
        while (peek().type !== 'NAME' || peek().value !== 'in') {
            if (peek().type === 'OP' && peek().value === ':')
                break;
            elts.push(parsePrimary());
            if (!match('OP', ','))
                break;
        }
        return { type: 'Tuple', elts, line: first.line };
    }
    function parseTry() {
        const tt = expect('NAME', 'try');
        expect('OP', ':');
        const body = parseSuite();
        let handlerVar = null, handlerBody = null, handlerLine = tt.line;
        if (peek().type === 'NAME' && peek().value === 'except') {
            handlerLine = expect('NAME', 'except').line;
            if (!(peek().type === 'OP' && peek().value === ':')) {
                while (!(peek().type === 'OP' && peek().value === ':') && !(peek().type === 'NAME' && peek().value === 'as') && peek().type !== 'EOF')
                    pos++;
                if (match('NAME', 'as'))
                    handlerVar = expect('NAME').value;
            }
            expect('OP', ':');
            handlerBody = parseSuite();
        }
        let finalizer = null;
        if (match('NAME', 'finally')) {
            expect('OP', ':');
            finalizer = parseSuite();
        }
        return { type: 'Try', body, handlerVar, handlerBody, handlerLine, finalizer, line: tt.line };
    }
    function parseTupleOrExpr() {
        const first = parseExpr();
        if (!match('OP', ','))
            return first;
        const elts = [first];
        while (peek().type !== 'NEWLINE' && peek().type !== 'EOF' && peek().type !== 'DEDENT' && !(peek().type === 'OP' && ['=', ')', ']', ':'].includes(peek().value))) {
            elts.push(parseExpr());
            if (!match('OP', ','))
                break;
        }
        return { type: 'Tuple', elts, line: first.line };
    }
    function parseExpr() {
        if (peek().type === 'NAME' && peek().value === 'lambda') {
            const lt = expect('NAME', 'lambda');
            const params = [];
            while (!(peek().type === 'OP' && peek().value === ':')) {
                params.push({ name: expect('NAME').value, defaultExpr: null });
                if (!match('OP', ','))
                    break;
            }
            expect('OP', ':');
            return { type: 'Lambda', params, body: [{ type: 'Return', value: parseExpr(), line: lt.line }], line: lt.line };
        }
        const expr = parseOr();
        if (match('NAME', 'if')) {
            const test = parseOr();
            expect('NAME', 'else');
            return { type: 'IfExp', test, body: expr, orelse: parseExpr(), line: expr.line };
        }
        return expr;
    }
    function parseOr() { let l = parseAnd(); while (match('NAME', 'or'))
        l = { type: 'BoolOp', op: 'or', left: l, right: parseAnd(), line: l.line }; return l; }
    function parseAnd() { let l = parseNot(); while (match('NAME', 'and'))
        l = { type: 'BoolOp', op: 'and', left: l, right: parseNot(), line: l.line }; return l; }
    function parseNot() { if (peek().type === 'NAME' && peek().value === 'not') {
        const t = expect('NAME', 'not');
        return { type: 'UnaryOp', op: 'not', operand: parseNot(), line: t.line };
    } return parseCompare(); }
    function parseCompare() {
        const left = parseBinOp(0);
        const ops = [], comparators = [];
        while (true) {
            const t = peek();
            if (t.type === 'OP' && ['==', '!=', '<', '<=', '>', '>='].includes(t.value)) {
                pos++;
                ops.push(t.value);
                comparators.push(parseBinOp(0));
            }
            else if (t.type === 'NAME' && t.value === 'in') {
                pos++;
                ops.push('in');
                comparators.push(parseBinOp(0));
            }
            else if (t.type === 'NAME' && t.value === 'not' && peek(1).type === 'NAME' && peek(1).value === 'in') {
                pos += 2;
                ops.push('not in');
                comparators.push(parseBinOp(0));
            }
            else if (t.type === 'NAME' && t.value === 'is') {
                pos++;
                ops.push(match('NAME', 'not') ? 'is not' : 'is');
                comparators.push(parseBinOp(0));
            }
            else
                break;
        }
        return ops.length ? { type: 'Compare', left, ops, comparators, line: left.line } : left;
    }
    const PREC = [['|'], ['^'], ['&'], ['<<', '>>'], ['+', '-'], ['*', '/', '//', '%']];
    function parseBinOp(level) {
        if (level >= PREC.length)
            return parseUnary();
        let left = parseBinOp(level + 1);
        while (peek().type === 'OP' && PREC[level].includes(peek().value)) {
            const op = peek().value;
            pos++;
            left = { type: 'BinOp', op, left, right: parseBinOp(level + 1), line: left.line };
        }
        return left;
    }
    function parseUnary() {
        if (peek().type === 'OP' && ['-', '+', '~'].includes(peek().value)) {
            const t = peek();
            pos++;
            return { type: 'UnaryOp', op: t.value, operand: parseUnary(), line: t.line };
        }
        const base = parsePrimary();
        if (match('OP', '**'))
            return { type: 'BinOp', op: '**', left: base, right: parseUnary(), line: base.line };
        return base;
    }
    function parsePrimary() {
        let node = parseAtom();
        while (true) {
            if (match('OP', '.')) {
                node = { type: 'Attribute', value: node, attr: expect('NAME').value, line: node.line };
            }
            else if (match('OP', '(')) {
                const args = [];
                while (!(peek().type === 'OP' && peek().value === ')')) {
                    if (match('OP', '**'))
                        args.push({ isKwStar: true, value: parseExpr() });
                    else if (match('OP', '*'))
                        args.push({ isStar: true, value: parseExpr() });
                    else if (peek().type === 'NAME' && peek(1).type === 'OP' && peek(1).value === '=') {
                        const kw = expect('NAME').value;
                        expect('OP', '=');
                        args.push({ keyword: kw, value: parseExpr() });
                    }
                    else {
                        const av = parseExpr();
                        if (args.length === 0 && match('NAME', 'for')) {
                            const target = parseTargetList();
                            expect('NAME', 'in');
                            const iter = parseOr();
                            const filter = match('NAME', 'if') ? parseOr() : null;
                            args.push({ value: { type: 'ListComp', elt: av, target, iter, filter, line: av.line } });
                            break;
                        }
                        args.push({ value: av });
                    }
                    if (!match('OP', ','))
                        break;
                }
                expect('OP', ')');
                node = { type: 'Call', func: node, args, line: node.line };
            }
            else if (match('OP', '[')) {
                let lower = null, upper = null, step = null, isSlice = false;
                if (!(peek().type === 'OP' && peek().value === ':'))
                    lower = parseExpr();
                if (match('OP', ':')) {
                    isSlice = true;
                    if (!(peek().type === 'OP' && [':', ']'].includes(peek().value)))
                        upper = parseExpr();
                    if (match('OP', ':') && !(peek().type === 'OP' && peek().value === ']'))
                        step = parseExpr();
                }
                expect('OP', ']');
                node = isSlice ? { type: 'Slice', value: node, lower, upper, step, line: node.line } : { type: 'Subscript', value: node, index: lower, line: node.line };
            }
            else
                break;
        }
        return node;
    }
    function parseAtom() {
        const t = peek();
        if (t.type === 'NUMBER') {
            pos++;
            return { type: 'Literal', value: Number(t.value), line: t.line };
        }
        if (t.type === 'STRING') {
            pos++;
            return { type: 'Literal', value: t.value, line: t.line };
        }
        if (t.type === 'FSTRING') {
            pos++;
            return { type: 'FString', raw: t.value, line: t.line };
        }
        if (t.type === 'NAME') {
            pos++;
            if (t.value === 'True')
                return { type: 'Literal', value: true, line: t.line };
            if (t.value === 'False')
                return { type: 'Literal', value: false, line: t.line };
            if (t.value === 'None')
                return { type: 'Literal', value: null, line: t.line };
            return { type: 'Name', id: t.value, line: t.line };
        }
        if (match('OP', '(')) {
            if (match('OP', ')'))
                return { type: 'Tuple', elts: [], line: t.line };
            const first = parseExpr();
            if (match('NAME', 'for')) {
                const target = parseTargetList();
                expect('NAME', 'in');
                const iter = parseOr();
                const filter = match('NAME', 'if') ? parseOr() : null;
                expect('OP', ')');
                return { type: 'ListComp', elt: first, target, iter, filter, line: t.line };
            }
            if (match('OP', ',')) {
                const elts = [first];
                while (peek().type !== 'OP' || peek().value !== ')') {
                    elts.push(parseExpr());
                    if (!match('OP', ','))
                        break;
                }
                expect('OP', ')');
                return { type: 'Tuple', elts, line: t.line };
            }
            expect('OP', ')');
            return first;
        }
        if (match('OP', '[')) {
            if (match('OP', ']'))
                return { type: 'List', elts: [], line: t.line };
            const first = parseExpr();
            if (match('NAME', 'for')) {
                const target = parseTargetList();
                expect('NAME', 'in');
                const iter = parseOr();
                const filter = match('NAME', 'if') ? parseOr() : null;
                expect('OP', ']');
                return { type: 'ListComp', elt: first, target, iter, filter, line: t.line };
            }
            const elts = [first];
            while (match('OP', ',')) {
                if (peek().type === 'OP' && peek().value === ']')
                    break;
                elts.push(parseExpr());
            }
            expect('OP', ']');
            return { type: 'List', elts, line: t.line };
        }
        if (match('OP', '{')) {
            if (match('OP', '}'))
                return { type: 'Dict', entries: [], line: t.line };
            const first = parseExpr();
            if (match('OP', ':')) {
                const firstVal = parseExpr();
                if (match('NAME', 'for')) {
                    const target = parseTargetList();
                    expect('NAME', 'in');
                    const iter = parseOr();
                    const filter = match('NAME', 'if') ? parseOr() : null;
                    expect('OP', '}');
                    return { type: 'DictComp', keyElt: first, valElt: firstVal, target, iter, filter, line: t.line };
                }
                const entries = [{ key: first, value: firstVal }];
                while (match('OP', ',')) {
                    if (peek().type === 'OP' && peek().value === '}')
                        break;
                    const k = parseExpr();
                    expect('OP', ':');
                    entries.push({ key: k, value: parseExpr() });
                }
                expect('OP', '}');
                return { type: 'Dict', entries, line: t.line };
            }
            if (match('NAME', 'for')) {
                const target = parseTargetList();
                expect('NAME', 'in');
                const iter = parseOr();
                const filter = match('NAME', 'if') ? parseOr() : null;
                expect('OP', '}');
                return { type: 'SetComp', elt: first, target, iter, filter, line: t.line };
            }
            const elts = [first];
            while (match('OP', ',')) {
                if (peek().type === 'OP' && peek().value === '}')
                    break;
                elts.push(parseExpr());
            }
            expect('OP', '}');
            return { type: 'Set', elts, line: t.line };
        }
        throw new SyntaxError(`Unexpected token "${t.value || t.type}" on line ${t.line}`);
    }
    const program = [];
    while (peek().type !== 'EOF') {
        if (match('NEWLINE'))
            continue;
        program.push(parseStmt());
    }
    return program;
}
export function tracePythonExecution(sourceCode, stdinLines = []) {
    let ast;
    try {
        ast = parsePythonTokens(tokenizePython(sourceCode));
    }
    catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const lm = msg.match(/line\s+(\d+)/i);
        const line = lm ? Number(lm[1]) : 1;
        return { ok: false, error: msg, diagnostic: buildErrorDiagnostic(msg, line, 'python'), steps: [] };
    }
    const executionHistory = [];
    const logs = [];
    let pendingPrintEnd = true;
    let stdinIndex = 0;
    let lastExecLine = 1;
    const globalScope = { parent: null, label: 'global', vars: new Map() };
    let activeScope = globalScope;
    const callStack = [{ name: 'global', argsText: '', scope: globalScope }];
    const methodCtx = [];
    let changedVars = new Set();
    let arrayHighlights = new Map();
    let prevSnapshot = new Map();
    const makeKwFn = (fn) => {
        const w = fn;
        w.__pyKwBuiltin = true;
        return w;
    };
    const pyTruthy = (v) => {
        if (!v)
            return false;
        if (Array.isArray(v))
            return v.length > 0;
        if (v instanceof Set)
            return v.size > 0;
        if (typeof v === 'object')
            return Object.keys(v).length > 0;
        return true;
    };
    const pyEquals = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => pyEquals(v, b[i])));
    const toPyArray = (val) => (Array.isArray(val) ? val : val instanceof Set ? Array.from(val) : typeof val === 'string' ? Array.from(val) : val && typeof val === 'object' ? Object.keys(val) : []);
    const lookupClassMethod = (cls, attr) => {
        let curr = cls;
        while (curr) {
            const m = curr.methods.get(attr);
            if (m)
                return { fn: m, owner: curr };
            curr = curr.superClass;
        }
        return null;
    };
    const callCallable = (fn, posArgs, kwArgs, callLine) => {
        if (isPyClosure(fn))
            return invokePyClosure(fn, posArgs, kwArgs, callLine);
        if (isPyClass(fn)) {
            const inst = {};
            Object.defineProperty(inst, '__pyClassDef', { value: fn, enumerable: false });
            const init = lookupClassMethod(fn, '__init__');
            if (init)
                invokePyClosure({ ...init.fn, boundSelf: inst, ownerClass: init.owner }, posArgs, kwArgs, callLine);
            return inst;
        }
        if (typeof fn === 'function')
            return fn.__pyKwBuiltin ? fn(posArgs, kwArgs, callLine) : fn(...posArgs);
        throw new TypeError(`'${getPyType(fn)}' object is not callable`);
    };
    const pyBuiltins = {
        len: (x) => (Array.isArray(x) || typeof x === 'string' ? x.length : x instanceof Set ? x.size : x && typeof x === 'object' ? Object.keys(x).length : (() => { throw new TypeError(`object of type '${getPyType(x)}' has no len()`); })()),
        range: (a, b, step = 1) => {
            const start = b === undefined ? 0 : Number(a), stop = b === undefined ? Number(a) : Number(b), s = Number(step);
            if (s === 0)
                throw new Error('ValueError: range() arg 3 must not be zero');
            const out = [];
            for (let v = start; s > 0 ? v < stop : v > stop; v += s) {
                if (out.length > 500)
                    break;
                out.push(v);
            }
            return out;
        },
        print: makeKwFn((pArgs, kArgs) => {
            const sep = kArgs.sep !== undefined && kArgs.sep !== null ? String(kArgs.sep) : ' ';
            const end = kArgs.end !== undefined && kArgs.end !== null ? String(kArgs.end) : '\n';
            const txt = pArgs.map((a) => (typeof a === 'string' ? a : formatPyValue(a))).join(sep) + (end.endsWith('\n') ? end.slice(0, -1) : end);
            if (!pendingPrintEnd && logs.length > 0)
                logs[logs.length - 1] += txt;
            else
                logs.push(txt);
            pendingPrintEnd = end.endsWith('\n');
            return null;
        }),
        input: (promptText = '') => {
            const p = String(promptText ?? '');
            if (stdinIndex >= stdinLines.length)
                throw { __needsInput: true, prompt: p || 'Enter input line:' };
            const raw = stdinLines[stdinIndex++];
            if (p) {
                if (!pendingPrintEnd && logs.length > 0)
                    logs[logs.length - 1] += `${p}${raw}`;
                else
                    logs.push(`${p}${raw}`);
                pendingPrintEnd = true;
            }
            return raw;
        },
        int: (x = 0, base) => {
            if (base !== undefined)
                return parseInt(String(x).trim(), Number(base));
            if (typeof x === 'string') {
                const t = x.trim();
                if (!/^[+-]?\d+$/.test(t))
                    throw new Error(`ValueError: invalid literal for int(): '${x}'`);
                return parseInt(t, 10);
            }
            return Math.trunc(Number(x));
        },
        float: (x = 0) => { const n = Number(x); if (typeof x === 'string' && Number.isNaN(n))
            throw new Error(`ValueError: could not convert '${x}' to float`); return n; },
        str: (x = '') => (typeof x === 'string' ? x : formatPyValue(x)),
        bool: (x = false) => pyTruthy(x),
        list: (x) => (x === undefined ? [] : toPyArray(x).slice()),
        tuple: (x) => (x === undefined ? [] : toPyArray(x).slice()),
        set: (x) => new Set(x === undefined ? [] : toPyArray(x)),
        dict: (x) => {
            const obj = {};
            if (Array.isArray(x))
                for (const p of x)
                    if (Array.isArray(p) && p.length >= 2)
                        obj[String(p[0])] = p[1];
                    else if (x && typeof x === 'object')
                        Object.assign(obj, x);
            return obj;
        },
        abs: (x) => Math.abs(x),
        min: makeKwFn((pArgs, kArgs, line) => {
            const arr = pArgs.length === 1 ? toPyArray(pArgs[0]) : pArgs;
            if (!arr.length)
                throw new Error('ValueError: min() arg is empty');
            return arr.reduce((best, cur) => {
                const kb = kArgs.key ? callCallable(kArgs.key, [best], {}, line) : best;
                const kc = kArgs.key ? callCallable(kArgs.key, [cur], {}, line) : cur;
                return kc < kb ? cur : best;
            });
        }),
        max: makeKwFn((pArgs, kArgs, line) => {
            const arr = pArgs.length === 1 ? toPyArray(pArgs[0]) : pArgs;
            if (!arr.length)
                throw new Error('ValueError: max() arg is empty');
            return arr.reduce((best, cur) => {
                const kb = kArgs.key ? callCallable(kArgs.key, [best], {}, line) : best;
                const kc = kArgs.key ? callCallable(kArgs.key, [cur], {}, line) : cur;
                return kc > kb ? cur : best;
            });
        }),
        sum: (arr, start = 0) => toPyArray(arr).reduce((a, v) => a + Number(v), Number(start)),
        round: (x, nd = 0) => Math.round(x * 10 ** nd) / 10 ** nd,
        pow: (b, e, mod) => mod === undefined ? b ** e : (() => { let r = 1, x = ((b % mod) + mod) % mod, y = Math.trunc(e); while (y > 0) {
            if (y % 2)
                r = (r * x) % mod;
            x = (x * x) % mod;
            y = Math.floor(y / 2);
        } return r; })(),
        divmod: (a, b) => [Math.floor(a / b), ((a % b) + b) % b],
        enumerate: (arr, start = 0) => toPyArray(arr).map((v, i) => [start + i, v]),
        zip: (...arrs) => {
            if (!arrs.length)
                return [];
            const lists = arrs.map(toPyArray);
            const len = Math.min(...lists.map((a) => a.length));
            return Array.from({ length: len }, (_, i) => lists.map((a) => a[i]));
        },
        map: makeKwFn((pArgs, _k, line) => {
            const fn = pArgs[0], lists = pArgs.slice(1).map(toPyArray);
            if (!lists.length)
                return [];
            const len = Math.min(...lists.map((a) => a.length));
            return Array.from({ length: len }, (_, i) => callCallable(fn, lists.map((a) => a[i]), {}, line));
        }),
        filter: makeKwFn((pArgs, _k, line) => toPyArray(pArgs[1]).filter((it) => pArgs[0] == null ? pyTruthy(it) : pyTruthy(callCallable(pArgs[0], [it], {}, line)))),
        sorted: makeKwFn((pArgs, kArgs, line) => {
            const copy = toPyArray(pArgs[0]).slice();
            const rev = Boolean(kArgs.reverse);
            return copy.sort((a, b) => {
                const ka = kArgs.key ? callCallable(kArgs.key, [a], {}, line) : a;
                const kb = kArgs.key ? callCallable(kArgs.key, [b], {}, line) : b;
                const cmp = ka < kb ? -1 : ka > kb ? 1 : 0;
                return rev ? -cmp : cmp;
            });
        }),
        reversed: (arr) => toPyArray(arr).slice().reverse(),
        any: (iter) => toPyArray(iter).some(pyTruthy),
        all: (iter) => toPyArray(iter).every(pyTruthy),
        chr: (n) => String.fromCodePoint(n),
        ord: (s) => s.codePointAt(0) ?? 0,
        super: () => {
            const ctx = methodCtx[methodCtx.length - 1];
            if (!ctx?.ownerClass.superClass)
                throw new Error('RuntimeError: super(): no superclass');
            return { __pySuperTarget: ctx.ownerClass.superClass, __pySelf: ctx.selfObj };
        },
        ValueError: (m = '') => new Error(`ValueError: ${m}`),
        TypeError: (m = '') => new Error(`TypeError: ${m}`),
        IndexError: (m = '') => new Error(`IndexError: ${m}`),
        KeyError: (m = '') => new Error(`KeyError: ${m}`),
    };
    const findPyVarOwner = (targetObj) => {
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
    const pyModules = {
        math: {
            __isPyModule: true, floor: Math.floor, ceil: Math.ceil, sqrt: Math.sqrt, pow: Math.pow, fabs: Math.abs,
            isqrt: (n) => Math.floor(Math.sqrt(Math.max(0, n))),
            gcd: (a, b) => { let x = Math.abs(Math.trunc(a)), y = Math.abs(Math.trunc(b)); while (y) {
                [x, y] = [y, x % y];
            } return x; },
            pi: Math.PI, e: Math.E, inf: Infinity,
        },
        collections: {
            __isPyModule: true,
            deque: (items) => (items === undefined ? [] : toPyArray(items).slice()),
            Counter: (items) => {
                const c = {};
                if (items !== undefined)
                    for (const el of toPyArray(items)) {
                        const k = String(el);
                        c[k] = (c[k] || 0) + 1;
                    }
                return c;
            },
            defaultdict: (factory) => {
                const o = {};
                Object.defineProperty(o, '__pyDefaultFactory', { value: factory ?? null, enumerable: false });
                return o;
            },
        },
        bisect: {
            __isPyModule: true,
            bisect_left: (a, x) => { let l = 0, r = a.length; while (l < r) {
                const m = (l + r) >> 1;
                if (a[m] < x)
                    l = m + 1;
                else
                    r = m;
            } return l; },
            bisect_right: (a, x) => { let l = 0, r = a.length; while (l < r) {
                const m = (l + r) >> 1;
                if (a[m] <= x)
                    l = m + 1;
                else
                    r = m;
            } return l; },
        },
        heapq: {
            __isPyModule: true,
            heappush: (h, item) => { h.push(item); h.sort((a, b) => a - b); const o = findPyVarOwner(h); if (o)
                changedVars.add(o); return null; },
            heappop: (h) => { if (!h.length)
                throw new Error('IndexError: heap empty'); const v = h.shift(); const o = findPyVarOwner(h); if (o)
                changedVars.add(o); return v; },
            heapify: (h) => { h.sort((a, b) => a - b); const o = findPyVarOwner(h); if (o)
                changedVars.add(o); return null; },
        },
    };
    const getPyVar = (scope, name) => {
        let c = scope;
        while (c) {
            if (c.vars.has(name))
                return c.vars.get(name);
            c = c.parent;
        }
        if (Object.prototype.hasOwnProperty.call(pyBuiltins, name))
            return pyBuiltins[name];
        throw new ReferenceError(`NameError: name '${name}' is not defined`);
    };
    const markPyArr = (arr, idx) => {
        if (!Array.isArray(arr) || typeof idx !== 'number')
            return;
        const norm = idx < 0 ? arr.length + idx : idx;
        if (norm < 0 || norm >= arr.length)
            return;
        if (!arrayHighlights.has(arr))
            arrayHighlights.set(arr, new Set());
        arrayHighlights.get(arr).add(norm);
    };
    function captureStep(line, description, reason, kind, conditionResult) {
        if (executionHistory.length >= MAX_STEPS)
            throw new Error(`Execution limit reached (${MAX_STEPS} steps). Check for infinite loops.`);
        lastExecLine = line;
        const collected = [];
        const seen = new Set();
        let s = activeScope;
        while (s) {
            for (const [name, val] of s.vars.entries()) {
                if (name === 'self' || seen.has(name) || isPyClosure(val) || isPyClass(val) || (val && typeof val === 'object' && val.__isPyModule))
                    continue;
                seen.add(name);
                const display = formatPyValue(val);
                const prev = prevSnapshot.get(name);
                collected.push({ name, value: val, display, type: getPyType(val), changed: changedVars.has(name) || (prev !== undefined && prev !== display) });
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
                arrays.push({ name: item.name, items: item.value.slice(0, 20).map((el, idx) => ({ index: idx, value: formatPyValue(el), highlighted: hl.has(idx) })), truncated: item.value.length > 20 });
            }
            else if (item.value instanceof Set) {
                arrays.push({ name: `${item.name} (set)`, items: Array.from(item.value).slice(0, 20).map((el, idx) => ({ index: idx, value: formatPyValue(el), highlighted: false })), truncated: item.value.size > 20 });
            }
            else if (item.value && typeof item.value === 'object') {
                objects.push({ name: item.name, entries: Object.entries(item.value).slice(0, 10).map(([k, v]) => ({ key: k, value: formatPyValue(v) })) });
            }
        }
        prevSnapshot = nextSnap;
        const stackFrames = callStack.map((f, idx) => ({ name: f.name, argsText: f.argsText, isActive: idx === callStack.length - 1 }));
        executionHistory.push({
            line, description, reason, kind, conditionResult,
            variables: collected.map(({ name, value, display, type, changed }) => ({
                name, display, type, changed, numericValue: typeof value === 'number' && Number.isInteger(value) ? value : null,
            })),
            arrays, objects, callStack: stackFrames, logs: logs.slice(),
        });
        changedVars = new Set();
        arrayHighlights = new Map();
    }
    function bindTarget(target, val, scope) {
        if (target.type === 'Name') {
            const name = String(target.id);
            const dest = scope.globalNames?.has(name) ? globalScope : scope;
            dest.vars.set(name, val);
            changedVars.add(name);
            return;
        }
        if (target.type === 'Tuple') {
            const arr = toPyArray(val);
            target.elts.forEach((el, idx) => bindTarget(el, arr[idx], scope));
            return;
        }
        if (target.type === 'Subscript') {
            const cont = evalExpr(target.value, scope);
            const idx = evalExpr(target.index, scope);
            if (Array.isArray(cont) && typeof idx === 'number') {
                const norm = idx < 0 ? cont.length + idx : idx;
                cont[norm] = val;
                markPyArr(cont, norm);
            }
            else if (cont && typeof cont === 'object') {
                cont[String(idx)] = val;
            }
            const owner = findPyVarOwner(cont);
            if (owner)
                changedVars.add(owner);
            return;
        }
        if (target.type === 'Attribute') {
            const obj = evalExpr(target.value, scope);
            obj[String(target.attr)] = val;
            const owner = findPyVarOwner(obj);
            if (owner)
                changedVars.add(owner);
        }
    }
    function invokePyClosure(closure, posArgs, kwArgs, callLine) {
        const fnScope = { parent: closure.closureScope, label: closure.name, vars: new Map() };
        const argPairs = [];
        let params = closure.params;
        if (closure.boundSelf !== undefined && params.length > 0) {
            fnScope.vars.set(params[0].name, closure.boundSelf);
            params = params.slice(1);
        }
        let pi = 0;
        for (const p of params) {
            if (p.isKwRest) {
                fnScope.vars.set(p.name, kwArgs);
                continue;
            }
            if (p.isRest) {
                fnScope.vars.set(p.name, posArgs.slice(pi));
                pi = posArgs.length;
                continue;
            }
            const v = pi < posArgs.length ? posArgs[pi++] : Object.prototype.hasOwnProperty.call(kwArgs, p.name) ? kwArgs[p.name] : p.defaultExpr ? evalExpr(p.defaultExpr, closure.closureScope) : undefined;
            fnScope.vars.set(p.name, v);
            argPairs.push(`${p.name}=${formatPyValue(v)}`);
        }
        if (callStack.length > 64)
            throw new Error('RecursionError: maximum recursion depth (64) exceeded');
        const prev = activeScope;
        const pushedCtx = Boolean(closure.boundSelf && closure.ownerClass);
        if (pushedCtx)
            methodCtx.push({ selfObj: closure.boundSelf, ownerClass: closure.ownerClass });
        activeScope = fnScope;
        callStack.push({ name: closure.name, argsText: argPairs.join(', '), scope: fnScope });
        captureStep(closure.body[0]?.line || callLine, `Enter ${closure.name}(${argPairs.join(', ')})`, `Calling ${closure.name}() — creating local scope and pushing frame onto call stack.`, 'call');
        let ret = null;
        try {
            const sig = execSuite(closure.body, fnScope);
            if (sig?.signal === PY_RETURN)
                ret = sig.value;
        }
        finally {
            callStack.pop();
            if (pushedCtx)
                methodCtx.pop();
            activeScope = prev;
        }
        return ret;
    }
    function evalExpr(node, scope) {
        if (node.line)
            lastExecLine = node.line;
        switch (node.type) {
            case 'Literal': return node.value;
            case 'Name': return getPyVar(scope, String(node.id));
            case 'FString': return String(node.raw || '').replace(/\{([^{}]+)\}/g, (_m, exprSrc) => {
                try {
                    const parsed = parsePythonTokens(tokenizePython(exprSrc));
                    if (parsed[0]?.type === 'ExprStmt') {
                        const v = evalExpr(parsed[0].expr, scope);
                        return typeof v === 'string' ? v : formatPyValue(v);
                    }
                }
                catch { /* fallback */ }
                return `{${exprSrc}}`;
            });
            case 'List':
            case 'Tuple': return node.elts.map((e) => evalExpr(e, scope));
            case 'Set': return new Set(node.elts.map((e) => evalExpr(e, scope)));
            case 'Dict': {
                const o = {};
                for (const e of node.entries)
                    o[String(evalExpr(e.key, scope))] = evalExpr(e.value, scope);
                return o;
            }
            case 'ListComp': {
                const out = [];
                for (const item of toPyArray(evalExpr(node.iter, scope))) {
                    const cs = { parent: scope, label: 'listcomp', vars: new Map() };
                    bindTarget(node.target, item, cs);
                    if (!node.filter || pyTruthy(evalExpr(node.filter, cs)))
                        out.push(evalExpr(node.elt, cs));
                }
                return out;
            }
            case 'SetComp': {
                const out = new Set();
                for (const item of toPyArray(evalExpr(node.iter, scope))) {
                    const cs = { parent: scope, label: 'setcomp', vars: new Map() };
                    bindTarget(node.target, item, cs);
                    if (!node.filter || pyTruthy(evalExpr(node.filter, cs)))
                        out.add(evalExpr(node.elt, cs));
                }
                return out;
            }
            case 'DictComp': {
                const out = {};
                for (const item of toPyArray(evalExpr(node.iter, scope))) {
                    const cs = { parent: scope, label: 'dictcomp', vars: new Map() };
                    bindTarget(node.target, item, cs);
                    if (!node.filter || pyTruthy(evalExpr(node.filter, cs)))
                        out[String(evalExpr(node.keyElt, cs))] = evalExpr(node.valElt, cs);
                }
                return out;
            }
            case 'Lambda': return { __isPyClosure: true, name: 'lambda', params: node.params, body: node.body, closureScope: scope };
            case 'IfExp': return pyTruthy(evalExpr(node.test, scope)) ? evalExpr(node.body, scope) : evalExpr(node.orelse, scope);
            case 'UnaryOp': {
                const v = evalExpr(node.operand, scope);
                if (node.op === 'not')
                    return !pyTruthy(v);
                if (node.op === '-')
                    return -v;
                if (node.op === '+')
                    return +v;
                return ~v;
            }
            case 'BoolOp': {
                const l = evalExpr(node.left, scope);
                return node.op === 'and' ? (pyTruthy(l) ? evalExpr(node.right, scope) : l) : (pyTruthy(l) ? l : evalExpr(node.right, scope));
            }
            case 'BinOp': {
                const lv = evalExpr(node.left, scope);
                const rv = evalExpr(node.right, scope);
                const l = lv;
                const r = rv;
                if (node.op === '/' && r === 0)
                    throw new Error('ZeroDivisionError: division by zero');
                if ((node.op === '//' || node.op === '%') && r === 0)
                    throw new Error('ZeroDivisionError: integer division or modulo by zero');
                if (lv instanceof Set && rv instanceof Set) {
                    if (node.op === '|')
                        return new Set([...lv, ...rv]);
                    if (node.op === '&')
                        return new Set([...lv].filter((x) => rv.has(x)));
                    if (node.op === '-')
                        return new Set([...lv].filter((x) => !rv.has(x)));
                }
                switch (node.op) {
                    case '+': return Array.isArray(l) && Array.isArray(r) ? [...l, ...r] : l + r;
                    case '-': return l - r;
                    case '*': return Array.isArray(l) ? Array.from({ length: Math.max(0, r) }, () => l).flat() : typeof l === 'string' ? l.repeat(Math.max(0, r)) : l * r;
                    case '/': return l / r;
                    case '//': return Math.floor(l / r);
                    case '%': return ((l % r) + r) % r;
                    case '**': return l ** r;
                    case '&': return l & r;
                    case '|': return l | r;
                    case '^': return l ^ r;
                    case '<<': return l << r;
                    case '>>': return l >> r;
                    default: throw new Error(`Unsupported operator ${String(node.op)}`);
                }
            }
            case 'Compare': {
                let curr = evalExpr(node.left, scope);
                const ops = node.ops, comps = node.comparators;
                for (let i = 0; i < ops.length; i++) {
                    const nxt = evalExpr(comps[i], scope), op = ops[i];
                    let ok = false;
                    if (op === '==')
                        ok = pyEquals(curr, nxt);
                    else if (op === '!=')
                        ok = !pyEquals(curr, nxt);
                    else if (op === '<')
                        ok = curr < nxt;
                    else if (op === '<=')
                        ok = curr <= nxt;
                    else if (op === '>')
                        ok = curr > nxt;
                    else if (op === '>=')
                        ok = curr >= nxt;
                    else if (op === 'is')
                        ok = curr === nxt;
                    else if (op === 'is not')
                        ok = curr !== nxt;
                    else if (op === 'in' || op === 'not in') {
                        const found = Array.isArray(nxt) ? nxt.some((x) => pyEquals(x, curr)) : typeof nxt === 'string' ? nxt.includes(String(curr)) : nxt instanceof Set ? nxt.has(curr) : nxt && typeof nxt === 'object' ? Object.prototype.hasOwnProperty.call(nxt, String(curr)) : false;
                        ok = op === 'in' ? found : !found;
                    }
                    if (!ok)
                        return false;
                    curr = nxt;
                }
                return true;
            }
            case 'Subscript': {
                const cont = evalExpr(node.value, scope), idx = evalExpr(node.index, scope);
                if (Array.isArray(cont) && typeof idx === 'number') {
                    const norm = idx < 0 ? cont.length + idx : idx;
                    if (norm < 0 || norm >= cont.length)
                        throw new Error('IndexError: list index out of range');
                    markPyArr(cont, norm);
                    return cont[norm];
                }
                if (typeof cont === 'string' && typeof idx === 'number')
                    return cont[idx < 0 ? cont.length + idx : idx];
                if (cont && typeof cont === 'object') {
                    const rec = cont, key = String(idx);
                    if (!Object.prototype.hasOwnProperty.call(rec, key)) {
                        const factory = rec.__pyDefaultFactory;
                        if (factory !== undefined) {
                            rec[key] = factory ? callCallable(factory, [], {}, node.line) : 0;
                            return rec[key];
                        }
                        throw new Error(`KeyError: ${JSON.stringify(key)}`);
                    }
                    return rec[key];
                }
                throw new TypeError(`'${getPyType(cont)}' object is not subscriptable`);
            }
            case 'Slice': {
                const cont = evalExpr(node.value, scope);
                if (!Array.isArray(cont) && typeof cont !== 'string')
                    throw new TypeError('Object cannot be sliced');
                const len = cont.length, step = node.step ? Number(evalExpr(node.step, scope)) : 1;
                if (step === 0)
                    throw new Error('ValueError: slice step cannot be zero');
                const norm = (r) => (r < 0 ? Math.max(0, len + r) : Math.min(len, r));
                const start = node.lower ? norm(Number(evalExpr(node.lower, scope))) : step > 0 ? 0 : len - 1;
                const stop = node.upper ? norm(Number(evalExpr(node.upper, scope))) : step > 0 ? len : -1;
                const out = [];
                for (let i = start; step > 0 ? i < stop : i > stop; i += step)
                    if (i >= 0 && i < len)
                        out.push(cont[i]);
                return typeof cont === 'string' ? out.join('') : out;
            }
            case 'Attribute': {
                const obj = evalExpr(node.value, scope);
                const attr = String(node.attr);
                if (obj == null)
                    throw new TypeError(`'NoneType' object has no attribute '${attr}'`);
                const sup = obj;
                if (sup.__pySuperTarget && sup.__pySelf) {
                    const mi = lookupClassMethod(sup.__pySuperTarget, attr);
                    if (!mi)
                        throw new Error(`AttributeError: no attribute '${attr}'`);
                    return { ...mi.fn, boundSelf: sup.__pySelf, ownerClass: mi.owner };
                }
                if (Array.isArray(obj)) {
                    const owner = findPyVarOwner(obj), mark = () => { if (owner)
                        changedVars.add(owner); };
                    if (attr === 'append')
                        return (v) => { obj.push(v); mark(); return null; };
                    if (attr === 'appendleft')
                        return (v) => { obj.unshift(v); mark(); return null; };
                    if (attr === 'pop')
                        return (idx) => { const r = idx === undefined ? obj.pop() : obj.splice(idx < 0 ? obj.length + idx : idx, 1)[0]; mark(); return r; };
                    if (attr === 'popleft')
                        return () => { const r = obj.shift(); mark(); return r; };
                    if (attr === 'insert')
                        return (idx, v) => { obj.splice(idx, 0, v); mark(); return null; };
                    if (attr === 'extend')
                        return (o) => { obj.push(...toPyArray(o)); mark(); return null; };
                    if (attr === 'reverse')
                        return () => { obj.reverse(); mark(); return null; };
                    if (attr === 'copy')
                        return () => obj.slice();
                    if (attr === 'clear')
                        return () => { obj.length = 0; mark(); return null; };
                    if (attr === 'index')
                        return (v) => obj.findIndex((x) => pyEquals(x, v));
                    if (attr === 'count')
                        return (v) => obj.filter((x) => pyEquals(x, v)).length;
                    if (attr === 'sort')
                        return makeKwFn((_p, kArgs, line) => {
                            obj.sort((a, b) => {
                                const ka = kArgs.key ? callCallable(kArgs.key, [a], {}, line) : a;
                                const kb = kArgs.key ? callCallable(kArgs.key, [b], {}, line) : b;
                                const c = ka < kb ? -1 : ka > kb ? 1 : 0;
                                return kArgs.reverse ? -c : c;
                            });
                            mark();
                            return null;
                        });
                }
                if (obj instanceof Set) {
                    const owner = findPyVarOwner(obj), mark = () => { if (owner)
                        changedVars.add(owner); };
                    if (attr === 'add')
                        return (v) => { obj.add(v); mark(); return null; };
                    if (attr === 'discard')
                        return (v) => { obj.delete(v); mark(); return null; };
                    if (attr === 'remove')
                        return (v) => { if (!obj.delete(v))
                            throw new Error('KeyError'); mark(); return null; };
                }
                if (typeof obj === 'string') {
                    if (attr === 'split')
                        return (sep) => (sep === undefined ? (obj.trim() ? obj.trim().split(/\s+/) : []) : obj.split(sep));
                    if (attr === 'join')
                        return (items) => toPyArray(items).map(String).join(obj);
                    if (attr === 'strip')
                        return () => obj.trim();
                    if (attr === 'lower')
                        return () => obj.toLowerCase();
                    if (attr === 'upper')
                        return () => obj.toUpperCase();
                    if (attr === 'replace')
                        return (a, b) => obj.split(a).join(b);
                    if (attr === 'isdigit')
                        return () => /^\d+$/.test(obj);
                    if (attr === 'isalpha')
                        return () => /^[a-zA-Z]+$/.test(obj);
                    if (attr === 'isalnum')
                        return () => /^[a-zA-Z0-9]+$/.test(obj);
                    if (attr === 'startswith')
                        return (p) => obj.startsWith(p);
                    if (attr === 'endswith')
                        return (p) => obj.endsWith(p);
                }
                const clsDef = obj.__pyClassDef;
                if (clsDef) {
                    const mi = lookupClassMethod(clsDef, attr);
                    if (mi)
                        return { ...mi.fn, boundSelf: obj, ownerClass: mi.owner };
                }
                if (typeof obj === 'object') {
                    const rec = obj;
                    if (Object.prototype.hasOwnProperty.call(rec, attr))
                        return typeof rec[attr] === 'function' ? rec[attr].bind(obj) : rec[attr];
                    if (attr === 'get')
                        return (k, def = null) => (Object.prototype.hasOwnProperty.call(rec, String(k)) ? rec[String(k)] : def);
                    if (attr === 'keys')
                        return () => Object.keys(rec);
                    if (attr === 'values')
                        return () => Object.values(rec);
                    if (attr === 'items')
                        return () => Object.entries(rec);
                    if (attr === 'pop')
                        return (k, def) => { const key = String(k); if (Object.prototype.hasOwnProperty.call(rec, key)) {
                            const v = rec[key];
                            delete rec[key];
                            return v;
                        } if (def !== undefined)
                            return def; throw new Error(`KeyError: ${key}`); };
                }
                throw new Error(`AttributeError: '${getPyType(obj)}' object has no attribute '${attr}'`);
            }
            case 'Call': {
                const fn = evalExpr(node.func, scope);
                const posArgs = [], kwArgs = {};
                for (const a of node.args) {
                    const v = evalExpr(a.value, scope);
                    if (a.isKwStar && v && typeof v === 'object')
                        Object.assign(kwArgs, v);
                    else if (a.isStar)
                        posArgs.push(...toPyArray(v));
                    else if (a.keyword)
                        kwArgs[a.keyword] = v;
                    else
                        posArgs.push(v);
                }
                return callCallable(fn, posArgs, kwArgs, node.line);
            }
            default: throw new Error(`Unsupported Python expression: ${node.type}`);
        }
    }
    function execSuite(stmts, scope) {
        for (const s of stmts) {
            const res = execStmt(s, scope);
            if (res?.signal)
                return res;
        }
        return null;
    }
    function execStmt(node, scope) {
        const prev = activeScope;
        activeScope = scope;
        lastExecLine = node.line;
        try {
            switch (node.type) {
                case 'Pass': return null;
                case 'Import': {
                    const m = pyModules[String(node.modName)];
                    if (m)
                        scope.vars.set(String(node.alias), m);
                    return null;
                }
                case 'FromImport': {
                    const m = pyModules[String(node.modName)];
                    if (m)
                        for (const n of node.names)
                            if (Object.prototype.hasOwnProperty.call(m, n))
                                scope.vars.set(n, m[n]);
                    return null;
                }
                case 'Global': {
                    if (!scope.globalNames)
                        scope.globalNames = new Set();
                    for (const n of node.names)
                        scope.globalNames.add(n);
                    return null;
                }
                case 'Delete': {
                    for (const t of node.targets) {
                        if (t.type === 'Name')
                            scope.vars.delete(String(t.id));
                        else if (t.type === 'Subscript') {
                            const c = evalExpr(t.value, scope), i = evalExpr(t.index, scope);
                            if (Array.isArray(c) && typeof i === 'number')
                                c.splice(i < 0 ? c.length + i : i, 1);
                            else if (c && typeof c === 'object')
                                delete c[String(i)];
                        }
                    }
                    captureStep(node.line, 'del statement', 'Removing variable or item from collection.', 'assign');
                    return null;
                }
                case 'Assert': {
                    const ok = pyTruthy(evalExpr(node.test, scope));
                    captureStep(node.line, `assert -> ${ok ? 'True' : 'False'}`, ok ? 'Assertion passed (True).' : 'Assertion failed (False) — raising AssertionError.', 'condition', ok);
                    if (!ok)
                        throw new Error(`AssertionError${node.msg ? `: ${String(evalExpr(node.msg, scope))}` : ''}`);
                    return null;
                }
                case 'FunctionDef':
                    scope.vars.set(String(node.name), { __isPyClosure: true, name: String(node.name), params: node.params, body: node.body, closureScope: scope });
                    return null;
                case 'ClassDef': {
                    const base = node.baseExpr ? evalExpr(node.baseExpr, scope) : null;
                    const cls = { __isPyClass: true, name: String(node.name), superClass: isPyClass(base) ? base : null, methods: new Map(), closureScope: scope };
                    for (const m of node.body) {
                        if (m.type === 'FunctionDef')
                            cls.methods.set(String(m.name), { __isPyClosure: true, name: `${cls.name}.${String(m.name)}`, params: m.params, body: m.body, closureScope: scope, ownerClass: cls });
                    }
                    scope.vars.set(cls.name, cls);
                    return null;
                }
                case 'Assign': {
                    const rhs = evalExpr(node.value, scope);
                    const targets = node.targets;
                    targets.forEach((t) => bindTarget(t, rhs, scope));
                    const lbl = targets[0].type === 'Name' ? `${String(targets[0].id)} = ${formatPyValue(rhs)}` : `Assign ${formatPyValue(rhs)}`;
                    captureStep(node.line, lbl, `Evaluating right-hand expression and binding ${lbl} in scope.`, 'assign');
                    return null;
                }
                case 'AugAssign': {
                    const target = node.target;
                    const curr = evalExpr(target, scope), rhs = evalExpr(node.value, scope);
                    const op = String(node.op);
                    const next = op === '+=' ? (Array.isArray(curr) && Array.isArray(rhs) ? [...curr, ...rhs] : curr + rhs) : op === '-=' ? curr - rhs : op === '*=' ? curr * rhs : op === '/=' ? curr / rhs : op === '//=' ? Math.floor(curr / rhs) : op === '%=' ? curr % rhs : op === '**=' ? curr ** rhs : curr;
                    bindTarget(target, next, scope);
                    captureStep(node.line, `Update = ${formatPyValue(next)}`, `Applying ${op} update, new value is ${formatPyValue(next)}.`, 'assign');
                    return null;
                }
                case 'ExprStmt': {
                    const expr = node.expr;
                    evalExpr(expr, scope);
                    let desc = `Execute line ${node.line}`, reason = 'Evaluating Python statement.';
                    if (expr.type === 'Call') {
                        const fn = expr.func;
                        const fnName = fn.type === 'Name' ? String(fn.id) : `.${String(fn.attr)}`;
                        desc = `Call ${fnName}()`;
                        reason = fnName === 'print' ? 'Writing formatted output to Console Output.' : `Calling ${fnName}() to perform action.`;
                    }
                    captureStep(node.line, desc, reason, expr.type === 'Call' ? 'call' : 'other');
                    return null;
                }
                case 'If': {
                    const cond = pyTruthy(evalExpr(node.test, scope));
                    captureStep(node.line, `if check -> ${cond ? 'True' : 'False'}`, cond ? 'if condition evaluated to True — entering if block.' : 'if condition evaluated to False — checking elif/else branches.', 'condition', cond);
                    if (cond)
                        return execSuite(node.body, scope);
                    for (const el of node.elifs) {
                        const ec = pyTruthy(evalExpr(el.test, scope));
                        captureStep(el.line, `elif check -> ${ec ? 'True' : 'False'}`, ec ? 'elif condition is True — entering this branch.' : 'elif condition is False — skipping.', 'condition', ec);
                        if (ec)
                            return execSuite(el.body, scope);
                    }
                    return node.orelse.length ? execSuite(node.orelse, scope) : null;
                }
                case 'While': {
                    let broke = false;
                    while (true) {
                        const cond = pyTruthy(evalExpr(node.test, scope));
                        captureStep(node.line, `while check -> ${cond ? 'True' : 'False'}`, cond ? 'while condition is True — entering loop body.' : 'while condition became False — terminating loop.', 'condition', cond);
                        if (!cond)
                            break;
                        const sig = execSuite(node.body, scope);
                        if (sig?.signal === PY_BREAK) {
                            broke = true;
                            break;
                        }
                        if (sig?.signal === PY_RETURN)
                            return sig;
                    }
                    if (!broke && node.orelse.length)
                        return execSuite(node.orelse, scope);
                    return null;
                }
                case 'For': {
                    const items = toPyArray(evalExpr(node.iter, scope));
                    let broke = false;
                    for (const item of items) {
                        bindTarget(node.target, item, scope);
                        captureStep(node.line, `for item = ${formatPyValue(item)}`, `Fetching next value (${formatPyValue(item)}) from iterable and running loop body.`, 'assign');
                        const sig = execSuite(node.body, scope);
                        if (sig?.signal === PY_BREAK) {
                            broke = true;
                            break;
                        }
                        if (sig?.signal === PY_RETURN)
                            return sig;
                    }
                    if (!broke && node.orelse.length)
                        return execSuite(node.orelse, scope);
                    return null;
                }
                case 'Try': {
                    let pending = null;
                    try {
                        const r = execSuite(node.body, scope);
                        if (r?.signal)
                            pending = r;
                    }
                    catch (err) {
                        if (isInputRequestError(err))
                            throw err;
                        if (node.handlerBody) {
                            if (node.handlerVar)
                                scope.vars.set(String(node.handlerVar), err);
                            captureStep(Number(node.handlerLine) || node.line, 'except caught error', 'Exception occurred in try block — executing except handler.', 'other');
                            const cr = execSuite(node.handlerBody, scope);
                            if (cr?.signal)
                                pending = cr;
                        }
                        else
                            throw err;
                    }
                    finally {
                        if (node.finalizer) {
                            const fr = execSuite(node.finalizer, scope);
                            if (fr?.signal)
                                pending = fr;
                        }
                    }
                    return pending;
                }
                case 'Raise': {
                    const err = node.expr ? evalExpr(node.expr, scope) : new Error('RuntimeError');
                    captureStep(node.line, `raise ${formatPyValue(err)}`, 'Raising exception to enclosing try/except handler.', 'other');
                    throw err;
                }
                case 'Return': {
                    const val = node.value ? evalExpr(node.value, scope) : null;
                    captureStep(node.line, `return ${formatPyValue(val)}`, `Returning ${formatPyValue(val)} to caller and popping stack frame.`, 'return');
                    return { signal: PY_RETURN, value: val };
                }
                case 'Break':
                    captureStep(node.line, 'break', 'Exiting loop immediately via break.', 'other');
                    return { signal: PY_BREAK };
                case 'Continue':
                    captureStep(node.line, 'continue', 'Skipping rest of loop body and continuing to next iteration.', 'other');
                    return { signal: PY_CONTINUE };
                default: throw new Error(`Unsupported Python statement: ${node.type}`);
            }
        }
        finally {
            activeScope = prev;
        }
    }
    try {
        execSuite(ast, globalScope);
        if (executionHistory.length === 0)
            captureStep(1, 'Program completed', 'Script finished cleanly.', 'other');
        return { ok: true, steps: executionHistory };
    }
    catch (err) {
        if (isInputRequestError(err))
            return { ok: false, needsInput: true, inputPrompt: err.prompt, steps: executionHistory };
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false, error: msg, diagnostic: buildErrorDiagnostic(msg, lastExecLine, 'python'), steps: executionHistory };
    }
}
