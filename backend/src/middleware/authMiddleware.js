import jwt from "jsonwebtoken";
import { getConnection } from "../config/db.js";

export const authenticateToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  const queryToken = typeof req.query?.token === "string" ? req.query.token : null;

  let token = null;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.split(" ")[1];
  } else if (queryToken) {
    token = queryToken;
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Authentication token is required.",
    });
  }

  if (!process.env.JWT_SECRET) {
    console.error("JWT_SECRET is missing from environment variables.");
    return res.status(500).json({
      success: false,
      message: "Authentication service is not configured.",
    });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, {
      issuer: "adaptive-api-security",
      audience: "adaptive-api-client",
    });
  } catch (error) {
    return res.status(401).json({
      success: false,
      message:
        error.name === "TokenExpiredError"
          ? "Authentication token has expired."
          : "Invalid authentication token.",
    });
  }

  let connection;
  try {
    connection = await getConnection();
    const result = await connection.execute(
      `SELECT ACCOUNT_STATUS, TOKEN_VERSION, MUST_CHANGE_PASSWORD, ROLE, USERNAME
       FROM APP_USERS
       WHERE USER_ID = :userId`,
      { userId: decoded.userId }
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: "User account no longer exists.",
      });
    }

    const [accountStatus, tokenVersion, mustChangePassword, role, username] =
      result.rows[0];

    if (String(accountStatus).toLowerCase() !== "active") {
      return res.status(401).json({
        success: false,
        code: "ACCOUNT_INACTIVE",
        message: `Account is currently ${accountStatus}. Please contact an administrator.`,
      });
    }

    if (Number(decoded.tokenVersion ?? 1) !== Number(tokenVersion)) {
      return res.status(401).json({
        success: false,
        code: "SESSION_TERMINATED",
        message:
          "Your session was terminated due to a security action. Please check your email and log in again.",
      });
    }

    const pathOnly = req.originalUrl.split("?")[0];
    if (
      Number(mustChangePassword) === 1 &&
      pathOnly !== "/api/auth/change-password" &&
      pathOnly !== "/api/auth/me" &&
      pathOnly !== "/api/auth/stream"
    ) {
      return res.status(403).json({
        success: false,
        code: "MUST_CHANGE_PASSWORD",
        message: "You must change your temporary password before accessing the API.",
      });
    }

    req.user = {
      userId: decoded.userId,
      username,
      role,
      tokenVersion: Number(tokenVersion),
      mustChangePassword: Number(mustChangePassword) === 1,
    };
    next();
  } catch (err) {
    console.error("Auth session verification error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Authentication verification failed.",
    });
  } finally {
    if (connection) {
      await connection.close();
    }
  }
};
