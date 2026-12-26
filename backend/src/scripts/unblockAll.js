import "dotenv/config";
import { connectDB, getConnection } from "../config/db.js";

const run = async () => {
  await connectDB();
  const connection = await getConnection();
  try {
    const res = await connection.execute(`DELETE FROM BLOCKED_IPS`);
    await connection.execute(`DELETE FROM BEHAVIOR_PROFILES`);
    console.log(`Cleared ${res.rowsAffected ?? 0} blocked IP(s) and reset behavior profiles.`);
  } finally {
    await connection.close();
  }
};

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Unblock failed:", err);
    process.exit(1);
  });
