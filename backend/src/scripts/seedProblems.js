import "dotenv/config";
import { connectDB, getConnection } from "../config/db.js";
import { SEED_PROBLEMS } from "./seedProblemsData.js";

const run = async () => {
  await connectDB();
  const connection = await getConnection();
  try {
    for (const p of SEED_PROBLEMS) {
      await connection.execute(
        `INSERT INTO CODING_PROBLEMS (SLUG, TITLE, DIFFICULTY, CATEGORY, DESCRIPTION, STARTER_CODE, TEST_CASES)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (SLUG) DO UPDATE SET
           TITLE = EXCLUDED.TITLE,
           DIFFICULTY = EXCLUDED.DIFFICULTY,
           CATEGORY = EXCLUDED.CATEGORY,
           DESCRIPTION = EXCLUDED.DESCRIPTION,
           STARTER_CODE = EXCLUDED.STARTER_CODE,
           TEST_CASES = EXCLUDED.TEST_CASES`,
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
      console.log(`Synced problem: [${p.difficulty}] ${p.title}`);
    }
    const res = await connection.execute(
      `SELECT PROBLEM_ID, TITLE, DIFFICULTY FROM CODING_PROBLEMS ORDER BY PROBLEM_ID`
    );
    console.log("Total problems in PostgreSQL:", res.rows.length);
  } finally {
    await connection.close();
  }
};

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Problem seed failed:", err);
    process.exit(1);
  });
