const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const ai = require("./ai");

// MySQL connection using mysql2 (pure JS, no native deps)
let mysql;
try { mysql = require("mysql2/promise"); } catch(e) {
  console.error("mysql2 not found, install with: npm install mysql2");
  process.exit(1);
}

const PORT = process.env.PORT || 3000;
const WEB_ROOT = process.env.WEB_ROOT || __dirname;
const UPLOAD_DIR = path.join(WEB_ROOT, "uploads");
const MAX_UPLOAD_SIZE = 5 * 1024 * 1024; // 5MB

// Ensure upload directory exists
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ===== 每日一词兜底话题池（30条，按日期轮换）=====
// Season-aware fallback pools: month → pool. Dec/Jan = 期末周, Jun/Jul = 毕业季, Sep = 开学季, others = 日常.
const DAILY_POOL_FINALS = [
  { word: "期末周", question: "你熬过最晚的一夜，是因为什么？" },
  { word: "最后一盏灯", question: "你在学校熬过最晚的一夜，是因为什么？" },
  { word: "图书馆占座", question: "你为了占座做过最拼的事是什么？" },
  { word: "考试前一晚", question: "考试前一晚你在干什么？" },
  { word: "复习到崩溃", question: "哪门课让你复习到想撕书？" },
  { word: "考场", question: "考场上你遇到过最离谱的事是什么？" },
  { word: "挂科边缘", question: "你最悬的一次及格是多少分？" },
  { word: "寒假回家", question: "放假回家路上发生了什么难忘的事？" },
  { word: "深夜emo", question: "在学校哪个瞬间你突然特别想家？" },
  { word: "宿舍夜聊", question: "你们宿舍熄灯后聊过最离谱的话题是什么？" },
  { word: "早八", question: "你最惨的一次赶早八是什么经历？" },
  { word: "食堂阿姨", question: "食堂阿姨给你多打过哪道菜？" }
];
// 岁末池（12月）：期末 + 冬至 + 圣诞 + 跨年，避免月底仍抽到"宿舍夜聊"等不应的词
const DAILY_POOL_DEC = [
  { word: "期末周", question: "你熬过最晚的一夜，是因为什么？" },
  { word: "考试前一晚", question: "考试前一晚你在干什么？" },
  { word: "图书馆占座", question: "你为了占座做过最拼的事是什么？" },
  { word: "冬至", question: "冬至那天你吃的是饺子还是汤圆？" },
  { word: "平安夜", question: "平安夜你和谁一起过，做了什么？" },
  { word: "圣诞", question: "这个圣诞你有没有收到过特别的礼物？" },
  { word: "跨年", question: "去年跨年你在哪，和谁一起倒数的？" },
  { word: "新年愿望", question: "新的一年你最想实现的一件事是什么？" },
  { word: "这一年", question: "这一年你最想感谢的人是谁？" },
  { word: "寒假回家", question: "放假回家路上发生了什么难忘的事？" },
  { word: "初雪", question: "你在学校见过最难忘的一场雪是什么时候？" },
  { word: "年末总结", question: "给这一年的自己写一句话吧。" }
];
const DAILY_POOL_GRAD = [
  { word: "毕业照", question: "拍毕业照那天发生了什么意外？" },
  { word: "毕业旅行", question: "毕业旅行去了哪里，有什么遗憾？" },
  { word: "再见室友", question: "最后一次离开宿舍时你回头看了吗？" },
  { word: "散伙饭", question: "散伙饭上谁先哭的？" },
  { word: "答辩", question: "答辩时老师问了你什么答不上来的问题？" },
  { word: "学士服", question: "穿学士服拍照时发生了什么好笑的事？" },
  { word: "最后一课", question: "大学最后一节课你坐在哪个位置？" },
  { word: "实习第一天", question: "实习第一天你犯了什么错？" },
  { word: "宿舍夜聊", question: "你们宿舍熄灯后聊过最离谱的话题是什么？" },
  { word: "校园猫", question: "你喂过学校里哪只猫？它叫什么？" }
];
const DAILY_POOL_SEPT = [
  { word: "开学第一天", question: "开学第一天你迷路了吗？" },
  { word: "军训", question: "军训时你干过最偷懒的事是什么？" },
  { word: "社团面试", question: "社团面试时你说过最紧张的一句话是什么？" },
  { word: "第一次点名", question: "第一次被老师点到名时你在干嘛？" },
  { word: "选课大战", question: "抢课那天你的手速有多快？" },
  { word: "新室友", question: "见到新室友第一面你们说了什么？" },
  { word: "食堂阿姨", question: "食堂阿姨给你多打过哪道菜？" },
  { word: "校园广播", question: "校园广播放过哪首歌让你突然停下来听？" },
  { word: "快递站", question: "你在快递站等过最久的一个包裹是什么？" },
  { word: "校门口小吃", question: "校门口你最爱哪家摊子？老板认识你吗？" }
];
const DAILY_POOL_DAILY = [
  { word: "食堂阿姨", question: "食堂阿姨给你多打过哪道菜？" },
  { word: "操场夜跑", question: "你最后一次在操场跑步是什么时候，和谁一起？" },
  { word: "宿舍夜聊", question: "你们宿舍熄灯后聊过最离谱的话题是什么？" },
  { word: "早八", question: "你最惨的一次赶早八是什么经历？" },
  { word: "校园猫", question: "你喂过学校里哪只猫？它叫什么？" },
  { word: "快递站", question: "你在快递站等过最久的一个包裹是什么？" },
  { word: "雨天没伞", question: "下雨没带伞那次，是谁和你一起淋回去的？" },
  { word: "校门口小吃", question: "校门口你最爱哪家摊子？老板认识你吗？" },
  { word: "运动会", question: "运动会上你们班最搞笑的一幕是什么？" },
  { word: "课堂走神", question: "上课走神时你在想什么？" },
  { word: "小组作业", question: "小组作业里你遇到过最奇葩的队友是什么样的？" },
  { word: "校园广播", question: "校园广播放过哪首歌让你突然停下来听？" },
  { word: "体测", question: "体测800/1000米你跑完是什么状态？" },
  { word: "奖学金", question: "拿到奖学金那一刻你想到的第一个人是谁？" },
  { word: "迟到翻墙", question: "你迟到时用过最离谱的进门方式是什么？" },
  { word: "教室后排", question: "坐在教室后排的你都在干什么？" },
  { word: "深夜emo", question: "在学校哪个瞬间你突然特别想家？" },
  { word: "图书馆占座", question: "你为了占座做过最拼的事是什么？" }
];
function getDailyPool(month) {
  if (month === 12) return DAILY_POOL_DEC;  // 岁末专属
  if (month === 1) return DAILY_POOL_FINALS;
  if (month === 6 || month === 7) return DAILY_POOL_GRAD;
  if (month === 9) return DAILY_POOL_SEPT;
  return DAILY_POOL_DAILY;
}

const DB_CONFIG = {
  host: process.env.DB_HOST || "你数据库所在的主机的地址",
  user: process.env.DB_USER || "你的数据库用户",
  password: process.env.DB_PASS || "你的数据库密码",
  database: process.env.DB_NAME || "你使用的数据库",
  charset: "utf8mb4"
};

let pool;

async function initDB() {
  pool = mysql.createPool({ ...DB_CONFIG, waitForConnections: true, connectionLimit: 10 });
  // Test connection
  const conn = await pool.getConnection();
  console.log("✅ MySQL connected");
  conn.release();
  // Persistent sessions survive service restarts / refreshes
  await pool.query(`CREATE TABLE IF NOT EXISTS sessions (
    token CHAR(64) PRIMARY KEY,
    user_id INT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    INDEX idx_sessions_user (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  // AI usage logs (no user content stored)
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_usage_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    feature VARCHAR(32) NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ai_user_date (user_id, created_at),
    INDEX idx_ai_date (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  // Daily prompts (二期：每日一词)
  await pool.query(`CREATE TABLE IF NOT EXISTS daily_prompts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    prompt_date DATE NOT NULL UNIQUE,
    word VARCHAR(20) NOT NULL,
    question VARCHAR(200) NOT NULL,
    source ENUM('ai','manual','pool') NOT NULL DEFAULT 'manual',
    created_by INT DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  // Add prompt_id to entries if not exists
  try {
    await pool.query("ALTER TABLE entries ADD COLUMN prompt_id INT DEFAULT NULL");
  } catch (e) { /* column already exists */ }

  // Entry AI notes (三期：墙边话)
  await pool.query(`CREATE TABLE IF NOT EXISTS entry_ai_notes (
    entry_id INT PRIMARY KEY,
    summary VARCHAR(200) DEFAULT NULL,
    question VARCHAR(300) DEFAULT NULL,
    related_json TEXT DEFAULT NULL,
    comment_count_snapshot INT NOT NULL DEFAULT 0,
    generated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// Password hashing
function hashPassword(pwd) {
  return crypto.createHash("sha256").update(pwd + "_campus_salt").digest("hex");
}

function verifyPassword(pwd, hash) {
  return hashPassword(pwd) === hash;
}

// ===== Async AI note generation helper (三期) =====
const aiNotePending = new Set();
async function generateEntryNoteAsync(entryId, force = false) {
  if (!ai.isAvailable()) return;
  if (aiNotePending.has(entryId)) return;
  aiNotePending.add(entryId);
  try {
  const [entryRows] = await pool.query("SELECT id, keyword, story, category, comment_count FROM entries WHERE id = ? AND status = 'published'", [entryId]);
  if (!entryRows.length) return;
  const entry = entryRows[0];

  // Get comments
  const [commentRows] = await pool.query("SELECT content FROM comments WHERE entry_id = ? ORDER BY created_at DESC LIMIT 10", [entryId]);
  const comments = commentRows.map(r => r.content);

  // Get candidate related entries: same category first, then others, exclude self, published only
  const [candidates] = await pool.query(
    `SELECT id, keyword, category FROM entries WHERE status = 'published' AND id != ? ORDER BY (category = ?) DESC, likes DESC LIMIT 10`,
    [entryId, entry.category]
  );

  const result = await ai.generateEntryNote(entry, comments, candidates);

  // Upsert cache
  await pool.query(
    `INSERT INTO entry_ai_notes (entry_id, summary, question, related_json, comment_count_snapshot, generated_at)
     VALUES (?, ?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE summary = VALUES(summary), question = VALUES(question), related_json = VALUES(related_json), comment_count_snapshot = VALUES(comment_count_snapshot), generated_at = NOW()`,
    [entryId, result.summary || null, result.question || null, JSON.stringify(result.related || []), entry.comment_count]
  );
  } finally {
    aiNotePending.delete(entryId);
  }
}

// Session store (MySQL, survives restarts)
async function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  await pool.query(
    "INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 30 DAY))",
    [token, userId]
  );
  return token;
}
async function getSession(token) {
  const [rows] = await pool.query(
    "SELECT u.id, u.username, u.nickname, u.role, u.status FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > NOW()",
    [token]
  );
  if (!rows.length) return null;
  const u = rows[0];
  if (u.status !== "active") return null;
  return { userId: u.id, username: u.username, nickname: u.nickname, role: u.role };
}
async function deleteSession(token) {
  try { await pool.query("DELETE FROM sessions WHERE token = ?", [token]); } catch (e) { /* ignore */ }
}

// Parse JSON body
function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    let size = 0;
    const MAX_JSON_BODY = 2 * 1024 * 1024; // 2MB for JSON bodies (20000 chars story + overhead)
    req.on("data", c => {
      size += c.length;
      if (size > MAX_JSON_BODY) { req.destroy(); reject(new Error("请求体过大")); return; }
      body += c;
    });
    req.on("end", () => {
      try { resolve(JSON.parse(body || "{}")); }
      catch(e) { resolve({}); }
    });
    req.on("error", () => resolve({}));
  });
}

// Parse multipart form data (simple implementation for file uploads)
function parseMultipart(req) {
  return new Promise((resolve, reject) => {
    const contentType = req.headers["content-type"] || "";
    const boundaryMatch = contentType.match(/boundary=(.+)/);
    if (!boundaryMatch) return reject(new Error("No boundary in content-type"));
    
    const boundary = boundaryMatch[1];
    const chunks = [];
    let size = 0;
    
    req.on("data", chunk => {
      size += chunk.length;
      if (size > MAX_UPLOAD_SIZE) { req.destroy(); reject(new Error("文件过大")); return; }
      chunks.push(chunk);
    });
    
    req.on("end", () => {
      const buffer = Buffer.concat(chunks);
      const parts = {};
      const boundaryBuf = Buffer.from("--" + boundary);
      
      // Split by boundary
      let start = buffer.indexOf(boundaryBuf) + boundaryBuf.length + 2; // skip \r\n
      
      while (start < buffer.length) {
        const nextBoundary = buffer.indexOf(boundaryBuf, start);
        if (nextBoundary === -1) break;
        
        const partData = buffer.slice(start, nextBoundary - 2); // exclude trailing \r\n
        const headerEnd = partData.indexOf("\r\n\r\n");
        if (headerEnd === -1) { start = nextBoundary + boundaryBuf.length + 2; continue; }
        
        const headers = partData.slice(0, headerEnd).toString();
        const body = partData.slice(headerEnd + 4);
        
        const nameMatch = headers.match(/name="([^"]+)"/);
        const filenameMatch = headers.match(/filename="([^"]+)"/);
        
        if (nameMatch) {
          if (filenameMatch) {
            parts[nameMatch[1]] = { filename: filenameMatch[1], data: body };
          } else {
            parts[nameMatch[1]] = body.toString().trim();
          }
        }
        
        start = nextBoundary + boundaryBuf.length + 2;
      }
      
      resolve(parts);
    });
    
    req.on("error", reject);
  });
}

// Rate limiting helper (in-memory + DB fallback)
const rateLimitMap = new Map(); // ip+action → [timestamps]
function checkRateLimit(ip, action, maxPerWindow = 5, windowMs = 60000) {
  const key = ip + ":" + action;
  const now = Date.now();
  if (!rateLimitMap.has(key)) rateLimitMap.set(key, []);
  const arr = rateLimitMap.get(key).filter(t => now - t < windowMs);
  if (arr.length >= maxPerWindow) return false;
  arr.push(now);
  rateLimitMap.set(key, arr);
  return true;
}
// Clean old entries every 5 min
setInterval(() => {
  const now = Date.now();
  for (const [k, arr] of rateLimitMap) {
    const filtered = arr.filter(t => now - t < 300000);
    if (!filtered.length) rateLimitMap.delete(k);
    else rateLimitMap.set(k, filtered);
  }
}, 300000);

function getClientIP(req) {
  const xff = req.headers["x-forwarded-for"];
  if (xff) return xff.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

// Operation log helper
async function logOperation(adminId, action, targetType, targetId, detail) {
  try {
    await pool.query("INSERT INTO operation_logs (admin_id, action, target_type, target_id, detail) VALUES (?, ?, ?, ?, ?)", [adminId, action, targetType || "", targetId || null, (detail || "").substring(0, 500)]);
  } catch (e) { /* non-critical */ }
}

// CORS + JSON response helpers
function jsonResponse(res, data, status = 200) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization"
  });
  res.end(JSON.stringify(data));
}

async function getAuthUser(req) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith("Bearer ")) return null;
  return getSession(auth.substring(7));
}

// MIME types for static files
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2"
};

// API routes
async function handleAPI(req, res, urlPath) {
  const method = req.method;
  
  // OPTIONS preflight
  if (method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,Authorization"
    });
    return res.end();
  }

  try {
    // File upload endpoint
    if (urlPath === "/api/upload" && method === "POST") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);

      try {
        const parts = await parseMultipart(req);
        const filePart = parts.file;
        
        if (!filePart || !filePart.data || !filePart.filename) {
          return jsonResponse(res, { error: "请选择文件" }, 400);
        }
        
        // Validate file type
        const ext = path.extname(filePart.filename).toLowerCase();
        const allowedExts = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
        if (!allowedExts.includes(ext)) {
          return jsonResponse(res, { error: "仅支持 JPG/PNG/WebP/GIF 格式" }, 400);
        }
        
        // Generate unique filename
        const uniqueName = crypto.randomBytes(16).toString("hex") + ext;
        const filePath = path.join(UPLOAD_DIR, uniqueName);
        
        // Write file
        fs.writeFileSync(filePath, filePart.data);
        
        // Return URL path (not absolute)
        const imageUrl = "/uploads/" + uniqueName;
        return jsonResponse(res, { url: imageUrl }, 201);
      } catch(e) {
        console.error("Upload error:", e);
        return jsonResponse(res, { error: e.message || "上传失败" }, 500);
      }
    }

    // Check if user liked an entry
    const likedMatch = urlPath.match(/^\/api\/entries\/(\d+)\/liked$/);
    if (likedMatch && method === "GET") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { liked: false });
      const entryId = parseInt(likedMatch[1]);
      const [rows] = await pool.query("SELECT id FROM likes WHERE entry_id = ? AND user_id = ?", [entryId, user.userId]);
      return jsonResponse(res, { liked: rows.length > 0 });
    }

    // User's comments
    if (urlPath === "/api/users/me/comments" && method === "GET") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      const [rows] = await pool.query(
        "SELECT c.*, e.keyword, e.id as entry_id FROM comments c JOIN entries e ON c.entry_id = e.id WHERE c.user_id = ? ORDER BY c.created_at DESC LIMIT 50",
        [user.userId]
      );
      return jsonResponse(res, { comments: rows });
    }

    // User's liked entries
    if (urlPath === "/api/users/me/likes" && method === "GET") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      const [rows] = await pool.query(
        "SELECT e.*, u.nickname FROM entries e JOIN users u ON e.user_id = u.id JOIN likes l ON e.id = l.entry_id WHERE l.user_id = ? AND e.status = 'published' ORDER BY l.created_at DESC LIMIT 50",
        [user.userId]
      );
      return jsonResponse(res, { entries: rows });
    }

    // Admin: list all users
    if (urlPath === "/api/admin/users" && method === "GET") {
      const user = await getAuthUser(req);
      if (!user || user.role !== "admin") return jsonResponse(res, { error: "需要管理员权限" }, 403);
      const [rows] = await pool.query(
        "SELECT id, username, nickname, role, status, entry_count, created_at FROM users ORDER BY created_at DESC"
      );
      return jsonResponse(res, { users: rows });
    }

    // Admin: toggle user ban
    const userBanMatch = urlPath.match(/^\/api\/admin\/users\/(\d+)\/ban$/);
    if (userBanMatch && method === "POST") {
      const admin = await getAuthUser(req);
      if (!admin || admin.role !== "admin") return jsonResponse(res, { error: "需要管理员权限" }, 403);
      const targetId = parseInt(userBanMatch[1]);
      if (targetId === admin.userId) return jsonResponse(res, { error: "不能封禁自己" }, 400);
      
      const [rows] = await pool.query("SELECT status FROM users WHERE id = ?", [targetId]);
      if (!rows.length) return jsonResponse(res, { error: "用户不存在" }, 404);
      
      const newStatus = rows[0].status === "banned" ? "active" : "banned";
      await pool.query("UPDATE users SET status = ? WHERE id = ?", [newStatus, targetId]);
      await logOperation(admin.userId, newStatus === "banned" ? "ban_user" : "unban_user", "user", targetId, "");
      return jsonResponse(res, { status: newStatus, message: newStatus === "banned" ? "已封禁" : "已解封" });
    }

    // Check username availability
    const checkUserMatch = urlPath.match(/^\/api\/auth\/check-username$/);
    if (checkUserMatch && method === "GET") {
      const u = new URL(req.url, "http://localhost").searchParams.get("u");
      if (!u || !/^[a-zA-Z0-9_]{3,20}$/.test(u)) return jsonResponse(res, { error: "无效用户名" }, 400);
      const [rows] = await pool.query("SELECT id FROM users WHERE username = ?", [u]);
      if (rows.length) return jsonResponse(res, { error: "用户名已存在" }, 409);
      return jsonResponse(res, { available: true });
    }

    // Password reset: request token
    if (urlPath === "/api/auth/forgot-password" && method === "POST") {
      const ip = getClientIP(req);
      if (!checkRateLimit(ip, "forgot", 3, 600000)) return jsonResponse(res, { error: "操作太频繁，请稍后再试" }, 429);
      const { username } = await parseBody(req);
      if (!username) return jsonResponse(res, { error: "请输入用户名" }, 400);
      const [rows] = await pool.query("SELECT id FROM users WHERE username = ?", [username]);
      // Always return success to prevent user enumeration
      if (rows.length) {
        const token = crypto.randomBytes(32).toString("hex");
        await pool.query("INSERT INTO password_resets (user_id, token, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))", [rows[0].id, token]);
        // In production, send email/SMS here. For now, log the token.
        console.log(`[PASSWORD-RESET] User ${username} (id=${rows[0].id}) token: ${token}`);
      }
      return jsonResponse(res, { message: "如果该用户名存在，重置链接已发送。请联系管理员获取重置码。" });
    }

    // Password reset: verify and set new password
    if (urlPath === "/api/auth/reset-password" && method === "POST") {
      const ip = getClientIP(req);
      if (!checkRateLimit(ip, "reset", 5, 600000)) return jsonResponse(res, { error: "操作太频繁，请稍后再试" }, 429);
      const { token, newPassword } = await parseBody(req);
      if (!token || !newPassword) return jsonResponse(res, { error: "缺少重置码或新密码" }, 400);
      if (newPassword.length < 8) return jsonResponse(res, { error: "新密码至少8位" }, 400);
      const [rows] = await pool.query("SELECT user_id FROM password_resets WHERE token = ? AND expires_at > NOW() AND used = 0", [token]);
      if (!rows.length) return jsonResponse(res, { error: "重置码无效或已过期" }, 400);
      await pool.query("UPDATE users SET password_hash = ? WHERE id = ?", [hashPassword(newPassword), rows[0].user_id]);
      await pool.query("UPDATE password_resets SET used = 1 WHERE token = ?", [token]);
      // Invalidate all sessions for this user
      await pool.query("DELETE FROM sessions WHERE user_id = ?", [rows[0].user_id]);
      return jsonResponse(res, { message: "密码已重置，请重新登录" });
    }

    // Auth endpoints
    if (urlPath === "/api/auth/register" && method === "POST") {
      const ip = getClientIP(req);
      if (!checkRateLimit(ip, "register", 3, 600000)) return jsonResponse(res, { error: "注册太频繁，请10分钟后再试" }, 429);
      const { username, password, nickname } = await parseBody(req);
      if (!username || !password || !nickname) {
        return jsonResponse(res, { error: "缺少必填字段" }, 400);
      }
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
        return jsonResponse(res, { error: "用户名需3-20位字母、数字或下划线" }, 400);
      }
      if (nickname.trim().length < 1 || nickname.trim().length > 20) {
        return jsonResponse(res, { error: "昵称需1-20字" }, 400);
      }
      if (password.length < 8) {
        return jsonResponse(res, { error: "密码至少8位" }, 400);
      }
      
      const hash = hashPassword(password);
      try {
        const [result] = await pool.query(
          "INSERT INTO users (username, password_hash, nickname) VALUES (?, ?, ?)",
          [username, hash, nickname.trim()]
        );
        const token = await createSession(result.insertId);
        return jsonResponse(res, { token, user: { id: result.insertId, username, nickname: nickname.trim(), role: "user" } }, 201);
      } catch(e) {
        if (e.code === "ER_DUP_ENTRY") {
          return jsonResponse(res, { error: "用户名已存在" }, 409);
        }
        throw e;
      }
    }

    if (urlPath === "/api/auth/login" && method === "POST") {
      const ip = getClientIP(req);
      if (!checkRateLimit(ip, "login", 10, 60000)) return jsonResponse(res, { error: "登录尝试过多，请1分钟后再试" }, 429);
      const { username, password } = await parseBody(req);
      if (!username || !password) {
        return jsonResponse(res, { error: "请输入用户名和密码" }, 400);
      }
      const [rows] = await pool.query(
        "SELECT id, username, nickname, password_hash, role, status FROM users WHERE username = ?",
        [username]
      );
      if (!rows.length) {
        return jsonResponse(res, { error: "用户不存在" }, 404);
      }
      const user = rows[0];
      if (user.status === "banned") {
        return jsonResponse(res, { error: "账号已被封禁" }, 403);
      }
      if (!verifyPassword(password, user.password_hash)) {
        return jsonResponse(res, { error: "密码错误" }, 401);
      }
      await pool.query("DELETE FROM sessions WHERE expires_at < NOW()").catch(() => {});
      const token = await createSession(user.id);
      return jsonResponse(res, { token, user: { id: user.id, username: user.username, nickname: user.nickname, role: user.role } });
    }

    if (urlPath === "/api/auth/me" && method === "GET") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "未登录" }, 401);
      const [[uRow]] = await pool.query("SELECT avatar_url FROM users WHERE id = ?", [user.userId]);
      return jsonResponse(res, { user: { id: user.userId, username: user.username, nickname: user.nickname, role: user.role, avatar_url: uRow?.avatar_url || null } });
    }

    if (urlPath === "/api/auth/logout" && method === "POST") {
      const auth = req.headers.authorization;
      if (auth && auth.startsWith("Bearer ")) await deleteSession(auth.substring(7));
      return jsonResponse(res, { ok: true });
    }

    if (urlPath === "/api/auth/profile" && method === "PUT") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      const { nickname, currentPassword, newPassword } = await parseBody(req);
      const nick = (nickname || "").trim();
      if (!nick || nick.length > 20) {
        return jsonResponse(res, { error: "昵称需1-20字" }, 400);
      }
      if (newPassword) {
        if (!currentPassword) return jsonResponse(res, { error: "修改密码需要填写当前密码" }, 400);
        if (newPassword.length < 8) return jsonResponse(res, { error: "新密码至少8位" }, 400);
        const [rows] = await pool.query("SELECT password_hash FROM users WHERE id = ?", [user.userId]);
        if (!rows.length || !verifyPassword(currentPassword, rows[0].password_hash)) {
          return jsonResponse(res, { error: "当前密码不正确" }, 403);
        }
        await pool.query("UPDATE users SET nickname = ?, password_hash = ? WHERE id = ?", [nick, hashPassword(newPassword), user.userId]);
      } else {
        await pool.query("UPDATE users SET nickname = ? WHERE id = ?", [nick, user.userId]);
      }
      return jsonResponse(res, { user: { id: user.userId, username: user.username, nickname: nick, role: user.role }, message: "资料已更新" });
    }

    // Avatar upload
    if (urlPath === "/api/avatar" && method === "POST") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      try {
        const parts = await parseMultipart(req);
        const filePart = parts.file;
        if (!filePart || !filePart.data) return jsonResponse(res, { error: "请选择图片" }, 400);
        const ext = path.extname(filePart.filename || "").toLowerCase();
        if (![".jpg", ".jpeg", ".png"].includes(ext)) return jsonResponse(res, { error: "仅支持 JPG/PNG" }, 400);
        if (filePart.data.length > 2 * 1024 * 1024) return jsonResponse(res, { error: "头像最大 2MB" }, 400);
        const uniqueName = "av-" + crypto.randomBytes(12).toString("hex") + ext;
        fs.writeFileSync(path.join(UPLOAD_DIR, uniqueName), filePart.data);
        const avatarUrl = "/uploads/" + uniqueName;
        await pool.query("UPDATE users SET avatar_url = ? WHERE id = ?", [avatarUrl, user.userId]);
        return jsonResponse(res, { avatar_url: avatarUrl });
      } catch (e) {
        return jsonResponse(res, { error: e.message || "上传失败" }, 500);
      }
    }

    // Set built-in avatar
    if (urlPath === "/api/avatar/builtin" && method === "POST") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      const { avatar } = await parseBody(req);
      const allowed = ["stamp-yi", "stamp-cloud", "stamp-wall", "stamp-star", "stamp-book", "stamp-pen"];
      if (!allowed.includes(avatar)) return jsonResponse(res, { error: "无效头像" }, 400);
      const avatarUrl = "/avatars/" + avatar + ".svg";
      await pool.query("UPDATE users SET avatar_url = ? WHERE id = ?", [avatarUrl, user.userId]);
      return jsonResponse(res, { avatar_url: avatarUrl });
    }

    // User profile (public) — unified handler
    const userProfileMatch = urlPath.match(/^\/api\/users\/(\d+)$/);
    if (userProfileMatch && method === "GET") {
      const userId = parseInt(userProfileMatch[1]);
      const viewer = await getAuthUser(req);
      const own = viewer && viewer.userId === userId;
      const [[profile]] = await pool.query(
        "SELECT id, username, nickname, avatar_url, bio, role, entry_count, created_at FROM users WHERE id = ? AND status = 'active'", [userId]
      );
      if (!profile) return jsonResponse(res, { error: "用户不存在" }, 404);
      const [entries] = await pool.query(
        `SELECT id, keyword, category, story, image_url, likes, comment_count, is_seed, status, reject_reason, created_at FROM entries WHERE user_id = ? ${own ? "" : "AND status = 'published'"} ORDER BY created_at DESC LIMIT 100`, [userId]
      );
      const [[{ totalLikes }]] = await pool.query(
        "SELECT COALESCE(SUM(likes), 0) as totalLikes FROM entries WHERE user_id = ? AND status = 'published'", [userId]
      );
      // Don't expose username to others
      if (!own) delete profile.username;
      return jsonResponse(res, { user: profile, entries, totalLikes, isSelf: !!own });
    }

    // Favorites
    if (urlPath === "/api/favorites" && method === "GET") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      const [rows] = await pool.query(
        "SELECT e.id, e.keyword, e.category, e.story, e.image_url, e.likes, e.comment_count, e.created_at, u.nickname FROM favorites f JOIN entries e ON f.entry_id = e.id JOIN users u ON e.user_id = u.id WHERE f.user_id = ? ORDER BY f.created_at DESC", [user.userId]
      );
      return jsonResponse(res, { entries: rows });
    }
    const favMatch = urlPath.match(/^\/api\/entries\/(\d+)\/favorite$/);
    if (favMatch && method === "POST") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      const entryId = parseInt(favMatch[1]);
      const { action } = await parseBody(req);
      if (action === "add") {
        try { await pool.query("INSERT INTO favorites (user_id, entry_id) VALUES (?, ?)", [user.userId, entryId]); }
        catch (e) { if (e.code !== "ER_DUP_ENTRY") throw e; }
        return jsonResponse(res, { favorited: true });
      } else if (action === "remove") {
        await pool.query("DELETE FROM favorites WHERE user_id = ? AND entry_id = ?", [user.userId, entryId]);
        return jsonResponse(res, { favorited: false });
      }
      return jsonResponse(res, { error: "无效操作" }, 400);
    }
    const isFavMatch = urlPath.match(/^\/api\/entries\/(\d+)\/favorited$/);
    if (isFavMatch && method === "GET") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { favorited: false });
      const entryId = parseInt(isFavMatch[1]);
      const [rows] = await pool.query("SELECT id FROM favorites WHERE user_id = ? AND entry_id = ?", [user.userId, entryId]);
      return jsonResponse(res, { favorited: !!rows.length });
    }

    // Entries endpoints
    if (urlPath === "/api/entries" && method === "GET") {
      const url = new URL(req.url, `http://${req.headers.host}`);
      const page = parseInt(url.searchParams.get("page")) || 1;
      const limit = Math.min(parseInt(url.searchParams.get("limit")) || 20, 50);
      const offset = (page - 1) * limit;
      const category = url.searchParams.get("category");
      const search = url.searchParams.get("search");
      const sort = url.searchParams.get("sort") || "latest";

      let where = "WHERE e.status = 'published'";
      const params = [];
      if (category && category !== "all") {
        where += " AND e.category = ?";
        params.push(category);
      }
      if (search) {
        where += " AND (e.keyword LIKE ? OR e.story LIKE ?)";
        params.push(`%${search}%`, `%${search}%`);
      }

      // Search by author name too
      if (search) {
        where = where.replace("AND (e.keyword LIKE ? OR e.story LIKE ?)", "AND (e.keyword LIKE ? OR e.story LIKE ? OR u.nickname LIKE ?)");
        params.push(`%${search}%`);
      }

      const orderBy = sort === "hot" ? "ORDER BY e.likes DESC, e.comment_count DESC" : "ORDER BY e.created_at DESC";

      const [countRows] = await pool.query(`SELECT COUNT(*) as total FROM entries e JOIN users u ON e.user_id = u.id ${where}`, params);
      const [rows] = await pool.query(
        `SELECT e.*, u.nickname, u.avatar_url FROM entries e JOIN users u ON e.user_id = u.id ${where} ${orderBy} LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      );

      return jsonResponse(res, { entries: rows, total: countRows[0].total, page, limit });
    }

    if (urlPath === "/api/entries" && method === "POST") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);

      const { keyword, story, image_url, category, prompt_id } = await parseBody(req);
      if (!keyword || keyword.trim().length === 0) {
        return jsonResponse(res, { error: "关键词不能为空" }, 400);
      }
      const kw = String(keyword).trim();
      if (kw.length > 20) return jsonResponse(res, { error: "关键词最多20字" }, 400);
      if (typeof story === "string" && story.length > 20000) {
        return jsonResponse(res, { error: "故事最多20000字" }, 400);
      }
      const validCats = ["活动", "学习", "社团", "生活", "心情", "其他"];
      const cat = validCats.includes(category) ? category : "其他";
      const img = (typeof image_url === "string" && image_url.startsWith("/uploads/") && !image_url.includes(".."))
        ? image_url : null;

      // Validate prompt_id if provided (must be today's daily prompt)
      let validPromptId = null;
      if (prompt_id) {
        const pid = parseInt(prompt_id, 10);
        if (pid > 0) {
          const [dpRows] = await pool.query("SELECT id FROM daily_prompts WHERE id = ? AND prompt_date = CURDATE()", [pid]);
          if (dpRows.length) validPromptId = pid;
        }
      }

      // Check if new user (first 3 entries need review)
      const [userRows] = await pool.query("SELECT entry_count FROM users WHERE id = ?", [user.userId]);
      const entryCount = userRows[0]?.entry_count || 0;
      const status = entryCount < 3 ? "pending" : "published";

      const [result] = await pool.query(
        "INSERT INTO entries (user_id, keyword, story, image_url, category, status, prompt_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [user.userId, kw, typeof story === "string" ? story : "", img, cat, status, validPromptId]
      );
      
      // Update user entry count
      await pool.query("UPDATE users SET entry_count = entry_count + 1 WHERE id = ?", [user.userId]);

      // Notify admins of new pending entry
      if (status === "pending") {
        const [admins] = await pool.query("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
        for (const a of admins) {
          await pool.query("INSERT INTO notifications (user_id, type, actor_id, entry_id, content) VALUES (?, ?, ?, ?, ?)", [a.id, "new_pending", user.userId, result.insertId, kw]).catch(() => {});
        }
      }

      return jsonResponse(res, { 
        id: result.insertId, 
        status,
        message: status === "pending" ? "发布成功，等待审核" : "发布成功"
      }, 201);
    }

    // Single entry detail
    const entryMatch = urlPath.match(/^\/api\/entries\/(\d+)$/);
    if (entryMatch && method === "GET") {
      const entryId = parseInt(entryMatch[1]);
      const viewer = await getAuthUser(req);
      const [rows] = await pool.query(
        "SELECT e.*, u.nickname, u.avatar_url FROM entries e JOIN users u ON e.user_id = u.id WHERE e.id = ? AND (e.status = 'published' OR e.user_id = ?)",
        [entryId, viewer ? viewer.userId : 0]
      );
      if (!rows.length) return jsonResponse(res, { error: "词条不存在" }, 404);
      return jsonResponse(res, { entry: rows[0] });
    }

    if (entryMatch && method === "DELETE") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      const entryId = parseInt(entryMatch[1]);
      const [rows] = await pool.query("SELECT id, user_id FROM entries WHERE id = ?", [entryId]);
      if (!rows.length) return jsonResponse(res, { error: "词条不存在" }, 404);
      if (rows[0].user_id !== user.userId && user.role !== "admin") {
        return jsonResponse(res, { error: "只能删除自己的词条" }, 403);
      }
      await pool.query("DELETE FROM likes WHERE entry_id = ?", [entryId]);
      await pool.query("DELETE FROM comments WHERE entry_id = ?", [entryId]);
      await pool.query("DELETE FROM entries WHERE id = ?", [entryId]);
      await pool.query("UPDATE users SET entry_count = GREATEST(0, entry_count - 1) WHERE id = ?", [rows[0].user_id]);
      return jsonResponse(res, { message: "词条已删除" });
    }

    // Like/unlike
    const likeMatch = urlPath.match(/^\/api\/entries\/(\d+)\/like$/);
    if (likeMatch && method === "POST") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      const entryId = parseInt(likeMatch[1]);
      const [entryRows] = await pool.query("SELECT id FROM entries WHERE id = ? AND status = 'published'", [entryId]);
      if (!entryRows.length) return jsonResponse(res, { error: "词条不存在" }, 404);

      // Toggle like
      const [existing] = await pool.query("SELECT id FROM likes WHERE entry_id = ? AND user_id = ?", [entryId, user.userId]);
      if (existing.length) {
        await pool.query("DELETE FROM likes WHERE entry_id = ? AND user_id = ?", [entryId, user.userId]);
        await pool.query("UPDATE entries SET likes = GREATEST(0, likes - 1) WHERE id = ?", [entryId]);
        return jsonResponse(res, { liked: false });
      } else {
        await pool.query("INSERT INTO likes (entry_id, user_id) VALUES (?, ?)", [entryId, user.userId]);
        await pool.query("UPDATE entries SET likes = likes + 1 WHERE id = ?", [entryId]);
        // Notify entry author
        const [[entryOwner]] = await pool.query("SELECT user_id FROM entries WHERE id = ?", [entryId]);
        if (entryOwner && entryOwner.user_id !== user.userId) {
          await pool.query("INSERT INTO notifications (user_id, type, actor_id, entry_id, content) VALUES (?, ?, ?, ?, ?)", [entryOwner.user_id, "like", user.userId, entryId, ""]).catch(() => {});
        }
        return jsonResponse(res, { liked: true });
      }
    }

    // Comments (with threading support)
    const commentMatch = urlPath.match(/^\/api\/entries\/(\d+)\/comments$/);
    if (commentMatch) {
      const entryId = parseInt(commentMatch[1]);
      if (method === "GET") {
        const [rows] = await pool.query(
          "SELECT c.*, u.nickname, u.avatar_url FROM comments c JOIN users u ON c.user_id = u.id WHERE c.entry_id = ? ORDER BY c.parent_id IS NULL DESC, c.parent_id ASC, c.created_at ASC",
          [entryId]
        );
        return jsonResponse(res, { comments: rows });
      }
      if (method === "POST") {
        const user = await getAuthUser(req);
        if (!user) return jsonResponse(res, { error: "请先登录才能评论" }, 401);
        const [entryRows] = await pool.query("SELECT id FROM entries WHERE id = ? AND status = 'published'", [entryId]);
        if (!entryRows.length) return jsonResponse(res, { error: "词条不存在" }, 404);
        const { content, parentId } = await parseBody(req);
        if (!content || content.trim().length === 0) {
          return jsonResponse(res, { error: "评论内容不能为空" }, 400);
        }
        if (content.trim().length > 500) {
          return jsonResponse(res, { error: "评论最多500字" }, 400);
        }
        // Validate parentId: must exist, belong to same entry, and be a top-level comment (one level deep)
        let validParentId = null;
        if (parentId) {
          const [pRows] = await pool.query("SELECT id, parent_id FROM comments WHERE id = ? AND entry_id = ?", [parentId, entryId]);
          if (pRows.length && !pRows[0].parent_id) validParentId = parentId; // only reply to top-level
        }
        const [result] = await pool.query(
          "INSERT INTO comments (entry_id, user_id, content, parent_id) VALUES (?, ?, ?, ?)",
          [entryId, user.userId, content.trim(), validParentId]
        );
        await pool.query("UPDATE entries SET comment_count = comment_count + 1 WHERE id = ?", [entryId]);

        // Create notification for entry author (if not self)
        const [[entryOwner]] = await pool.query("SELECT user_id FROM entries WHERE id = ?", [entryId]);
        if (entryOwner && entryOwner.user_id !== user.userId) {
          const snippet = content.trim().substring(0, 50);
          await pool.query(
            "INSERT INTO notifications (user_id, type, actor_id, entry_id, comment_id, content) VALUES (?, ?, ?, ?, ?, ?)",
            [entryOwner.user_id, validParentId ? "reply" : "comment", user.userId, entryId, result.insertId, snippet]
          ).catch(() => {});
        }
        // Notify parent comment author on reply
        if (validParentId) {
          const [[parentComment]] = await pool.query("SELECT user_id FROM comments WHERE id = ?", [validParentId]);
          if (parentComment && parentComment.user_id !== user.userId && parentComment.user_id !== entryOwner?.user_id) {
            await pool.query(
              "INSERT INTO notifications (user_id, type, actor_id, entry_id, comment_id, content) VALUES (?, ?, ?, ?, ?, ?)",
              [parentComment.user_id, "reply", user.userId, entryId, result.insertId, content.trim().substring(0, 50)]
            ).catch(() => {});
          }
        }

        return jsonResponse(res, { id: result.insertId, parentId: validParentId, message: "评论成功" }, 201);
      }
    }

    // Delete own comment
    const delCommentMatch = urlPath.match(/^\/api\/comments\/(\d+)$/);
    if (delCommentMatch && method === "DELETE") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      const commentId = parseInt(delCommentMatch[1]);
      const [rows] = await pool.query("SELECT id, user_id, entry_id FROM comments WHERE id = ?", [commentId]);
      if (!rows.length) return jsonResponse(res, { error: "评论不存在" }, 404);
      if (rows[0].user_id !== user.userId && user.role !== "admin") return jsonResponse(res, { error: "只能删除自己的评论" }, 403);
      // Count replies to delete too
      const [replies] = await pool.query("SELECT id FROM comments WHERE parent_id = ?", [commentId]);
      const totalDel = 1 + replies.length;
      await pool.query("DELETE FROM comments WHERE id = ? OR parent_id = ?", [commentId, commentId]);
      await pool.query("UPDATE entries SET comment_count = GREATEST(0, comment_count - ?) WHERE id = ?", [totalDel, rows[0].entry_id]);
      return jsonResponse(res, { message: "评论已删除" });
    }

    // Report endpoint
    if (urlPath === "/api/reports" && method === "POST") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      const { targetType, targetId, reason } = await parseBody(req);
      if (!targetType || !targetId || !reason) return jsonResponse(res, { error: "请填写举报信息" }, 400);
      if (!["entry", "comment", "user"].includes(targetType)) return jsonResponse(res, { error: "无效举报类型" }, 400);
      if (reason.length > 500) return jsonResponse(res, { error: "举报原因最多500字" }, 400);
      try {
        await pool.query("INSERT INTO reports (reporter_id, target_type, target_id, reason) VALUES (?, ?, ?, ?)", [user.userId, targetType, targetId, reason.trim()]);
      } catch (e) { /* allow duplicate reports */ }
      return jsonResponse(res, { message: "举报已提交，管理员会尽快处理" });
    }

    // Cloud words (for word cloud view)
    if (urlPath === "/api/cloud" && method === "GET") {
      const [rows] = await pool.query(
        "SELECT keyword, SUM(likes + comment_count + 1) as score, SUBSTRING_INDEX(GROUP_CONCAT(category ORDER BY likes + comment_count DESC), ',', 1) as category FROM entries WHERE status = 'published' GROUP BY keyword ORDER BY score DESC LIMIT 100"
      );
      return jsonResponse(res, { words: rows });
    }

    // Admin endpoints
    if (urlPath === "/api/admin/pending" && method === "GET") {
      const user = await getAuthUser(req);
      if (!user || user.role !== "admin") return jsonResponse(res, { error: "需要管理员权限" }, 403);
      
      const [rows] = await pool.query(
        "SELECT e.*, u.nickname FROM entries e JOIN users u ON e.user_id = u.id WHERE e.status = 'pending' ORDER BY e.created_at ASC"
      );
      return jsonResponse(res, { entries: rows });
    }

    const reviewMatch = urlPath.match(/^\/api\/admin\/entries\/(\d+)\/review$/);
    if (reviewMatch && method === "POST") {
      const user = await getAuthUser(req);
      if (!user || user.role !== "admin") return jsonResponse(res, { error: "需要管理员权限" }, 403);
      
      const entryId = parseInt(reviewMatch[1]);
      const { action, reason } = await parseBody(req);
      
      if (action === "approve") {
        await pool.query("UPDATE entries SET status = 'published', reject_reason = NULL WHERE id = ?", [entryId]);
        await logOperation(user.userId, "approve_entry", "entry", entryId, "");
        return jsonResponse(res, { message: "已通过" });
      } else if (action === "reject") {
        await pool.query("UPDATE entries SET status = 'rejected', reject_reason = ? WHERE id = ?", [reason || "", entryId]);
        await logOperation(user.userId, "reject_entry", "entry", entryId, reason || "");
        return jsonResponse(res, { message: "已拒绝" });
      }
      return jsonResponse(res, { error: "无效操作" }, 400);
    }

    // Notifications
    if (urlPath === "/api/notifications" && method === "GET") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      const urlObj = new URL(req.url, `http://${req.headers.host}`);
      const limit = Math.min(parseInt(urlObj.searchParams.get("limit") || "50", 10), 100);
      const [rows] = await pool.query(
        "SELECT n.*, u.nickname as actor_name, e.keyword as entry_keyword FROM notifications n LEFT JOIN users u ON n.actor_id = u.id LEFT JOIN entries e ON n.entry_id = e.id WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT ?",
        [user.userId, limit]
      );
      // Build link and content for each notification
      const notifs = rows.map((n) => {
        let link = "";
        let content = n.content || "";
        if (n.type === "like" && n.entry_id) {
          link = `#entry/${n.entry_id}`;
          content = content || `${n.actor_name || "有人"} 赞了你的词条「${n.entry_keyword || ""}」`;
        } else if (n.type === "comment" && n.entry_id) {
          link = `#entry/${n.entry_id}`;
          content = content || `${n.actor_name || "有人"} 评论了你的词条「${n.entry_keyword || ""}」`;
        } else if (n.type === "new_pending") {
          link = "#admin";
          content = content || `有新词条「${n.entry_keyword || ""}」待审核`;
        } else if (n.type === "approved" && n.entry_id) {
          link = `#entry/${n.entry_id}`;
          content = content || `你的词条「${n.entry_keyword || ""}」已通过审核`;
        } else if (n.type === "rejected" && n.entry_id) {
          link = `#entry/${n.entry_id}`;
          content = content || `你的词条「${n.entry_keyword || ""}」未通过审核`;
        }
        return { ...n, link, content };
      });
      return jsonResponse(res, { notifications: notifs });
    }
    if (urlPath === "/api/notifications/unread-count" && method === "GET") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      const [[{count}]] = await pool.query("SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0", [user.userId]);
      return jsonResponse(res, { count });
    }
    if (urlPath === "/api/notifications/read-all" && method === "POST") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      await pool.query("UPDATE notifications SET is_read = 1 WHERE user_id = ?", [user.userId]);
      return jsonResponse(res, { ok: true });
    }
    const notifReadMatch = urlPath.match(/^\/api\/notifications\/(\d+)\/read$/);
    if (notifReadMatch && method === "POST") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      const nid = parseInt(notifReadMatch[1], 10);
      await pool.query("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?", [nid, user.userId]);
      return jsonResponse(res, { ok: true });
    }
    if (urlPath === "/api/notifications/read" && method === "POST") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      await pool.query("UPDATE notifications SET is_read = 1 WHERE user_id = ?", [user.userId]);
      return jsonResponse(res, { ok: true });
    }

    // Admin: reports list
    if (urlPath === "/api/admin/reports" && method === "GET") {
      const user = await getAuthUser(req);
      if (!user || user.role !== "admin") return jsonResponse(res, { error: "需要管理员权限" }, 403);
      const [rows] = await pool.query(
        "SELECT r.*, u.nickname as reporter_name FROM reports r JOIN users u ON r.reporter_id = u.id ORDER BY r.status = 'pending' DESC, r.created_at DESC LIMIT 100"
      );
      return jsonResponse(res, { reports: rows });
    }
    const resolveReportMatch = urlPath.match(/^\/api\/admin\/reports\/(\d+)\/resolve$/);
    if (resolveReportMatch && method === "POST") {
      const user = await getAuthUser(req);
      if (!user || user.role !== "admin") return jsonResponse(res, { error: "需要管理员权限" }, 403);
      const reportId = parseInt(resolveReportMatch[1]);
      const { action, note } = await parseBody(req);
      await pool.query("UPDATE reports SET status = ?, admin_note = ?, resolved_at = NOW() WHERE id = ?", [action === "dismiss" ? "dismissed" : "resolved", note || "", reportId]);
      await logOperation(user.userId, "resolve_report", "report", reportId, action);
      return jsonResponse(res, { message: "已处理" });
    }

    // Admin: comments list
    if (urlPath === "/api/admin/comments" && method === "GET") {
      const user = await getAuthUser(req);
      if (!user || user.role !== "admin") return jsonResponse(res, { error: "需要管理员权限" }, 403);
      const [rows] = await pool.query(
        "SELECT c.*, u.nickname, e.keyword FROM comments c JOIN users u ON c.user_id = u.id JOIN entries e ON c.entry_id = e.id ORDER BY c.created_at DESC LIMIT 100"
      );
      return jsonResponse(res, { comments: rows });
    }

    // Admin: operation logs
    if (urlPath === "/api/admin/logs" && method === "GET") {
      const user = await getAuthUser(req);
      if (!user || user.role !== "admin") return jsonResponse(res, { error: "需要管理员权限" }, 403);
      const [rows] = await pool.query(
        "SELECT l.*, u.nickname as admin_name FROM operation_logs l JOIN users u ON l.admin_id = u.id ORDER BY l.created_at DESC LIMIT 100"
      );
      return jsonResponse(res, { logs: rows });
    }

    // ===== AI: 守墙人小忆 (一期) =====

    // AI availability check (public, for frontend to show/hide buttons)
    if (urlPath === "/api/ai/status" && method === "GET") {
      return jsonResponse(res, { available: ai.isAvailable() });
    }

    // AI: suggest word candidates
    if (urlPath === "/api/ai/suggest-word" && method === "POST") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      if (!ai.isAvailable()) return jsonResponse(res, { error: "小忆今天休息了" }, 503);

      const body = await parseBody(req);
      const story = (body.story || "").trim();
      if (story.length < 4) return jsonResponse(res, { error: "先随便写一句那天发生了什么" }, 400);
      if (story.length > 500) return jsonResponse(res, { error: "只取前500字就好" }, 400);

      // Check per-user daily limit
      const [[{ cnt: userCnt }]] = await pool.query(
        "SELECT COUNT(*) as cnt FROM ai_usage_logs WHERE user_id = ? AND created_at >= CURDATE()",
        [user.userId]
      );
      if (userCnt >= ai.USER_DAILY_LIMIT) return jsonResponse(res, { error: "今天想太多次啦，明天再来" }, 429);

      // Check global daily limit
      const [[{ cnt: globalCnt }]] = await pool.query(
        "SELECT COUNT(*) as cnt FROM ai_usage_logs WHERE created_at >= CURDATE()"
      );
      if (globalCnt >= ai.DAILY_LIMIT) return jsonResponse(res, { error: "小忆今天休息了" }, 503);

      try {
        // Get existing keywords to avoid duplicates
        const [existingRows] = await pool.query("SELECT DISTINCT keyword FROM entries WHERE status = 'published' LIMIT 200");
        const existingWords = existingRows.map(r => r.keyword);

        const result = await ai.suggestWord(story, existingWords);
        // Log usage only on success
        await pool.query("INSERT INTO ai_usage_logs (user_id, feature) VALUES (?, ?)", [user.userId, "suggest-word"]);
        return jsonResponse(res, result);
      } catch (e) {
        console.error("AI suggest-word error:", e.message);
        return jsonResponse(res, { error: "小忆这会儿没想出来，你先自己写，或者再点一次" }, 503);
      }
    }

    // AI: polish story
    if (urlPath === "/api/ai/polish-story" && method === "POST") {
      const user = await getAuthUser(req);
      if (!user) return jsonResponse(res, { error: "请先登录" }, 401);
      if (!ai.isAvailable()) return jsonResponse(res, { error: "小忆今天休息了" }, 503);

      const body = await parseBody(req);
      const story = (body.story || "").trim();
      if (story.length < 20) return jsonResponse(res, { error: "再多写两句，我才顺得动" }, 400);
      if (story.length > 2000) return jsonResponse(res, { error: "太长了，小忆顺不动，可以分段贴" }, 400);

      // Check per-user daily limit
      const [[{ cnt: userCnt }]] = await pool.query(
        "SELECT COUNT(*) as cnt FROM ai_usage_logs WHERE user_id = ? AND created_at >= CURDATE()",
        [user.userId]
      );
      if (userCnt >= ai.USER_DAILY_LIMIT) return jsonResponse(res, { error: "今天想太多次啦，明天再来" }, 429);

      // Check global daily limit
      const [[{ cnt: globalCnt }]] = await pool.query(
        "SELECT COUNT(*) as cnt FROM ai_usage_logs WHERE created_at >= CURDATE()"
      );
      if (globalCnt >= ai.DAILY_LIMIT) return jsonResponse(res, { error: "小忆今天休息了" }, 503);

      try {
        const result = await ai.polishStory(story);
        await pool.query("INSERT INTO ai_usage_logs (user_id, feature) VALUES (?, ?)", [user.userId, "polish-story"]);
        return jsonResponse(res, result);
      } catch (e) {
        console.error("AI polish-story error:", e.message);
        return jsonResponse(res, { error: "小忆这会儿没想出来，你先自己写，或者再点一次" }, 503);
      }
    }

    // ===== 每日一词 (二期) =====

    // Public: get today's daily prompt + response count
    if (urlPath === "/api/daily-prompt" && method === "GET") {
      const [rows] = await pool.query("SELECT * FROM daily_prompts WHERE prompt_date = CURDATE() LIMIT 1");
      let prompt;
      if (rows.length) {
        prompt = rows[0];
      } else {
        // Fallback: season-aware pool, rotate by day-of-year (December uses day-of-month for festive late-month words)
        const now = new Date();
        const startOfYear = new Date(now.getFullYear(), 0, 0);
        const dayOfYear = Math.floor((now - startOfYear) / 86400000);
        const month = now.getMonth() + 1;
        const pool = getDailyPool(month);
        const dayIdx = month === 12 ? now.getDate() : dayOfYear;
        const idx = dayIdx % pool.length;
        const fallback = pool[idx];
        prompt = { id: null, word: fallback.word, question: fallback.question, source: "pool", prompt_date: now.toISOString().slice(0, 10) };
      }
      // Count responses for this prompt today
      let responseCount = 0;
      if (prompt.id) {
        const [[{ cnt }]] = await pool.query(
          "SELECT COUNT(*) as cnt FROM entries WHERE prompt_id = ? AND created_at >= CURDATE()",
          [prompt.id]
        );
        responseCount = cnt;
      }
      return jsonResponse(res, { ...prompt, response_count: responseCount });
    }

    // Admin: generate 3 AI candidate prompts (no save)
    if (urlPath === "/api/admin/daily-prompt/generate" && method === "POST") {
      const user = await getAuthUser(req);
      if (!user || user.role !== "admin") return jsonResponse(res, { error: "需要管理员权限" }, 403);
      if (!ai.isAvailable()) return jsonResponse(res, { error: "小忆今天休息了，请手动填写话题" }, 503);

      try {
        const result = await ai.generateDailyPrompts();
        return jsonResponse(res, result);
      } catch (e) {
        console.error("AI daily-prompt generate error:", e.message);
        return jsonResponse(res, { error: "小忆没想出来，试试手动填写吧" }, 503);
      }
    }

    // Admin: save a daily prompt for a specific date
    if (urlPath === "/api/admin/daily-prompt" && method === "POST") {
      const user = await getAuthUser(req);
      if (!user || user.role !== "admin") return jsonResponse(res, { error: "需要管理员权限" }, 403);

      const body = await parseBody(req);
      const word = String(body.word || "").trim();
      const question = String(body.question || "").trim();
      const dateStr = String(body.date || "").trim();
      const source = ["ai", "manual"].includes(body.source) ? body.source : "manual";

      if (!word || word.length > 20) return jsonResponse(res, { error: "词条名1-20字" }, 400);
      if (!question || question.length > 200) return jsonResponse(res, { error: "问题1-200字" }, 400);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return jsonResponse(res, { error: "日期格式应为 YYYY-MM-DD" }, 400);

      // Upsert: same date overwrites
      await pool.query(
        `INSERT INTO daily_prompts (prompt_date, word, question, source, created_by) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE word = VALUES(word), question = VALUES(question), source = VALUES(source), created_by = VALUES(created_by)`,
        [dateStr, word, question, source, user.userId]
      );
      return jsonResponse(res, { message: "话题已保存", date: dateStr });
    }

    // Admin: delete a daily prompt (so fallback shows)
    if (urlPath.match(/^\/api\/admin\/daily-prompt\/\d{4}-\d{2}-\d{2}$/) && method === "DELETE") {
      const user = await getAuthUser(req);
      if (!user || user.role !== "admin") return jsonResponse(res, { error: "需要管理员权限" }, 403);
      const dateStr = urlPath.split("/").pop();
      await pool.query("DELETE FROM daily_prompts WHERE prompt_date = ?", [dateStr]);
      return jsonResponse(res, { message: "已删除，首页将显示兜底话题" });
    }

    // ===== 墙边话 (三期) =====

    // Public: get cached AI note for an entry; trigger async generation if missing
    const aiNoteMatch = urlPath.match(/^\/api\/entries\/(\d+)\/ai-note$/);
    if (aiNoteMatch && method === "GET") {
      const entryId = parseInt(aiNoteMatch[1]);
      // Only published entries get notes
      const [entryRows] = await pool.query("SELECT id, keyword, story, category, comment_count FROM entries WHERE id = ? AND status = 'published'", [entryId]);
      if (!entryRows.length) return jsonResponse(res, { note: null });
      const entry = entryRows[0];

      const [noteRows] = await pool.query("SELECT * FROM entry_ai_notes WHERE entry_id = ?", [entryId]);
      if (noteRows.length) {
        const note = noteRows[0];
        // Check if comments grew by >= 5 since snapshot → regenerate async
        if (entry.comment_count - note.comment_count_snapshot >= 5) {
          generateEntryNoteAsync(entryId).catch(() => {});
        }
        let related = [];
        try { related = JSON.parse(note.related_json || "[]"); } catch {}
        // Enrich related entries with keyword from DB
        if (related.length > 0) {
          const ids = related.map(r => r.id).filter(id => id > 0);
          if (ids.length) {
            const [relRows] = await pool.query("SELECT id, keyword FROM entries WHERE id IN (?)", [ids]);
            const kwMap = {};
            relRows.forEach(r => { kwMap[r.id] = r.keyword; });
            related = related.map(r => ({ ...r, keyword: kwMap[r.id] || "" })).filter(r => r.keyword);
          }
        }
        return jsonResponse(res, { note: { summary: note.summary, question: note.question, related } });
      }

      // No cache: trigger async generation, return empty now
      generateEntryNoteAsync(entryId).catch(() => {});
      return jsonResponse(res, { note: null, generating: ai.isAvailable() });
    }

    // Admin: force regenerate AI note
    const regenMatch = urlPath.match(/^\/api\/admin\/entries\/(\d+)\/ai-note\/regenerate$/);
    if (regenMatch && method === "POST") {
      const user = await getAuthUser(req);
      if (!user || user.role !== "admin") return jsonResponse(res, { error: "需要管理员权限" }, 403);
      const entryId = parseInt(regenMatch[1]);
      const [entryRows] = await pool.query("SELECT id, keyword, story, category, comment_count FROM entries WHERE id = ? AND status = 'published'", [entryId]);
      if (!entryRows.length) return jsonResponse(res, { error: "词条不存在或未发布" }, 404);
      try {
        await generateEntryNoteAsync(entryId, true);
        return jsonResponse(res, { message: "墙边话已重新整理" });
      } catch (e) {
        console.error("AI note regenerate error:", e.message);
        return jsonResponse(res, { error: "小忆没整理出来，稍后再试" }, 503);
      }
    }

    // Stats endpoint
    if (urlPath === "/api/stats" && method === "GET") {
      const [[{userCount}]] = await pool.query("SELECT COUNT(*) as userCount FROM users WHERE status = 'active'");
      const [[{entryCount}]] = await pool.query("SELECT COUNT(*) as entryCount FROM entries WHERE status = 'published'");
      const [[{commentCount}]] = await pool.query("SELECT COUNT(*) as commentCount FROM comments");
      const [[{pendingCount}]] = await pool.query("SELECT COUNT(*) as pendingCount FROM entries WHERE status = 'pending'");
      const [[{reportCount}]] = await pool.query("SELECT COUNT(*) as reportCount FROM reports WHERE status = 'pending'");
      return jsonResponse(res, { users: userCount, entries: entryCount, comments: commentCount, pending: pendingCount, reports: reportCount });
    }

    return jsonResponse(res, { error: "Not Found" }, 404);

  } catch(e) {
    console.error("API Error:", e);
    return jsonResponse(res, { error: "服务器内部错误" }, 500);
  }
}

// Main request handler
async function handleRequest(req, res) {
  const urlPath = req.url.split("?")[0];

  // API routes
  if (urlPath.startsWith("/api/")) {
    return handleAPI(req, res, urlPath);
  }

  // Static files — whitelist only safe extensions and directories
  let filePath = urlPath === "/" ? "/index.html" : urlPath;

  // Normalize and prevent directory traversal (check boundary with separator)
  const fullPath = path.resolve(WEB_ROOT, "." + filePath);
  if (!fullPath.startsWith(WEB_ROOT + path.sep) && fullPath !== WEB_ROOT) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  // Whitelist: only serve known safe extensions
  const ext = path.extname(fullPath).toLowerCase();
  const allowedExts = new Set(Object.keys(mime));
  if (!allowedExts.has(ext)) {
    // If it looks like a file request with disallowed extension → 404
    if (ext) {
      res.writeHead(404);
      return res.end("Not Found");
    }
    // No extension (hash route or directory) → SPA fallback
    const indexPath = path.join(WEB_ROOT, "index.html");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return fs.createReadStream(indexPath).pipe(res);
  }

  // Whitelist directories: only root, /uploads/, /avatars/
  const relPath = path.relative(WEB_ROOT, fullPath);
  const firstDir = relPath.split(path.sep)[0];
  const allowedDirs = new Set(["uploads", "avatars", "sprites"]);
  if (relPath.includes(path.sep) && !allowedDirs.has(firstDir)) {
    res.writeHead(404);
    return res.end("Not Found");
  }

  try {
    const stat = fs.statSync(fullPath);
    if (stat.isFile()) {
      res.writeHead(200, {
        "Content-Type": mime[ext] || "application/octet-stream",
        "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=86400"
      });
      fs.createReadStream(fullPath).pipe(res);
    } else {
      // Directory → SPA fallback
      const indexPath = path.join(WEB_ROOT, "index.html");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      fs.createReadStream(indexPath).pipe(res);
    }
  } catch(e) {
    // File not found → SPA fallback for hash routes
    const indexPath = path.join(WEB_ROOT, "index.html");
    try {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      fs.createReadStream(indexPath).pipe(res);
    } catch(e2) {
      res.writeHead(404);
      res.end("Not Found");
    }
  }
}

async function main() {
  await initDB();
  
  const server = http.createServer(handleRequest);
  server.listen(PORT, () => {
    console.log(`🚀 Campus Board API server running on port ${PORT}`);
    console.log(`📁 Serving static files from: ${WEB_ROOT}`);
  });
}

main().catch(e => {
  console.error("Failed to start:", e);
  process.exit(1);
});
