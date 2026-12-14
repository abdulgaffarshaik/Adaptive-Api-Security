import { getConnection } from "../config/db.js";

export const getMyInbox = async (req, res) => {
  let connection;
  try {
    connection = await getConnection();
    const result = await connection.execute(
      `SELECT MAIL_ID, RECIPIENT_EMAIL, SENDER_EMAIL, CATEGORY, SUBJECT, BODY, IS_READ, CREATED_AT
       FROM COMPANY_EMAILS
       WHERE RECIPIENT_USER_ID = :userId
       ORDER BY CREATED_AT DESC
       FETCH FIRST 50 ROWS ONLY`,
      { userId: req.user.userId }
    );

    const emails = result.rows.map((r) => ({
      mailId: r[0],
      recipientEmail: r[1],
      sender: r[2],
      category: r[3],
      subject: r[4],
      body: r[5],
      isRead: Number(r[6]) === 1,
      createdAt: r[7],
    }));

    return res.status(200).json({ success: true, emails });
  } catch (err) {
    console.error("Get inbox error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to load company inbox." });
  } finally {
    if (connection) await connection.close();
  }
};

export const markMailAsRead = async (req, res) => {
  let connection;
  try {
    const mailId = Number(req.params.mailId);
    if (!Number.isSafeInteger(mailId) || mailId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid mail ID." });
    }

    connection = await getConnection();
    await connection.execute(
      `UPDATE COMPANY_EMAILS
       SET IS_READ = 1
       WHERE MAIL_ID = :mailId AND RECIPIENT_USER_ID = :userId`,
      { mailId, userId: req.user.userId },
      { autoCommit: true }
    );

    return res.status(200).json({ success: true, message: "Marked as read." });
  } catch (err) {
    console.error("Mark mail read error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to update mail status." });
  } finally {
    if (connection) await connection.close();
  }
};
