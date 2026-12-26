import "dotenv/config";
import { connectDB, getConnection } from "../config/db.js";

const run = async () => {
  await connectDB();
  const connection = await getConnection();

  try {
    const tablesResult = await connection.execute(`SELECT table_name FROM user_tables`);
    const existingTables = new Set(tablesResult.rows.map((r) => r[0]));

    if (!existingTables.has("CODING_PROBLEMS")) {
      await connection.execute(`
        CREATE TABLE CODING_PROBLEMS (
          PROBLEM_ID   NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          SLUG         VARCHAR2(120)  NOT NULL UNIQUE,
          TITLE        VARCHAR2(180)  NOT NULL,
          DIFFICULTY   VARCHAR2(20)   DEFAULT 'EASY'       NOT NULL,
          CATEGORY     VARCHAR2(60)   DEFAULT 'ALGORITHMS' NOT NULL,
          DESCRIPTION  VARCHAR2(2000) NOT NULL,
          STARTER_CODE VARCHAR2(2000) DEFAULT '// Write your solution here' NOT NULL,
          CREATED_AT   TIMESTAMP      DEFAULT CURRENT_TIMESTAMP NOT NULL,
          CONSTRAINT CHK_PROBLEMS_DIFF CHECK (DIFFICULTY IN ('EASY', 'MEDIUM', 'HARD'))
        )
      `);
      console.log("Created table: CODING_PROBLEMS");
    } else {
      console.log("Table CODING_PROBLEMS already exists");
    }

    if (!existingTables.has("CODE_SUBMISSIONS")) {
      await connection.execute(`
        CREATE TABLE CODE_SUBMISSIONS (
          SUBMISSION_ID NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          USER_ID       NUMBER         NOT NULL,
          PROBLEM_ID    NUMBER         NOT NULL,
          LANGUAGE      VARCHAR2(30)   DEFAULT 'javascript' NOT NULL,
          CODE          VARCHAR2(4000) NOT NULL,
          STATUS        VARCHAR2(20)   DEFAULT 'ACCEPTED'   NOT NULL,
          NOTES         VARCHAR2(500),
          CREATED_AT    TIMESTAMP      DEFAULT CURRENT_TIMESTAMP NOT NULL,
          CONSTRAINT FK_SUB_USER    FOREIGN KEY (USER_ID)       REFERENCES APP_USERS(USER_ID)          ON DELETE CASCADE,
          CONSTRAINT FK_SUB_PROBLEM FOREIGN KEY (PROBLEM_ID)    REFERENCES CODING_PROBLEMS(PROBLEM_ID) ON DELETE CASCADE,
          CONSTRAINT CHK_SUB_STATUS CHECK (STATUS IN ('ACCEPTED', 'WRONG_ANSWER', 'DRAFT'))
        )
      `);
      await connection.execute(`CREATE INDEX IDX_SUBMISSIONS_USER ON CODE_SUBMISSIONS (USER_ID)`);
      console.log("Created table: CODE_SUBMISSIONS");
    } else {
      console.log("Table CODE_SUBMISSIONS already exists");
    }

    if (!existingTables.has("COMPANY_EMAILS")) {
      await connection.execute(`
        CREATE TABLE COMPANY_EMAILS (
          MAIL_ID           NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          RECIPIENT_USER_ID NUMBER         NULL,
          RECIPIENT_EMAIL   VARCHAR2(120)  NOT NULL,
          SENDER_EMAIL      VARCHAR2(120)  DEFAULT 'security@algoforge.io' NOT NULL,
          CATEGORY          VARCHAR2(40)   DEFAULT 'SECURITY_ALERT' NOT NULL,
          SUBJECT           VARCHAR2(255)  NOT NULL,
          BODY              VARCHAR2(2000) NOT NULL,
          IS_READ           NUMBER(1)      DEFAULT 0 NOT NULL,
          CREATED_AT        TIMESTAMP      DEFAULT CURRENT_TIMESTAMP NOT NULL,
          CONSTRAINT FK_MAIL_USER FOREIGN KEY (RECIPIENT_USER_ID) REFERENCES APP_USERS(USER_ID) ON DELETE CASCADE,
          CONSTRAINT CHK_MAIL_READ CHECK (IS_READ IN (0, 1))
        )
      `);
      await connection.execute(
        `CREATE INDEX IDX_COMPANY_EMAILS_USER ON COMPANY_EMAILS (RECIPIENT_USER_ID, CREATED_AT)`
      );
      console.log("Created table: COMPANY_EMAILS");
    } else {
      console.log("Table COMPANY_EMAILS already exists");
    }

    const finalTables = await connection.execute(
      `SELECT table_name FROM user_tables ORDER BY table_name`
    );
    console.log("All Oracle tables:", finalTables.rows.map((r) => r[0]).join(", "));
  } finally {
    await connection.close();
  }
};

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Step 2 DB setup failed:", err);
    process.exit(1);
  });
