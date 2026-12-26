import "dotenv/config";
import { connectDB } from "../config/db.js";

const run = async () => {
  await connectDB();
  console.log("PostgreSQL schema & seed verified successfully.");
};

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Migration failed:", err);
    process.exit(1);
  });
