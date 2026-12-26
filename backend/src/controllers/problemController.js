import oracledb from "oracledb";
import { getConnection } from "../config/db.js";
import { evaluateJavaScriptSolution, parseTestCases } from "../services/codeRunnerService.js";

export const listProblems = async (req, res) => {
  let connection;
  try {
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const difficulty =
      typeof req.query.difficulty === "string" ? req.query.difficulty.trim().toUpperCase() : "";

    connection = await getConnection();
    const binds = {};
    const conditions = [];

    if (search) {
      conditions.push("(LOWER(TITLE) LIKE :search OR LOWER(DESCRIPTION) LIKE :search)");
      binds.search = `%${search}%`;
    }
    if (difficulty && difficulty !== "ALL") {
      conditions.push("UPPER(DIFFICULTY) = :difficulty");
      binds.difficulty = difficulty;
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const result = await connection.execute(
      `SELECT PROBLEM_ID, SLUG, TITLE, DIFFICULTY, CATEGORY, DESCRIPTION, STARTER_CODE, TEST_CASES, CREATED_AT
       FROM CODING_PROBLEMS
       ${whereClause}
       ORDER BY PROBLEM_ID`,
      binds
    );

    const problems = result.rows.map((r) => ({
      problemId: r[0],
      slug: r[1],
      title: r[2],
      difficulty: r[3],
      category: r[4],
      description: r[5],
      starterCode: r[6],
      testCases: parseTestCases(r[7], r[1]),
      createdAt: r[8],
    }));

    return res.status(200).json({ success: true, problems });
  } catch (err) {
    console.error("List problems error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to fetch coding problems." });
  } finally {
    if (connection) await connection.close();
  }
};

export const getProblemById = async (req, res) => {
  let connection;
  try {
    const problemId = Number(req.params.problemId);
    if (!Number.isSafeInteger(problemId) || problemId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid problem ID." });
    }

    connection = await getConnection();
    const result = await connection.execute(
      `SELECT PROBLEM_ID, SLUG, TITLE, DIFFICULTY, CATEGORY, DESCRIPTION, STARTER_CODE, CREATED_AT
       FROM CODING_PROBLEMS WHERE PROBLEM_ID = :problemId`,
      { problemId }
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Problem not found." });
    }

    const [id, slug, title, difficulty, category, description, starterCode, createdAt] =
      result.rows[0];
    return res.status(200).json({
      success: true,
      problem: { problemId: id, slug, title, difficulty, category, description, starterCode, createdAt },
    });
  } catch (err) {
    console.error("Get problem error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to load coding problem." });
  } finally {
    if (connection) await connection.close();
  }
};

export const createProblem = async (req, res) => {
  let connection;
  try {
    const {
      slug,
      title,
      difficulty = "EASY",
      category = "ALGORITHMS",
      description,
      starterCode = "function solve(input) {\n  // Write your solution here\n}",
      testCases = null,
    } = req.body;

    if (typeof title !== "string" || typeof description !== "string" || !title.trim() || !description.trim()) {
      return res.status(400).json({ success: false, message: "Title and description are required." });
    }

    const normDiff = ["EASY", "MEDIUM", "HARD"].includes(String(difficulty).toUpperCase())
      ? String(difficulty).toUpperCase()
      : "EASY";

    const finalSlug =
      typeof slug === "string" && slug.trim()
        ? slug.trim().toLowerCase()
        : title.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");

    const serializedCases =
      Array.isArray(testCases) && testCases.length > 0
        ? JSON.stringify(testCases)
        : typeof testCases === "string" && testCases.trim()
          ? testCases.trim()
          : null;

    connection = await getConnection();
    const result = await connection.execute(
      `INSERT INTO CODING_PROBLEMS (SLUG, TITLE, DIFFICULTY, CATEGORY, DESCRIPTION, STARTER_CODE, TEST_CASES)
       VALUES (:slug, :title, :difficulty, :category, :description, :starterCode, :testCases)
       RETURNING PROBLEM_ID INTO :problemId`,
      {
        slug: finalSlug,
        title: title.trim(),
        difficulty: normDiff,
        category: String(category).trim().toUpperCase().slice(0, 60) || "ALGORITHMS",
        description: description.trim(),
        starterCode: String(starterCode),
        testCases: serializedCases,
        problemId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
      },
      { autoCommit: true }
    );

    return res.status(201).json({
      success: true,
      message: "Coding problem created.",
      problemId: result.outBinds.problemId[0],
    });
  } catch (err) {
    if (err.errorNum === 1) {
      return res.status(409).json({ success: false, message: "Problem slug already exists." });
    }
    console.error("Create problem error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to create coding problem." });
  } finally {
    if (connection) await connection.close();
  }
};

export const runProblemCode = async (req, res) => {
  let connection;
  try {
    const problemId = Number(req.params.problemId);
    const { code, language = "javascript" } = req.body || {};

    if (!Number.isSafeInteger(problemId) || problemId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid problem ID." });
    }

    connection = await getConnection();
    const result = await connection.execute(
      `SELECT SLUG, TEST_CASES FROM CODING_PROBLEMS WHERE PROBLEM_ID = :problemId`,
      { problemId }
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Problem not found." });
    }

    const [slug, rawCases] = result.rows[0];
    const testCases = parseTestCases(rawCases, slug);
    const evaluation = evaluateJavaScriptSolution(code, testCases);

    return res.status(200).json({
      success: true,
      language,
      ...evaluation,
    });
  } catch (err) {
    console.error("Run code error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to execute code." });
  } finally {
    if (connection) await connection.close();
  }
};
