import bcrypt from "bcrypt";
import { getConnection } from "../config/db.js";
import orcaledb from "oracledb";
import { isStrongPassword, PASSWORD_POLICY_MESSAGE } from "../utils/passwordValidator.js";

export const getUsers = async(req, res) =>{
    let connection;

    try{
        connection = await getConnection();
        const result = await connection.execute(
            `SELECT USER_ID, USERNAME, EMAIL, ROLE, ACCOUNT_STATUS, CREATED_AT FROM APP_USERS
            ORDER BY USER_ID`
        );

        res.status(200).json({
            success: true,
            count: result.rows.length,
            users: result.rows,
        });
    }
    catch(e){
        console.error("Error fetching users:", e.message);
        res.status(500).json({
            success: false,
            message: "Failed to fetch users",
        });
    }
    finally{
        if(connection){
            await connection.close();
        }
    }
};

export const createUser = async (req, res) =>{

    let connection;
    try{
        const {username, email, password} = req.body;
        if(
            typeof username !== "string" || 
            typeof email !== "string" ||
            typeof password !== "string" ||
            !username.trim() ||
            !email.trim() ||
            !isStrongPassword(password)
        )
        {
            return res.status(400).json({
                success: false,
                message: `Provide a username, email, and valid password. ${PASSWORD_POLICY_MESSAGE}`,
            });
        }

        const passwordHash = await bcrypt.hash(password, 12);
        connection = await getConnection();
        const result = await connection.execute(
            `INSERT INTO APP_USERS (USERNAME, EMAIL, PASSWORD_HASH)
            VALUES (:username, :email, :passwordHash)
            RETURNING USER_ID INTO :userId`,
            {
                username: username.trim(),
                email: email.trim().toLowerCase(),
                passwordHash,
                userId: {dir: orcaledb.BIND_OUT, type: orcaledb.NUMBER, },
            },
            {autoCommit: true}
        );
        const createdUserId = result.outBinds.userId[0];

        await connection.execute(
            `INSERT INTO USER_PROFILES (USER_ID, FULL_NAME, BIO)
             VALUES (:userId, :fullName, :bio)`,
            {
                userId: createdUserId,
                fullName: username.trim(),
                bio: "Registered API user profile",
            },
            { autoCommit: true }
        );

        res.status(201).json({
            success: true,
            message: "User registered successfully",
            userId: createdUserId,
        });
    }
    catch(e){
        if(e.errorNum === 1){
            return res.status(409).json({
                success: false,
                message: "username or email already exists.",
            });
        }

        console.error("Error creating user:", e.message);
        res.status(500).json({
            success: false,
            message: "Failed to register user",
        });
    }
    finally{
        if(connection){
            await connection.close();
        }
    }
};

