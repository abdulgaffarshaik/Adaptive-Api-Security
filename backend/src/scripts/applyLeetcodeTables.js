import "dotenv/config";
import { connectDB } from "../config/db.js";

const run = async () => {
  await connectDB();
  console.log("PostgreSQL tables & coding problems verified successfully.");
};

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("LeetCode table setup failed:", err);
    process.exit(1);
  });
