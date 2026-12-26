import vm from "node:vm";

const DEFAULT_CASES_BY_SLUG = {
  "two-sum": [
    { input: [[2, 7, 11, 15], 9], expected: [0, 1] },
    { input: [[3, 2, 4], 6], expected: [1, 2] },
    { input: [[3, 3], 6], expected: [0, 1] },
  ],
};

export const parseTestCases = (rawTestCases, slug = "") => {
  if (typeof rawTestCases === "string" && rawTestCases.trim()) {
    try {
      const parsed = JSON.parse(rawTestCases);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fall through
    }
  }
  return DEFAULT_CASES_BY_SLUG[String(slug).toLowerCase()] || [];
};

const deepEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export const evaluateJavaScriptSolution = (code, testCases = []) => {
  const startAll = performance.now();

  if (typeof code !== "string" || !code.trim()) {
    return {
      status: "WRONG_ANSWER",
      passedCount: 0,
      totalCount: testCases.length,
      runtimeMs: 0,
      error: "Solution code cannot be empty.",
      results: [],
    };
  }

  // Extract first declared function name (function foo(...) or const foo = (...))
  const fnMatch =
    code.match(/function\s+([A-Za-z_$][\w$]*)\s*\(/) ||
    code.match(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/);

  if (!fnMatch) {
    return {
      status: "RUNTIME_ERROR",
      passedCount: 0,
      totalCount: testCases.length,
      runtimeMs: 0,
      error: "Define a function (e.g., function twoSum(nums, target) { ... }) to evaluate.",
      results: [],
    };
  }

  const fnName = fnMatch[1];

  // If problem has no custom test cases yet, still validate syntax + execution
  if (testCases.length === 0) {
    try {
      const sandbox = {};
      vm.runInNewContext(`${code}\nif (typeof ${fnName} !== 'function') throw new Error('Function not found');`, sandbox, { timeout: 1000 });
      return {
        status: "ACCEPTED",
        passedCount: 1,
        totalCount: 1,
        runtimeMs: Math.max(1, Math.round(performance.now() - startAll)),
        results: [{ caseNumber: 1, passed: true, input: "Syntax & Function Check", expected: "Valid", actual: "Valid" }],
      };
    } catch (err) {
      return {
        status: "RUNTIME_ERROR",
        passedCount: 0,
        totalCount: 1,
        runtimeMs: Math.max(1, Math.round(performance.now() - startAll)),
        error: err.message,
        results: [],
      };
    }
  }

  const results = [];
  let passedCount = 0;

  for (let i = 0; i < testCases.length; i++) {
    const tc = testCases[i];
    const t0 = performance.now();
    try {
      const sandbox = { __args: tc.input };
      const script = `
        ${code}
        var __out = ${fnName}(...__args);
      `;
      vm.runInNewContext(script, sandbox, { timeout: 1000 });
      const actual = sandbox.__out;
      const passed = deepEqual(actual, tc.expected);
      if (passed) passedCount++;
      results.push({
        caseNumber: i + 1,
        passed,
        input: tc.input,
        expected: tc.expected,
        actual: actual === undefined ? null : actual,
        runtimeMs: Math.max(1, Math.round(performance.now() - t0)),
      });
    } catch (err) {
      results.push({
        caseNumber: i + 1,
        passed: false,
        input: tc.input,
        expected: tc.expected,
        actual: `Error: ${err.message}`,
        runtimeMs: Math.max(1, Math.round(performance.now() - t0)),
      });
    }
  }

  return {
    status: passedCount === testCases.length ? "ACCEPTED" : "WRONG_ANSWER",
    passedCount,
    totalCount: testCases.length,
    runtimeMs: Math.max(1, Math.round(performance.now() - startAll)),
    results,
  };
};
