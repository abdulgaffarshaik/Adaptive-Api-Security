import oracledb from "oracledb";
import { getConnection } from "../config/db.js";
import { getClientIp } from "../logging/logger.js";
import { logSecurityEvent } from "../services/securityEventService.js";

export const listRecords = async (req, res) => {
  let connection;
  try {
    const isAdmin = String(req.user.role).toUpperCase() === "ADMIN";
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const category = typeof req.query.category === "string" ? req.query.category.trim().toUpperCase() : "";

    connection = await getConnection();
    const binds = {};
    const conditions = [];

    if (!isAdmin) {
      conditions.push("r.OWNER_USER_ID = :userId");
      binds.userId = req.user.userId;
    }
    if (search) {
      conditions.push("(LOWER(r.TITLE) LIKE :search OR LOWER(r.CONTENT) LIKE :search)");
      binds.search = `%${search}%`;
    }
    if (category && category !== "ALL") {
      conditions.push("UPPER(r.CATEGORY) = :category");
      binds.category = category;
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const result = await connection.execute(
      `SELECT r.RECORD_ID, r.OWNER_USER_ID, u.USERNAME, r.TITLE, r.CATEGORY,
              r.CONTENT, r.SENSITIVITY, r.CREATED_AT, r.UPDATED_AT
       FROM API_RECORDS r
       JOIN APP_USERS u ON u.USER_ID = r.OWNER_USER_ID
       ${whereClause}
       ORDER BY r.UPDATED_AT DESC`,
      binds
    );

    const records = result.rows.map((r) => ({
      recordId: r[0],
      ownerUserId: r[1],
      ownerUsername: r[2],
      title: r[3],
      category: r[4],
      content: r[5],
      sensitivity: r[6],
      createdAt: r[7],
      updatedAt: r[8],
    }));

    return res.status(200).json({ success: true, records });
  } catch (err) {
    console.error("List records error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to fetch records." });
  } finally {
    if (connection) await connection.close();
  }
};

export const getRecordById = async (req, res) => {
  let connection;
  try {
    const recordId = Number(req.params.recordId);
    if (!Number.isSafeInteger(recordId) || recordId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid record ID." });
    }

    connection = await getConnection();
    const result = await connection.execute(
      `SELECT RECORD_ID, OWNER_USER_ID, TITLE, CATEGORY, CONTENT, SENSITIVITY, CREATED_AT, UPDATED_AT
       FROM API_RECORDS WHERE RECORD_ID = :recordId`,
      { recordId }
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Record not found." });
    }

    const [id, ownerUserId, title, category, content, sensitivity, createdAt, updatedAt] =
      result.rows[0];

    const isAdmin = String(req.user.role).toUpperCase() === "ADMIN";
    if (!isAdmin && Number(ownerUserId) !== Number(req.user.userId)) {
      await logSecurityEvent({
        userId: req.user.userId,
        eventType: "BOLA_ATTEMPT",
        severity: "HIGH",
        requestMethod: req.method,
        requestPath: req.originalUrl,
        sourceIp: getClientIp(req),
        description: `User ${req.user.username} attempted unauthorized read of record #${recordId} owned by user #${ownerUserId}.`,
      });
      return res.status(403).json({
        success: false,
        code: "BOLA_BLOCKED",
        message: "You are not authorized to access this record.",
      });
    }

    return res.status(200).json({
      success: true,
      record: { recordId: id, ownerUserId, title, category, content, sensitivity, createdAt, updatedAt },
    });
  } catch (err) {
    console.error("Get record error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to load record." });
  } finally {
    if (connection) await connection.close();
  }
};

export const createRecord = async (req, res) => {
  let connection;
  try {
    const { title, category = "GENERAL", content, sensitivity = "INTERNAL" } = req.body;
    if (typeof title !== "string" || typeof content !== "string" || !title.trim() || !content.trim()) {
      return res.status(400).json({ success: false, message: "Title and content are required." });
    }

    const allowedSens = ["PUBLIC", "INTERNAL", "CONFIDENTIAL"];
    const normSens = allowedSens.includes(String(sensitivity).toUpperCase())
      ? String(sensitivity).toUpperCase()
      : "INTERNAL";

    connection = await getConnection();
    const result = await connection.execute(
      `INSERT INTO API_RECORDS (OWNER_USER_ID, TITLE, CATEGORY, CONTENT, SENSITIVITY)
       VALUES (:ownerUserId, :title, :category, :content, :sensitivity)
       RETURNING RECORD_ID INTO :recordId`,
      {
        ownerUserId: req.user.userId,
        title: title.trim(),
        category: String(category).trim().toUpperCase().slice(0, 60) || "GENERAL",
        content: content.trim(),
        sensitivity: normSens,
        recordId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
      },
      { autoCommit: true }
    );

    return res.status(201).json({
      success: true,
      message: "Record created.",
      recordId: result.outBinds.recordId[0],
    });
  } catch (err) {
    console.error("Create record error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to create record." });
  } finally {
    if (connection) await connection.close();
  }
};

export const deleteRecord = async (req, res) => {
  let connection;
  try {
    const recordId = Number(req.params.recordId);
    if (!Number.isSafeInteger(recordId) || recordId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid record ID." });
    }

    connection = await getConnection();
    const check = await connection.execute(
      `SELECT OWNER_USER_ID FROM API_RECORDS WHERE RECORD_ID = :recordId`,
      { recordId }
    );
    if (check.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Record not found." });
    }

    const ownerUserId = check.rows[0][0];
    const isAdmin = String(req.user.role).toUpperCase() === "ADMIN";
    if (!isAdmin && Number(ownerUserId) !== Number(req.user.userId)) {
      await logSecurityEvent({
        userId: req.user.userId,
        eventType: "BOLA_ATTEMPT",
        severity: "HIGH",
        requestMethod: req.method,
        requestPath: req.originalUrl,
        sourceIp: getClientIp(req),
        description: `User ${req.user.username} attempted unauthorized DELETE on record #${recordId} owned by user #${ownerUserId}.`,
      });
      return res.status(403).json({
        success: false,
        code: "BOLA_BLOCKED",
        message: "You are not authorized to delete this record.",
      });
    }

    await connection.execute(
      `DELETE FROM API_RECORDS WHERE RECORD_ID = :recordId`,
      { recordId },
      { autoCommit: true }
    );
    return res.status(200).json({ success: true, message: "Record deleted." });
  } catch (err) {
    console.error("Delete record error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to delete record." });
  } finally {
    if (connection) await connection.close();
  }
};
