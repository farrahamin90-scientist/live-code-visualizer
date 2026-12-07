import { ErrorDiagnostic } from './types.js';

export function isInputRequestError(err: unknown): err is { __needsInput: true; prompt: string } {
  return Boolean(err && typeof err === 'object' && (err as { __needsInput?: boolean }).__needsInput);
}

export function buildErrorDiagnostic(rawMessage: string, line: number, lang: 'python' | 'typescript'): ErrorDiagnostic {
  const clean = rawMessage.replace(/\s*\(\d+:\d+\)$/, '').trim();
  let category = 'RuntimeError';
  let hint = 'Check variable names, types, and loop bounds on this line.';

  if (/IndentationError/i.test(clean)) {
    category = 'IndentationError';
    hint = 'Python blocks after `:` must use consistent indentation (4 spaces recommended).';
  } else if (/SyntaxError|Unexpected token|expected/i.test(clean)) {
    category = 'SyntaxError';
    hint =
      lang === 'python'
        ? 'Check for missing `:`, unmatched `()`/`[]`/`{}`, or invalid keyword placement on this line.'
        : 'Check for missing `;`, `)`, `}`, unmatched brackets, or invalid TypeScript syntax on this line.';
  } else if (/NameError|is not defined/i.test(clean)) {
    category = lang === 'python' ? 'NameError' : 'ReferenceError';
    hint = 'Make sure the variable or function is declared/defined before it is used, and check spelling/casing.';
  } else if (/IndexError|out of range/i.test(clean)) {
    category = 'IndexError';
    hint = 'List/array index exceeded valid bounds `[0 .. len - 1]`. Check loop limits (`< len` or `range(len)`).';
  } else if (/KeyError/i.test(clean)) {
    category = 'KeyError';
    hint = 'Dictionary/map key was not found. Use `.get(key, default)` or check `if key in dict` first.';
  } else if (/ZeroDivisionError|division by zero/i.test(clean)) {
    category = 'ZeroDivisionError';
    hint = 'Denominator evaluated to `0`. Add a guard (`if denom != 0`) before dividing.';
  } else if (/TypeError|not a function|not callable|not subscriptable|Cannot read properties/i.test(clean)) {
    category = 'TypeError';
    hint = 'Value type does not match the operation (e.g., `None`/`undefined` access, or wrong argument type).';
  } else if (/ValueError/i.test(clean)) {
    category = 'ValueError';
    hint = 'Argument value is invalid for this operation (e.g., converting non-numeric text with `int()`).';
  } else if (/RecursionError|call stack/i.test(clean)) {
    category = 'RecursionError';
    hint = 'Infinite recursion detected. Ensure your recursive function has a reachable base case.';
  } else if (/Execution limit/i.test(clean)) {
    category = 'InfiniteLoopWarning';
    hint = 'Loop exceeded 4,000 steps. Check that loop pointers/counters (`i`, `low`, `high`) move toward termination.';
  }

  return { line: Math.max(1, line || 1), category, message: clean, hint };
}
