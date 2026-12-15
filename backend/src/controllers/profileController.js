import { getConnection } from "../config/db.js";
import { getClientIp } from "../logging/logger.js";
import { logSecurityEvent } from "../services/securityEventService.js";

export const getProfile = async (req, res) => {
  let connection;

  try {
    const requestedUserId = Number(req.params.userId);
    const authenticatedUserId = Number(req.user.userId);

    if (!Number.isSafeInteger(requestedUserId) || requestedUserId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID.",
      });
    }

    const isAdmin = String(req.user.role).toUpperCase() === "ADMIN";

    if (!isAdmin && requestedUserId !== authenticatedUserId) {
      await logSecurityEvent({
        userId: authenticatedUserId,
        eventType: "BOLA_ATTEMPT",
        severity: "HIGH",
        requestMethod: req.method,
        requestPath: req.originalUrl,
        sourceIp: getClientIp(req),
        description: `User ${req.user.username} (ID ${authenticatedUserId}) attempted unauthorized access to profile ID ${requestedUserId}.`,
      });

      return res.status(403).json({
        success: false,
        code: "BOLA_BLOCKED",
        message: "You are not authorized to access this profile.",
      });
    }

    connection = await getConnection();

    const result = await connection.execute(
      `SELECT PROFILE_ID, USER_ID, FULL_NAME, BIO, CREATED_AT
       FROM USER_PROFILES
       WHERE USER_ID = :userId`,
      { userId: requestedUserId }
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Profile not found.",
      });
    }

    const [profileId, userId, fullName, bio, createdAt] = result.rows[0];

    return res.status(200).json({
      success: true,
      profile: {
        profileId,
        userId,
        fullName,
        bio,
        createdAt,
      },
    });
  } catch (error) {
    console.error("Get profile error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch profile.",
    });
  } finally {
    if (connection) {
      await connection.close();
    }
  }
};

export const updateProfile = async (req, res) => {
  let connection;
  try {
    const requestedUserId = Number(req.params.userId);
    const authenticatedUserId = Number(req.user.userId);

    if (!Number.isSafeInteger(requestedUserId) || requestedUserId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid user ID." });
    }

    const isAdmin = String(req.user.role).toUpperCase() === "ADMIN";
    if (!isAdmin && requestedUserId !== authenticatedUserId) {
      await logSecurityEvent({
        userId: authenticatedUserId,
        eventType: "BOLA_ATTEMPT",
        severity: "HIGH",
        requestMethod: req.method,
        requestPath: req.originalUrl,
        sourceIp: getClientIp(req),
        description: `User ${req.user.username} attempted unauthorized UPDATE on profile ID ${requestedUserId}.`,
      });
      return res.status(403).json({
        success: false,
        code: "BOLA_BLOCKED",
        message: "You are not authorized to modify this profile.",
      });
    }

    const { fullName, bio } = req.body;
    if (typeof fullName !== "string" || !fullName.trim()) {
      return res.status(400).json({ success: false, message: "Full name is required." });
    }

    connection = await getConnection();
    await connection.execute(
      `UPDATE USER_PROFILES
       SET FULL_NAME = :fullName, BIO = :bio
       WHERE USER_ID = :userId`,
      {
        fullName: fullName.trim().slice(0, 120),
        bio: typeof bio === "string" ? bio.trim().slice(0, 500) : "",
        userId: requestedUserId,
      },
      { autoCommit: true }
    );

    return res.status(200).json({ success: true, message: "Profile updated successfully." });
  } catch (error) {
    console.error("Update profile error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to update profile." });
  } finally {
    if (connection) await connection.close();
  }
};
