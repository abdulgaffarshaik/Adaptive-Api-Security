import crypto from "crypto";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { getConnection } from "../config/db.js";
import { getClientIp } from "../logging/logger.js";
import { blockIpAddress, resetRateLimitForIp } from "../mitigation/rateLimiter.js";
import { resetIpBehaviorRisk } from "../security/behaviorEngine.js";
import { sendForgotPasswordEmail } from "../alerts/emailAlertService.js";
import { logSecurityEvent } from "../services/securityEventService.js";
import { isStrongPassword, PASSWORD_POLICY_MESSAGE } from "../utils/passwordValidator.js";

const resetOtpStore = new Map(); // email -> { code, expiresAt, userId, username }

const MAX_FAILED_ATTEMPTS = Number(process.env.MAX_FAILED_LOGIN_ATTEMPTS || 5);
const LOCK_DURATION_MINUTES = Number(process.env.ACCOUNT_LOCK_MINUTES || 15);

const signUserToken = ({ userId, username, role, tokenVersion }) => {
  return jwt.sign(
    { userId, username, role, tokenVersion },
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.JWT_EXPIRES_IN || "1h",
      issuer: "adaptive-api-security",
      audience: "adaptive-api-client",
    }
  );
};

export const loginUser = async (req, res) => {
  let connection;
  const sourceIp = getClientIp(req);

  try {
    const { email, password } = req.body;

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required.",
      });
    }

    if (!process.env.JWT_SECRET) {
      console.error("JWT_SECRET is missing from environment variables.");
      return res.status(500).json({
        success: false,
        message: "Authentication service is not configured.",
      });
    }

    connection = await getConnection();
    const normalizedEmail = email.trim().toLowerCase();

    const result = await connection.execute(
      `SELECT USER_ID, USERNAME, EMAIL, PASSWORD_HASH, ROLE, ACCOUNT_STATUS,
              FAILED_LOGIN_ATTEMPTS, LOCKED_UNTIL, TOKEN_VERSION, MUST_CHANGE_PASSWORD
       FROM APP_USERS
       WHERE EMAIL = :email`,
      { email: normalizedEmail }
    );

    if (result.rows.length === 0) {
      await logSecurityEvent({
        userId: null,
        eventType: "FAILED_LOGIN",
        severity: "LOW",
        requestMethod: req.method,
        requestPath: req.originalUrl,
        sourceIp,
        description: `Login failed for unknown email: ${normalizedEmail}`,
      });
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    const [
      userId,
      username,
      userEmail,
      passwordHash,
      role,
      accountStatus,
      failedAttempts,
      lockedUntil,
      tokenVersion,
      mustChangePassword,
    ] = result.rows[0];

    let effectiveStatus = String(accountStatus).toLowerCase();

    // Auto-unlock if temporary lock duration has expired
    if (effectiveStatus === "locked" && lockedUntil && new Date(lockedUntil) <= new Date()) {
      await connection.execute(
        `UPDATE APP_USERS
         SET ACCOUNT_STATUS = 'active', FAILED_LOGIN_ATTEMPTS = 0, LOCKED_UNTIL = NULL
         WHERE USER_ID = :userId`,
        { userId },
        { autoCommit: true }
      );
      effectiveStatus = "active";
    }

    if (effectiveStatus === "locked") {
      await logSecurityEvent({
        userId,
        eventType: "LOCKED_ACCOUNT_LOGIN_ATTEMPT",
        severity: "HIGH",
        requestMethod: req.method,
        requestPath: req.originalUrl,
        sourceIp,
        description: `Login attempt on locked account (${username})`,
      });
      return res.status(423).json({
        success: false,
        code: "ACCOUNT_LOCKED",
        message: "This account is temporarily locked due to suspicious login attempts.",
      });
    }

    if (effectiveStatus !== "active") {
      return res.status(403).json({
        success: false,
        message: "This account is not active.",
      });
    }

    const isPasswordValid = await bcrypt.compare(password, passwordHash);

    if (!isPasswordValid) {
      const nextAttempts = Number(failedAttempts || 0) + 1;
      if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
        await connection.execute(
          `UPDATE APP_USERS
           SET FAILED_LOGIN_ATTEMPTS = :attempts,
               ACCOUNT_STATUS = 'locked',
               LOCKED_UNTIL = CURRENT_TIMESTAMP + NUMTODSINTERVAL(:mins, 'MINUTE')
           WHERE USER_ID = :userId`,
          { attempts: nextAttempts, mins: LOCK_DURATION_MINUTES, userId },
          { autoCommit: true }
        );

        await blockIpAddress(
          sourceIp,
          `Brute-force attack detected (${nextAttempts} failed logins for ${username})`,
          LOCK_DURATION_MINUTES
        );

        await logSecurityEvent({
          userId,
          targetUserId: userId,
          eventType: "BRUTE_FORCE_DETECTED",
          severity: "CRITICAL",
          requestMethod: req.method,
          requestPath: req.originalUrl,
          sourceIp,
          description: `Account ${username} locked and IP ${sourceIp} blocked for ${LOCK_DURATION_MINUTES}m after ${nextAttempts} failed login attempts.`,
        });

        return res.status(423).json({
          success: false,
          code: "BRUTE_FORCE_LOCKED",
          message: `Account locked and IP blocked due to ${nextAttempts} failed login attempts.`,
        });
      }

      await connection.execute(
        `UPDATE APP_USERS SET FAILED_LOGIN_ATTEMPTS = :attempts WHERE USER_ID = :userId`,
        { attempts: nextAttempts, userId },
        { autoCommit: true }
      );

      await logSecurityEvent({
        userId,
        eventType: "FAILED_LOGIN",
        severity: nextAttempts >= 3 ? "MEDIUM" : "LOW",
        requestMethod: req.method,
        requestPath: req.originalUrl,
        sourceIp,
        description: `Invalid password attempt ${nextAttempts}/${MAX_FAILED_ATTEMPTS} for ${username}`,
      });

      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    // Successful login: reset failed attempts
    await connection.execute(
      `UPDATE APP_USERS
       SET FAILED_LOGIN_ATTEMPTS = 0, LOCKED_UNTIL = NULL
       WHERE USER_ID = :userId`,
      { userId },
      { autoCommit: true }
    );

    const token = signUserToken({
      userId,
      username,
      role,
      tokenVersion: Number(tokenVersion),
    });

    await logSecurityEvent({
      userId,
      eventType: "LOGIN_SUCCESS",
      severity: "LOW",
      requestMethod: req.method,
      requestPath: req.originalUrl,
      sourceIp,
      description: `User ${username} logged in successfully.`,
    });

    return res.status(200).json({
      success: true,
      message: "Login Successful.",
      token,
      mustChangePassword: Number(mustChangePassword) === 1,
      user: {
        userId,
        username,
        email: userEmail,
        role,
        mustChangePassword: Number(mustChangePassword) === 1,
      },
    });
  } catch (error) {
    console.error("Login error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Login failed due to a server error.",
    });
  } finally {
    if (connection) {
      await connection.close();
    }
  }
};

export const changePassword = async (req, res) => {
  let connection;
  const sourceIp = getClientIp(req);

  try {
    const { currentPassword, newPassword } = req.body;
    const userId = req.user.userId;

    if (
      typeof currentPassword !== "string" ||
      !isStrongPassword(newPassword)
    ) {
      return res.status(400).json({
        success: false,
        message: `Current password is required. ${PASSWORD_POLICY_MESSAGE}`,
      });
    }

    connection = await getConnection();
    const result = await connection.execute(
      `SELECT USERNAME, EMAIL, PASSWORD_HASH, ROLE, TOKEN_VERSION
       FROM APP_USERS WHERE USER_ID = :userId`,
      { userId }
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    const [username, email, passwordHash, role, tokenVersion] = result.rows[0];
    const validCurrent = await bcrypt.compare(currentPassword, passwordHash);

    if (!validCurrent) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect.",
      });
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    const nextTokenVersion = Number(tokenVersion) + 1;

    await connection.execute(
      `UPDATE APP_USERS
       SET PASSWORD_HASH = :newHash,
           MUST_CHANGE_PASSWORD = 0,
           TOKEN_VERSION = :nextTokenVersion
       WHERE USER_ID = :userId`,
      { newHash, nextTokenVersion, userId },
      { autoCommit: true }
    );

    await logSecurityEvent({
      userId,
      eventType: "PASSWORD_CHANGED",
      severity: "LOW",
      requestMethod: req.method,
      requestPath: req.originalUrl,
      sourceIp,
      description: `User ${username} changed their password and rotated session token.`,
    });

    const freshToken = signUserToken({
      userId,
      username,
      role,
      tokenVersion: nextTokenVersion,
    });

    return res.status(200).json({
      success: true,
      message: "Password updated successfully.",
      token: freshToken,
      user: {
        userId,
        username,
        email,
        role,
        mustChangePassword: false,
      },
    });
  } catch (error) {
    console.error("Change password error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Failed to update password.",
    });
  } finally {
    if (connection) await connection.close();
  }
};

export const forgotPassword = async (req, res) => {
  let connection;
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const newPassword = req.body?.newPassword;
    const confirmPassword = req.body?.confirmPassword;

    if (!email) {
      return res.status(400).json({ success: false, message: "Email is required." });
    }
    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({ success: false, message: PASSWORD_POLICY_MESSAGE });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ success: false, message: "New password and confirm password do not match." });
    }

    connection = await getConnection();
    const result = await connection.execute(
      `SELECT USER_ID, USERNAME, EMAIL FROM APP_USERS WHERE EMAIL = :email`,
      { email }
    );

    if (result.rows.length > 0) {
      const [userId, username, userEmail] = result.rows[0];
      const resetCode = String(crypto.randomInt(100000, 999999));
      const newHash = await bcrypt.hash(newPassword, 12);
      resetOtpStore.set(userEmail, {
        code: resetCode,
        newHash,
        expiresAt: Date.now() + 10 * 60_000,
        userId,
        username,
      });

      const mailRes = await sendForgotPasswordEmail({
        toEmail: userEmail,
        username,
        resetCode,
      });
      if (!mailRes.deliveredViaSmtp) {
        console.log(`[DEV OTP] 2FA Password reset code for ${userEmail}: ${resetCode}`);
      }
    }

    return res.status(200).json({
      success: true,
      message: "If that email is registered, a 6-digit verification code has been sent.",
    });
  } catch (err) {
    console.error("Forgot password error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to send verification code." });
  } finally {
    if (connection) await connection.close();
  }
};

export const resetPasswordWithOtp = async (req, res) => {
  let connection;
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const resetCode = typeof req.body?.resetCode === "string" ? req.body.resetCode.trim() : "";

    if (!email || !resetCode) {
      return res.status(400).json({ success: false, message: "Email and verification code are required." });
    }

    const entry = resetOtpStore.get(email);
    if (!entry || entry.code !== resetCode || Date.now() > entry.expiresAt) {
      return res.status(400).json({ success: false, message: "Invalid or expired verification code." });
    }

    connection = await getConnection();
    const statusRes = await connection.execute(
      `SELECT ACCOUNT_STATUS FROM APP_USERS WHERE USER_ID = :userId`,
      { userId: entry.userId }
    );
    const wasLocked =
      statusRes.rows.length > 0 &&
      String(statusRes.rows[0][0] || "").toLowerCase() === "locked";

    await connection.execute(
      `UPDATE APP_USERS
       SET PASSWORD_HASH = :newHash,
           MUST_CHANGE_PASSWORD = 0,
           ACCOUNT_STATUS = 'active',
           FAILED_LOGIN_ATTEMPTS = 0,
           LOCKED_UNTIL = NULL,
           TOKEN_VERSION = TOKEN_VERSION + 1
       WHERE USER_ID = :userId`,
      { newHash: entry.newHash, userId: entry.userId },
      { autoCommit: true }
    );
    const sourceIp = getClientIp(req);
    const reasonFilter = wasLocked
      ? `(LOWER(REASON) LIKE '%brute-force%' OR LOWER(REASON) LIKE '%brute_force%' OR LOWER(REASON) LIKE '%splunk alert%')`
      : `(LOWER(REASON) LIKE '%brute-force%' OR LOWER(REASON) LIKE '%brute_force%')`;
    const delRes = await connection.execute(
      `DELETE FROM BLOCKED_IPS WHERE IP_ADDRESS = :ip AND ${reasonFilter}`,
      { ip: sourceIp },
      { autoCommit: true }
    );
    resetRateLimitForIp(sourceIp);
    if ((delRes.rowsAffected || 0) > 0) {
      await resetIpBehaviorRisk(sourceIp);
    }
    resetOtpStore.delete(email);

    await logSecurityEvent({
      userId: entry.userId,
      eventType: "PASSWORD_RESET_COMPLETED",
      severity: "LOW",
      requestMethod: req.method,
      requestPath: req.originalUrl,
      sourceIp,
      description: `User ${entry.username} verified 2FA code, unlocked account, and updated password.`,
    });

    return res.status(200).json({
      success: true,
      message: "Verification successful! Your password has been updated. Please sign in.",
    });
  } catch (err) {
    console.error("Reset password error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to verify code and update password." });
  } finally {
    if (connection) await connection.close();
  }
};
