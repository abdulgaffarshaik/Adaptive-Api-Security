import oracledb from "oracledb";
import { getConnection } from "../config/db.js";
import { getClientIp } from "../logging/logger.js";
import { evaluateJavaScriptSolution, parseTestCases } from "../services/codeRunnerService.js";
import { logSecurityEvent } from "../services/securityEventService.js";

const checkUsernameAccess = async (req, res, targetUsername) => {
  const isAdmin = String(req.user.role).toUpperCase() === "ADMIN";
  const isSelf =
    String(req.user.username).toLowerCase() === String(targetUsername).toLowerCase();

  if (isAdmin || isSelf) {
    return true;
  }

  // Only treat as BOLA if the target user actually exists in APP_USERS
  let targetUserId = null;
  let connection;
  try {
    connection = await getConnection();
    const targetRes = await connection.execute(
      `SELECT USER_ID FROM APP_USERS WHERE LOWER(USERNAME) = LOWER(:username)`,
      { username: targetUsername }
    );
    if (targetRes.rows.length > 0) {
      targetUserId = targetRes.rows[0][0];
    }
  } catch {
    // ignore lookup failure
  } finally {
    if (connection) await connection.close();
  }

  if (!targetUserId) {
    res.status(404).json({
      success: false,
      message: `Workspace user "${targetUsername}" not found.`,
    });
    return false;
  }

  await logSecurityEvent({
    userId: req.user.userId,
    targetUserId,
    eventType: "BOLA_ATTEMPT",
    severity: "HIGH",
    requestMethod: req.method,
    requestPath: req.originalUrl,
    sourceIp: getClientIp(req),
    description: `BOLA detected: User "${req.user.username}" tampered URL/path to access "/u/${targetUsername}".`,
  });

  res.status(403).json({
    success: false,
    code: "BOLA_BLOCKED",
    message: `Access denied. You are not authorized to access ${targetUsername}'s workspace.`,
  });
  return false;
};

export const getUserWorkspaceProfile = async (req, res) => {
  let connection;
  try {
    const targetUsername = req.params.username;
    const allowed = await checkUsernameAccess(req, res, targetUsername);
    if (!allowed) return;

    connection = await getConnection();
    const result = await connection.execute(
      `SELECT u.USER_ID, u.USERNAME, u.EMAIL, u.ROLE, p.FULL_NAME, p.BIO, p.CREATED_AT
       FROM APP_USERS u
       LEFT JOIN USER_PROFILES p ON p.USER_ID = u.USER_ID
       WHERE LOWER(u.USERNAME) = LOWER(:username)`,
      { username: targetUsername }
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Workspace user not found." });
    }

    const [userId, username, email, role, fullName, bio, createdAt] = result.rows[0];
    return res.status(200).json({
      success: true,
      workspace: { userId, username, email, role, fullName, bio, createdAt },
    });
  } catch (err) {
    console.error("Workspace profile error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to fetch workspace profile." });
  } finally {
    if (connection) await connection.close();
  }
};

export const updateUserWorkspaceProfile = async (req, res) => {
  let connection;
  try {
    const targetUsername = req.params.username;
    const allowed = await checkUsernameAccess(req, res, targetUsername);
    if (!allowed) return;

    const { fullName, bio } = req.body;
    if (typeof fullName !== "string" || !fullName.trim()) {
      return res.status(400).json({ success: false, message: "Full name is required." });
    }

    connection = await getConnection();
    await connection.execute(
      `UPDATE USER_PROFILES
       SET FULL_NAME = :fullName, BIO = :bio
       WHERE USER_ID = (SELECT USER_ID FROM APP_USERS WHERE LOWER(USERNAME) = LOWER(:username))`,
      {
        fullName: fullName.trim().slice(0, 120),
        bio: typeof bio === "string" ? bio.trim().slice(0, 500) : "",
        username: targetUsername,
      },
      { autoCommit: true }
    );

    return res.status(200).json({ success: true, message: "Workspace profile updated." });
  } catch (err) {
    console.error("Workspace update error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to update workspace profile." });
  } finally {
    if (connection) await connection.close();
  }
};

export const listUserSubmissions = async (req, res) => {
  let connection;
  try {
    const targetUsername = req.params.username;
    const allowed = await checkUsernameAccess(req, res, targetUsername);
    if (!allowed) return;

    connection = await getConnection();
    const result = await connection.execute(
      `SELECT s.SUBMISSION_ID, s.USER_ID, s.PROBLEM_ID, p.TITLE, s.LANGUAGE,
              s.CODE, s.STATUS, s.NOTES, s.CREATED_AT
       FROM CODE_SUBMISSIONS s
       JOIN APP_USERS u ON u.USER_ID = s.USER_ID
       LEFT JOIN CODING_PROBLEMS p ON p.PROBLEM_ID = s.PROBLEM_ID
       WHERE LOWER(u.USERNAME) = LOWER(:username)
       ORDER BY s.CREATED_AT DESC`,
      { username: targetUsername }
    );

    const submissions = result.rows.map((r) => ({
      submissionId: r[0],
      userId: r[1],
      problemId: r[2],
      problemTitle: r[3],
      language: r[4],
      code: r[5],
      status: r[6],
      notes: r[7],
      createdAt: r[8],
    }));

    return res.status(200).json({ success: true, submissions });
  } catch (err) {
    console.error("List submissions error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to fetch submissions." });
  } finally {
    if (connection) await connection.close();
  }
};

export const createUserSubmission = async (req, res) => {
  let connection;
  try {
    const targetUsername = req.params.username;
    const allowed = await checkUsernameAccess(req, res, targetUsername);
    if (!allowed) return;

    const { problemId, language = "javascript", code, notes = "" } = req.body;
    if (!problemId || typeof code !== "string" || !code.trim()) {
      return res.status(400).json({ success: false, message: "problemId and code are required." });
    }

    connection = await getConnection();
    const probRes = await connection.execute(
      `SELECT SLUG, TEST_CASES FROM CODING_PROBLEMS WHERE PROBLEM_ID = :problemId`,
      { problemId: Number(problemId) }
    );
    if (probRes.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Problem ID not found. Create a coding problem first via POST /api/problems.",
      });
    }

    const [slug, rawCases] = probRes.rows[0];
    const testCases = parseTestCases(rawCases, slug);
    const evaluation = evaluateJavaScriptSolution(code, testCases);
    const dbStatus = evaluation.status === "ACCEPTED" ? "ACCEPTED" : "WRONG_ANSWER";

    const userRes = await connection.execute(
      `SELECT USER_ID FROM APP_USERS WHERE LOWER(USERNAME) = LOWER(:username)`,
      { username: targetUsername }
    );
    if (userRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "User not found." });
    }
    const ownerUserId = userRes.rows[0][0];

    const result = await connection.execute(
      `INSERT INTO CODE_SUBMISSIONS (USER_ID, PROBLEM_ID, LANGUAGE, CODE, STATUS, NOTES)
       VALUES (:userId, :problemId, :language, :code, :status, :notes)
       RETURNING SUBMISSION_ID INTO :submissionId`,
      {
        userId: ownerUserId,
        problemId: Number(problemId),
        language: String(language).trim().toLowerCase().slice(0, 30),
        code: code.trim(),
        status: dbStatus,
        notes: typeof notes === "string" ? notes.trim().slice(0, 500) : "",
        submissionId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
      },
      { autoCommit: true }
    );

    return res.status(201).json({
      success: true,
      message:
        evaluation.status === "ACCEPTED"
          ? `Accepted! Passed ${evaluation.passedCount}/${evaluation.totalCount} test cases.`
          : `${evaluation.status}: Passed ${evaluation.passedCount}/${evaluation.totalCount} test cases.`,
      submissionId: result.outBinds.submissionId[0],
      evaluation,
    });
  } catch (err) {
    if (err.errorNum === 2291) {
      return res.status(404).json({
        success: false,
        message: "Problem ID not found. Create a coding problem first via POST /api/problems.",
      });
    }
    console.error("Create submission error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to save submission." });
  } finally {
    if (connection) await connection.close();
  }
};

export const getSubmissionById = async (req, res) => {
  let connection;
  try {
    const submissionId = Number(req.params.submissionId);
    if (!Number.isSafeInteger(submissionId) || submissionId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid submission ID." });
    }

    connection = await getConnection();
    const result = await connection.execute(
      `SELECT SUBMISSION_ID, USER_ID, PROBLEM_ID, LANGUAGE, CODE, STATUS, NOTES, CREATED_AT
       FROM CODE_SUBMISSIONS WHERE SUBMISSION_ID = :submissionId`,
      { submissionId }
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Submission not found." });
    }

    const [id, ownerUserId, problemId, language, code, status, notes, createdAt] = result.rows[0];
    const isAdmin = String(req.user.role).toUpperCase() === "ADMIN";
    if (!isAdmin && Number(ownerUserId) !== Number(req.user.userId)) {
      await logSecurityEvent({
        userId: req.user.userId,
        targetUserId: ownerUserId,
        eventType: "BOLA_ATTEMPT",
        severity: "HIGH",
        requestMethod: req.method,
        requestPath: req.originalUrl,
        sourceIp: getClientIp(req),
        description: `BOLA detected: User "${req.user.username}" attempted to read submission #${submissionId} owned by user #${ownerUserId}.`,
      });
      return res.status(403).json({
        success: false,
        code: "BOLA_BLOCKED",
        message: "You are not authorized to view this submission.",
      });
    }

    return res.status(200).json({
      success: true,
      submission: { submissionId: id, userId: ownerUserId, problemId, language, code, status, notes, createdAt },
    });
  } catch (err) {
    console.error("Get submission error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to fetch submission." });
  } finally {
    if (connection) await connection.close();
  }
};
