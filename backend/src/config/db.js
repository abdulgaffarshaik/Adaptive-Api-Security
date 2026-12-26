import fs from "fs";
import path from "path";
import bcrypt from "bcrypt";
import pg from "pg";
import { SEED_PROBLEMS } from "../scripts/seedProblemsData.js";

const { Pool } = pg;

let pool;

const getPoolConfig = () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    return {
      host: process.env.PGHOST || "localhost",
      port: Number(process.env.PGPORT || 5432),
      user: process.env.PGUSER || "postgres",
      password: process.env.PGPASSWORD || "postgres",
      database: process.env.PGDATABASE || "adaptive_api",
    };
  }

  const isLocal =
    connectionString.includes("localhost") || connectionString.includes("127.0.0.1");
  return {
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: false },
  };
};

const initializeDatabase = async (client) => {
  const schemaPath = path.resolve(process.cwd(), "..", "database", "postgres_schema.sql");
  if (fs.existsSync(schemaPath)) {
    const ddl = fs.readFileSync(schemaPath, "utf8");
    await client.query(ddl);
  }

  // Ensure default SOC Admin exists
  const adminEmail = "admin@security.local";
  const adminCheck = await client.query(
    `SELECT USER_ID FROM APP_USERS WHERE LOWER(EMAIL) = LOWER($1)`,
    [adminEmail]
  );
  if (adminCheck.rows.length === 0) {
    const adminHash = await bcrypt.hash("AdminSecurity@2026", 12);
    const ins = await client.query(
      `INSERT INTO APP_USERS (USERNAME, EMAIL, PASSWORD_HASH, ROLE, ACCOUNT_STATUS)
       VALUES ($1, $2, $3, 'admin', 'active')
       ON CONFLICT (EMAIL) DO NOTHING
       RETURNING USER_ID`,
      ["secadmin", adminEmail, adminHash]
    );
    if (ins.rows.length > 0) {
      await client.query(
        `INSERT INTO USER_PROFILES (USER_ID, FULL_NAME, BIO)
         VALUES ($1, 'Security Operations Admin', 'SOC Lead Administrator')
         ON CONFLICT (USER_ID) DO NOTHING`,
        [ins.rows[0].user_id]
      );
    }
  }

  // Ensure 8 AlgoForge coding problems are seeded if empty
  const probCount = await client.query(`SELECT COUNT(*)::int AS cnt FROM CODING_PROBLEMS`);
  if ((probCount.rows[0]?.cnt ?? 0) === 0) {
    for (const p of SEED_PROBLEMS) {
      await client.query(
        `INSERT INTO CODING_PROBLEMS (SLUG, TITLE, DIFFICULTY, CATEGORY, DESCRIPTION, STARTER_CODE, TEST_CASES)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (SLUG) DO NOTHING`,
        [
          p.slug,
          p.title,
          p.difficulty,
          p.category,
          p.description,
          p.starterCode,
          JSON.stringify(p.testCases),
        ]
      );
    }
  }
};

export const connectDB = async () => {
  try {
    pool = new Pool({
      ...getPoolConfig(),
      max: 10,
      idleTimeoutMillis: 30000,
    });

    const client = await pool.connect();
    try {
      const result = await client.query("SELECT current_database() AS db, current_user AS usr");
      console.log(
        `PostgreSQL connected successfully (db=${result.rows[0].db}, user=${result.rows[0].usr})`
      );
      await initializeDatabase(client);
    } finally {
      client.release();
    }
  } catch (e) {
    console.error("PostgreSQL connection failed:", e.message);
    throw e;
  }
};

export const getConnection = async () => {
  if (!pool) {
    throw new Error("PostgreSQL connection pool is not initialized");
  }
  const client = await pool.connect();
  return {
    async execute(sql, values = []) {
      const params = Array.isArray(values) ? values : [];
      const res = await client.query({
        text: sql,
        values: params,
        rowMode: "array",
      });
      return {
        rows: res.rows,
        rowsAffected: res.rowCount ?? 0,
      };
    },
    async close() {
      client.release();
    },
  };
};
