import oracledb from "oracledb";
const dbconfig = {
  user: process.env.ORACLE_USER || "adaptive_api",
  password: process.env.ORACLE_PASSWORD || "SecurityMonitoring@2026",
  connectString: process.env.ORACLE_CONNECT_STRING || "localhost:1521/XEPDB1",
};

let pool;

export const connectDB = async () => {
  try{
    pool = await oracledb.createPool({
      ...dbconfig,
      poolMin: 1,
      poolMax: 5,
      poolIncrement: 1,
    });
    const connection = await pool.getConnection();
    try{
      const result = await connection.execute(
        "SELECT USER FROM DUAL"
      );
      console.log("Oracle connected successfully");
      console.log("Connected user:", result.rows[0][0]);
    }
    finally{
      await connection.close();
    }
  }
  catch(e){
    console.error("Oracle connection failed:", e.message);
    throw e;
  }
};

export const getConnection = async () =>{

  if(!pool){
    throw new Error("Oracle connection pool is not initialized");
  }

  return pool.getConnection();
};