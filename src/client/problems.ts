import { tracePythonExecution } from './tracer-py.js';
import { traceTypeScriptExecution } from './tracer-ts.js';
import { ProgressEvent, SupportedLanguage, TraceResult, TraceStep } from './types.js';

export type ChartPeriod = 'daily' | 'weekly' | 'monthly';

export interface CurrentCodeChallenge {
  id: string;
  title: string;
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  targetStepIndex: number;
}

export interface TopicProblem {
  id: string;
  topic: string;
  title: string;
  difficulty: 'Easy' | 'Medium';
  prompt: string;
  example: string;
  fnNamePy: string;
  fnNameTs: string;
  starterPy: string;
  starterTs: string;
  tests: { argsPy: string; argsTs: string; expected: string }[];
}

export const PROBLEM_TOPICS = [
  'Arrays & Two Pointers',
  'Sorting & Searching',
  'Recursion & DP',
  'Strings & Conditionals',
  'Stacks & HashMaps',
] as const;

export const TOPIC_PROBLEMS: TopicProblem[] = [
  {
    id: 'arr-two-sum-sorted',
    topic: 'Arrays & Two Pointers',
    title: 'Two Sum in Sorted Array',
    difficulty: 'Easy',
    prompt: 'Given a sorted array `nums` and `target`, return the 0-based indices `[i, j]` of two numbers that add up to `target` (or `[-1, -1]`).',
    example: 'nums = [2, 7, 11, 15], target = 9 -> [0, 1]',
    fnNamePy: 'two_sum_sorted',
    fnNameTs: 'twoSumSorted',
    starterPy: `def two_sum_sorted(nums, target):\n    left, right = 0, len(nums) - 1\n    while left < right:\n        total = nums[left] + nums[right]\n        if total == target:\n            return [left, right]\n        elif total < target:\n            left += 1\n        else:\n            right -= 1\n    return [-1, -1]\n\nprint(two_sum_sorted([2, 7, 11, 15], 9))`,
    starterTs: `function twoSumSorted(nums: number[], target: number): number[] {\n  let left: number = 0;\n  let right: number = nums.length - 1;\n  while (left < right) {\n    const total: number = nums[left] + nums[right];\n    if (total === target) return [left, right];\n    else if (total < target) left++;\n    else right--;\n  }\n  return [-1, -1];\n}\n\nconsole.log(twoSumSorted([2, 7, 11, 15], 9));`,
    tests: [
      { argsPy: '[2, 7, 11, 15], 9', argsTs: '[2, 7, 11, 15], 9', expected: '[0, 1]' },
      { argsPy: '[1, 3, 4, 8, 12], 11', argsTs: '[1, 3, 4, 8, 12], 11', expected: '[1, 3]' },
    ],
  },
  {
    id: 'arr-max-subarray',
    topic: 'Arrays & Two Pointers',
    title: 'Maximum Subarray Sum (Kadane)',
    difficulty: 'Medium',
    prompt: 'Return the largest sum of any contiguous subarray in `nums`.',
    example: 'nums = [-2, 1, -3, 4, -1, 2, 1, -5, 4] -> 6',
    fnNamePy: 'max_subarray',
    fnNameTs: 'maxSubarray',
    starterPy: `def max_subarray(nums):\n    best = nums[0]\n    curr = nums[0]\n    for x in nums[1:]:\n        curr = max(x, curr + x)\n        best = max(best, curr)\n    return best\n\nprint(max_subarray([-2, 1, -3, 4, -1, 2, 1, -5, 4]))`,
    starterTs: `function maxSubarray(nums: number[]): number {\n  let best: number = nums[0];\n  let curr: number = nums[0];\n  for (let i = 1; i < nums.length; i++) {\n    curr = Math.max(nums[i], curr + nums[i]);\n    best = Math.max(best, curr);\n  }\n  return best;\n}\n\nconsole.log(maxSubarray([-2, 1, -3, 4, -1, 2, 1, -5, 4]));`,
    tests: [
      { argsPy: '[-2, 1, -3, 4, -1, 2, 1, -5, 4]', argsTs: '[-2, 1, -3, 4, -1, 2, 1, -5, 4]', expected: '6' },
      { argsPy: '[5, 4, -1, 7, 8]', argsTs: '[5, 4, -1, 7, 8]', expected: '23' },
    ],
  },
  {
    id: 'search-binary',
    topic: 'Sorting & Searching',
    title: 'Binary Search Target Index',
    difficulty: 'Easy',
    prompt: 'Return the index of `target` in sorted array `nums`, or `-1` if not found.',
    example: 'nums = [4, 11, 18, 25, 33, 42], target = 33 -> 4',
    fnNamePy: 'binary_search',
    fnNameTs: 'binarySearch',
    starterPy: `def binary_search(nums, target):\n    low, high = 0, len(nums) - 1\n    while low <= high:\n        mid = (low + high) // 2\n        if nums[mid] == target:\n            return mid\n        elif nums[mid] < target:\n            low = mid + 1\n        else:\n            high = mid - 1\n    return -1\n\nprint(binary_search([4, 11, 18, 25, 33, 42], 33))`,
    starterTs: `function binarySearch(nums: number[], target: number): number {\n  let low: number = 0;\n  let high: number = nums.length - 1;\n  while (low <= high) {\n    const mid: number = Math.floor((low + high) / 2);\n    if (nums[mid] === target) return mid;\n    else if (nums[mid] < target) low = mid + 1;\n    else high = mid - 1;\n  }\n  return -1;\n}\n\nconsole.log(binarySearch([4, 11, 18, 25, 33, 42], 33));`,
    tests: [
      { argsPy: '[4, 11, 18, 25, 33, 42], 33', argsTs: '[4, 11, 18, 25, 33, 42], 33', expected: '4' },
      { argsPy: '[1, 3, 5, 7], 6', argsTs: '[1, 3, 5, 7], 6', expected: '-1' },
    ],
  },
  {
    id: 'dp-climb-stairs',
    topic: 'Recursion & DP',
    title: 'Climbing Stairs (DP)',
    difficulty: 'Easy',
    prompt: 'You can climb 1 or 2 steps at a time. Return the number of distinct ways to reach step `n`.',
    example: 'n = 5 -> 8',
    fnNamePy: 'climb_stairs',
    fnNameTs: 'climbStairs',
    starterPy: `def climb_stairs(n):\n    if n <= 2:\n        return n\n    a, b = 1, 2\n    for _ in range(3, n + 1):\n        a, b = b, a + b\n    return b\n\nprint(climb_stairs(5))`,
    starterTs: `function climbStairs(n: number): number {\n  if (n <= 2) return n;\n  let a: number = 1;\n  let b: number = 2;\n  for (let i = 3; i <= n; i++) {\n    const next = a + b;\n    a = b;\n    b = next;\n  }\n  return b;\n}\n\nconsole.log(climbStairs(5));`,
    tests: [
      { argsPy: '5', argsTs: '5', expected: '8' },
      { argsPy: '6', argsTs: '6', expected: '13' },
    ],
  },
  {
    id: 'str-palindrome',
    topic: 'Strings & Conditionals',
    title: 'Palindrome Check',
    difficulty: 'Easy',
    prompt: 'Return `True`/`true` if string `s` reads the same forwards and backwards (case-insensitive), else `False`/`false`.',
    example: 's = "RaceCar" -> True / true',
    fnNamePy: 'is_palindrome',
    fnNameTs: 'isPalindrome',
    starterPy: `def is_palindrome(s):\n    clean = s.lower()\n    left, right = 0, len(clean) - 1\n    while left < right:\n        if clean[left] != clean[right]:\n            return False\n        left += 1\n        right -= 1\n    return True\n\nprint(is_palindrome("RaceCar"))`,
    starterTs: `function isPalindrome(s: string): boolean {\n  const clean: string = s.toLowerCase();\n  let left: number = 0;\n  let right: number = clean.length - 1;\n  while (left < right) {\n    if (clean[left] !== clean[right]) return false;\n    left++;\n    right--;\n  }\n  return true;\n}\n\nconsole.log(isPalindrome("RaceCar"));`,
    tests: [
      { argsPy: '"RaceCar"', argsTs: '"RaceCar"', expected: 'true' },
      { argsPy: '"hello"', argsTs: '"hello"', expected: 'false' },
    ],
  },
  {
    id: 'stack-valid-parens',
    topic: 'Stacks & HashMaps',
    title: 'Valid Parentheses',
    difficulty: 'Medium',
    prompt: 'Given string `s` containing `()[]{}`, return `True`/`true` if brackets are properly closed in order.',
    example: 's = "([{}])" -> True / true',
    fnNamePy: 'is_valid_parens',
    fnNameTs: 'isValidParens',
    starterPy: `def is_valid_parens(s):\n    pairs = {")": "(", "]": "[", "}": "{"}\n    stack = []\n    for ch in s:\n        if ch in pairs:\n            if not stack or stack.pop() != pairs[ch]:\n                return False\n        else:\n            stack.append(ch)\n    return len(stack) == 0\n\nprint(is_valid_parens("([{}])"))`,
    starterTs: `function isValidParens(s: string): boolean {\n  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };\n  const stack: string[] = [];\n  for (const ch of s.split("")) {\n    if (pairs[ch]) {\n      if (stack.length === 0 || stack.pop() !== pairs[ch]) return false;\n    } else {\n      stack.push(ch);\n    }\n  }\n  return stack.length === 0;\n}\n\nconsole.log(isValidParens("([{}])"));`,
    tests: [
      { argsPy: '"([{}])"', argsTs: '"([{}])"', expected: 'true' },
      { argsPy: '"([)]"', argsTs: '"([)]"', expected: 'false' },
    ],
  },
];

export function generateChallengeFromSteps(steps: TraceStep[], currIdx: number, lang: SupportedLanguage): CurrentCodeChallenge | null {
  if (steps.length < 2) return null;
  const targetIdx = Math.min(currIdx + 1, steps.length - 1);
  const curr = steps[Math.max(0, targetIdx - 1)];
  const next = steps[targetIdx];

  const prevMap = new Map(curr.variables.map((v) => [v.name, v.display]));
  const changed = next.variables.find((v) => v.changed && prevMap.get(v.name) !== v.display);
  if (changed) {
    const opts = new Set<string>([changed.display]);
    if (changed.numericValue !== null) {
      [changed.numericValue + 1, changed.numericValue - 1, changed.numericValue + 2, 0].forEach((n) => {
        if (opts.size < 4) opts.add(String(n));
      });
    } else if (['true', 'false', 'True', 'False'].includes(changed.display)) {
      opts.add(lang === 'python' ? (changed.display === 'True' ? 'False' : 'True') : (changed.display === 'true' ? 'false' : 'true'));
      opts.add(lang === 'python' ? 'None' : 'null');
    } else {
      const prev = prevMap.get(changed.name);
      if (prev) opts.add(prev);
      for (const fb of ['0', '-1', '[]', lang === 'python' ? 'None' : 'null']) if (opts.size < 4) opts.add(fb);
    }
    return {
      id: `current-var-${targetIdx}-${changed.name}`,
      title: 'Predict Next Variable State (From Current Code)',
      question: `After executing Line ${next.line}, what will \`${changed.name}\` hold?`,
      options: Array.from(opts).slice(0, 4).sort(() => Math.random() - 0.5),
      correctAnswer: changed.display,
      explanation: `Line ${next.line}: ${next.reason}`,
      targetStepIndex: targetIdx,
    };
  }

  if (next.kind === 'condition' && typeof next.conditionResult === 'boolean') {
    const trueStr = lang === 'python' ? 'True' : 'true';
    const falseStr = lang === 'python' ? 'False' : 'false';
    return {
      id: `current-cond-${targetIdx}`,
      title: 'Predict Branch Decision (From Current Code)',
      question: `What will the condition on Line ${next.line} evaluate to?`,
      options: [trueStr, falseStr],
      correctAnswer: next.conditionResult ? trueStr : falseStr,
      explanation: `Line ${next.line}: ${next.reason}`,
      targetStepIndex: targetIdx,
    };
  }

  const lineAns = `Line ${next.line}`;
  const opts = Array.from(new Set([lineAns, `Line ${next.line + 1}`, `Line ${Math.max(1, next.line - 1)}`, `Line ${next.line + 2}`])).sort(() => Math.random() - 0.5);
  return {
    id: `current-line-${targetIdx}`,
    title: 'Predict Next Execution Line (From Current Code)',
    question: `Which line executes next after Line ${curr.line}?`,
    options: opts,
    correctAnswer: lineAns,
    explanation: `Line ${next.line}: ${next.reason}`,
    targetStepIndex: targetIdx,
  };
}

function normalizeOutput(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function verifyTopicSolution(
  problem: TopicProblem,
  userCode: string,
  lang: SupportedLanguage
): { passed: boolean; summary: string; details: string[]; errorTrace?: TraceResult } {
  const details: string[] = [];
  let allPassed = true;

  for (let i = 0; i < problem.tests.length; i++) {
    const t = problem.tests[i];
    const harness =
      lang === 'python'
        ? `${userCode}\n\nprint(${problem.fnNamePy}(${t.argsPy}))`
        : `${userCode}\n\nconsole.log(${problem.fnNameTs}(${t.argsTs}));`;
    const res = lang === 'python' ? tracePythonExecution(harness) : traceTypeScriptExecution(harness);
    if (!res.ok) {
      return {
        passed: false,
        summary: `Test ${i + 1} failed with ${res.diagnostic?.category || 'Error'} on Line ${res.diagnostic?.line || '?'}: ${res.error || 'Error'}`,
        details: [res.diagnostic?.hint || 'Check your function name and syntax.'],
        errorTrace: res,
      };
    }
    const lastStep = res.steps[res.steps.length - 1];
    const actual = lastStep?.logs[lastStep.logs.length - 1] ?? '';
    const ok = normalizeOutput(actual) === normalizeOutput(t.expected);
    if (!ok) allPassed = false;
    details.push(`Test ${i + 1}: ${ok ? 'PASS' : 'FAIL'} — expected \`${t.expected}\`, got \`${actual || '(no output)'}\``);
  }

  return {
    passed: allPassed,
    summary: allPassed ? `All ${problem.tests.length} test cases passed!` : 'Some test cases failed — inspect outputs below.',
    details,
  };
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface ChartBucket {
  label: string;
  solved: number;
  total: number;
  rate: number;
}

export function buildPerformanceBuckets(events: ProgressEvent[], period: ChartPeriod): { buckets: ChartBucket[]; totalSolved: number; totalAttempts: number; overallRate: number } {
  const now = new Date();
  const buckets: ChartBucket[] = [];

  if (period === 'daily') {
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      const key = dateKey(d);
      const dayEvents = events.filter((e) => e.date === key);
      const solved = dayEvents.filter((e) => e.solved).length;
      const total = dayEvents.length;
      const label = offset === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' });
      buckets.push({ label, solved, total, rate: total ? Math.round((solved / total) * 100) : 0 });
    }
  } else if (period === 'weekly') {
    for (let w = 3; w >= 0; w--) {
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - w * 7);
      const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 6);
      const startKey = dateKey(start), endKey = dateKey(end);
      const wEvents = events.filter((e) => e.date >= startKey && e.date <= endKey);
      const solved = wEvents.filter((e) => e.solved).length;
      const total = wEvents.length;
      const label = w === 0 ? 'This Wk' : `W-${w}`;
      buckets.push({ label, solved, total, rate: total ? Math.round((solved / total) * 100) : 0 });
    }
  } else {
    for (let m = 5; m >= 0; m--) {
      const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const prefix = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const mEvents = events.filter((e) => e.date.startsWith(prefix));
      const solved = mEvents.filter((e) => e.solved).length;
      const total = mEvents.length;
      buckets.push({ label: d.toLocaleDateString('en-US', { month: 'short' }), solved, total, rate: total ? Math.round((solved / total) * 100) : 0 });
    }
  }

  const totalSolved = events.filter((e) => e.solved).length;
  const totalAttempts = events.length;
  const overallRate = totalAttempts ? Math.round((totalSolved / totalAttempts) * 100) : 0;
  return { buckets, totalSolved, totalAttempts, overallRate };
}

export function renderPerformanceChart(canvas: HTMLCanvasElement, events: ProgressEvent[], period: ChartPeriod): { totalSolved: number; totalAttempts: number; overallRate: number } {
  const summary = buildPerformanceBuckets(events, period);
  const { buckets } = summary;
  const ctx = canvas.getContext('2d');
  if (!ctx) return summary;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const padL = 32, padR = 34, padT = 20, padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxSolved = Math.max(3, ...buckets.map((b) => b.solved));

  // Subtle horizontal gridlines
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.font = '600 10px Inter, sans-serif';
  ctx.fillStyle = '#94A3B8';
  for (let i = 0; i <= 2; i++) {
    const y = padT + (plotH * i) / 2;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(maxSolved * (1 - i / 2))), padL - 6, y + 3);
    ctx.textAlign = 'left';
    ctx.fillText(`${100 - i * 50}%`, w - padR + 5, y + 3);
  }

  const stepW = plotW / buckets.length;
  const barW = Math.min(34, stepW * 0.48);
  const linePts: { x: number; y: number; rate: number }[] = [];

  buckets.forEach((b, idx) => {
    const cx = padL + stepW * idx + stepW / 2;
    const barH = (b.solved / maxSolved) * plotH;
    const bx = cx - barW / 2;
    const by = padT + plotH - barH;

    ctx.fillStyle = b.solved > 0 ? '#10B981' : '#CBD5E1';
    ctx.beginPath();
    ctx.roundRect(bx, by, barW, Math.max(barH, 3), 4);
    ctx.fill();

    if (b.solved > 0) {
      ctx.fillStyle = '#065F46';
      ctx.font = '700 10px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(String(b.solved), cx, by - 4);
    }

    ctx.fillStyle = '#475569';
    ctx.font = '600 10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(b.label, cx, h - 8);

    linePts.push({ x: cx, y: padT + plotH - (b.rate / 100) * plotH, rate: b.rate });
  });

  // Performance rate % trend line
  ctx.strokeStyle = '#0284C7';
  ctx.lineWidth = 2;
  ctx.beginPath();
  linePts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.stroke();

  linePts.forEach((p) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0284C7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  return summary;
}
