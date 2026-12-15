import "dotenv/config";
import bcrypt from "bcrypt";
import { connectDB, getConnection } from "../config/db.js";

const run = async () => {
  await connectDB();
  const connection = await getConnection();

  try {
    // 1. Add missing columns to APP_USERS idempotently
    const colsResult = await connection.execute(
      `SELECT column_name FROM user_tab_columns WHERE table_name = 'APP_USERS'`
    );
    const existingCols = new Set(colsResult.rows.map((r) => r[0]));

    const alterClauses = [];
    if (!existingCols.has("FAILED_LOGIN_ATTEMPTS")) {
      alterClauses.push("FAILED_LOGIN_ATTEMPTS NUMBER DEFAULT 0 NOT NULL");
    }
    if (!existingCols.has("LOCKED_UNTIL")) {
      alterClauses.push("LOCKED_UNTIL TIMESTAMP NULL");
    }
    if (!existingCols.has("TOKEN_VERSION")) {
      alterClauses.push("TOKEN_VERSION NUMBER DEFAULT 1 NOT NULL");
    }
    if (!existingCols.has("MUST_CHANGE_PASSWORD")) {
      alterClauses.push("MUST_CHANGE_PASSWORD NUMBER(1) DEFAULT 0 NOT NULL");
    }

    if (alterClauses.length > 0) {
      await connection.execute(
        `ALTER TABLE APP_USERS ADD (${alterClauses.join(", ")})`
      );
      console.log("Added columns to APP_USERS:", alterClauses.length);
    }

    // 2. Create missing tables idempotently
    const tablesResult = await connection.execute(`SELECT table_name FROM user_tables`);
    const existingTables = new Set(tablesResult.rows.map((r) => r[0]));

    if (!existingTables.has("BLOCKED_IPS")) {
      await connection.execute(`
        CREATE TABLE BLOCKED_IPS (
          BLOCK_ID      NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          IP_ADDRESS    VARCHAR2(64)  NOT NULL UNIQUE,
          REASON        VARCHAR2(500) NOT NULL,
          BLOCKED_UNTIL TIMESTAMP     NULL,
          CREATED_AT    TIMESTAMP     DEFAULT CURRENT_TIMESTAMP NOT NULL
        )
      `);
      console.log("Created table BLOCKED_IPS");
    }

    if (!existingTables.has("SECURITY_AUDIT_LOGS")) {
      await connection.execute(`
        CREATE TABLE SECURITY_AUDIT_LOGS (
          AUDIT_ID       NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          ADMIN_USER_ID  NUMBER         NULL,
          TARGET_USER_ID NUMBER         NULL,
          ACTION_TYPE    VARCHAR2(60)   NOT NULL,
          DETAILS        VARCHAR2(1000),
          CREATED_AT     TIMESTAMP      DEFAULT CURRENT_TIMESTAMP NOT NULL,
          CONSTRAINT FK_AUDIT_ADMIN  FOREIGN KEY (ADMIN_USER_ID)  REFERENCES APP_USERS(USER_ID) ON DELETE SET NULL,
          CONSTRAINT FK_AUDIT_TARGET FOREIGN KEY (TARGET_USER_ID) REFERENCES APP_USERS(USER_ID) ON DELETE SET NULL
        )
      `);
      console.log("Created table SECURITY_AUDIT_LOGS");
    }

    if (!existingTables.has("API_RECORDS")) {
      await connection.execute(`
        CREATE TABLE API_RECORDS (
          RECORD_ID     NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          OWNER_USER_ID NUMBER         NOT NULL,
          TITLE         VARCHAR2(150)  NOT NULL,
          CATEGORY      VARCHAR2(60)   DEFAULT 'GENERAL'  NOT NULL,
          CONTENT       VARCHAR2(2000) NOT NULL,
          SENSITIVITY   VARCHAR2(20)   DEFAULT 'INTERNAL' NOT NULL,
          CREATED_AT    TIMESTAMP      DEFAULT CURRENT_TIMESTAMP NOT NULL,
          UPDATED_AT    TIMESTAMP      DEFAULT CURRENT_TIMESTAMP NOT NULL,
          CONSTRAINT FK_RECORDS_OWNER FOREIGN KEY (OWNER_USER_ID) REFERENCES APP_USERS(USER_ID) ON DELETE CASCADE,
          CONSTRAINT CHK_RECORDS_SENS CHECK (SENSITIVITY IN ('PUBLIC', 'INTERNAL', 'CONFIDENTIAL'))
        )
      `);
      console.log("Created table API_RECORDS");
    }

    if (!existingTables.has("BEHAVIOR_PROFILES")) {
      await connection.execute(`
        CREATE TABLE BEHAVIOR_PROFILES (
          PROFILE_KEY     VARCHAR2(100) PRIMARY KEY,
          ENTITY_TYPE     VARCHAR2(10)  NOT NULL,
          RISK_SCORE      NUMBER        DEFAULT 0 NOT NULL,
          TOTAL_REQUESTS  NUMBER        DEFAULT 0 NOT NULL,
          ANOMALY_COUNT   NUMBER        DEFAULT 0 NOT NULL,
          LAST_EVENT_TYPE VARCHAR2(60),
          UPDATED_AT      TIMESTAMP     DEFAULT CURRENT_TIMESTAMP NOT NULL,
          CONSTRAINT CHK_BEHAVIOR_TYPE CHECK (ENTITY_TYPE IN ('IP', 'USER'))
        )
      `);
      console.log("Created table BEHAVIOR_PROFILES");
    }

    // 3. Seed default ADMIN account if not present
    const adminCheck = await connection.execute(
      `SELECT USER_ID FROM APP_USERS WHERE EMAIL = :email`,
      { email: "admin@security.local" }
    );
    if (adminCheck.rows.length === 0) {
      const adminHash = await bcrypt.hash("AdminSecurity@2026", 12);
      await connection.execute(
        `INSERT INTO APP_USERS (USERNAME, EMAIL, PASSWORD_HASH, ROLE, ACCOUNT_STATUS)
         VALUES ('secadmin', 'admin@security.local', :hash, 'admin', 'active')`,
        { hash: adminHash },
        { autoCommit: true }
      );
      console.log("Seeded ADMIN user: admin@security.local / AdminSecurity@2026");
    }

    // 4. Ensure every user in APP_USERS has a USER_PROFILES row and at least 1 sample API_RECORDS row
    const usersWithoutProfiles = await connection.execute(`
      SELECT u.USER_ID, u.USERNAME
      FROM APP_USERS u
      LEFT JOIN USER_PROFILES p ON p.USER_ID = u.USER_ID
      WHERE p.PROFILE_ID IS NULL
    `);
    for (const [userId, username] of usersWithoutProfiles.rows) {
      await connection.execute(
        `INSERT INTO USER_PROFILES (USER_ID, FULL_NAME, BIO)
         VALUES (:userId, :fullName, :bio)`,
        {
          userId,
          fullName: `${username} (Registered Member)`,
          bio: `Workspace profile for ${username}`,
        },
        { autoCommit: true }
      );
      console.log(`Created profile for userId=${userId} (${username})`);
    }

    const usersWithoutRecords = await connection.execute(`
      SELECT u.USER_ID, u.USERNAME
      FROM APP_USERS u
      LEFT JOIN API_RECORDS r ON r.OWNER_USER_ID = u.USER_ID
      WHERE r.RECORD_ID IS NULL
    `);
    for (const [userId, username] of usersWithoutRecords.rows) {
      await connection.execute(
        `INSERT INTO API_RECORDS (OWNER_USER_ID, TITLE, CATEGORY, CONTENT, SENSITIVITY)
         VALUES (:userId, :title, 'FINANCE', :content, 'CONFIDENTIAL')`,
        {
          userId,
          title: `${username} Private API Audit Note`,
          content: `Confidential operational record owned exclusively by ${username} (ID ${userId}).`,
        },
        { autoCommit: true }
      );
      console.log(`Seeded sample API record for userId=${userId} (${username})`);
    }

    console.log("Oracle DB migration & seed completed successfully.");
  } finally {
    await connection.close();
  }
};

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Migration failed:", err);
    process.exit(1);
  });
