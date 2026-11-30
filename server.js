const express = require("express");
const http = require("http");
const crypto = require("crypto");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 10000;
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

app.use(express.json({ limit: "20kb" }));
app.use(express.static(__dirname));

const rooms = new Map();

async function db(table, params = "", method = "GET", data = null) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error("Supabase settings missing");
  }

  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/${table}${params ? "?" + params : ""}`,
    {
      method,
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        "Content-Type": "application/json",
        Prefer: "return=representation"
      },
      body: data === null ? undefined : JSON.stringify(data)
    }
  );

  const result = await response.text();

  if (!response.ok) throw new Error(result);

  return result ? JSON.parse(result) : [];
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function makeToken() {
  return crypto.randomBytes(32).toString("hex");
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function safeUser(user) {
  return {
    username: user.username,
    vip: user.vip
  };
}

async function createSession(userId) {
  const token = makeToken();

  await db("playra_sessions", "", "POST", [{
    token_hash: hashToken(token),
    user_id: userId,
    expires_at: new Date(
      Date.now() + 30 * 24 * 60 * 60 * 1000
    ).toISOString()
  }]);

  return token;
}

async function getUser(req) {
  const header = req.headers.authorization || "";

  if (!header.startsWith("Bearer ")) return null;

  const token = header.slice(7);

  if (!/^[a-f0-9]{64}$/.test(token)) return null;

  const sessions = await db(
    "playra_sessions",
    `token_hash=eq.${hashToken(token)}&select=user_id,expires_at`
  );

  if (!sessions.length) return null;

  if (new Date(sessions[0].expires_at) <= new Date()) {
    await db(
      "playra_sessions",
      `token_hash=eq.${hashToken(token)}`,
      "DELETE"
    );
    return null;
  }

  const users = await db(
    "playra_users",
    `id=eq.${sessions[0].user_id}&select=id,username,vip`
  );

  return users[0] || null;
}

// صفحه اصلی
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

// سلامت سرور
app.get("/health", (req, res) => {
  res.json({ status: "ok", app: "PLAYRA" });
});

// ثبت نام
app.post("/api/auth/register", async (req, res) => {
  try {
    const { username, password } = req.body || {};

    if (
      typeof username !== "string" ||
      typeof password !== "string"
    ) {
      return res.status(400).json({
        error: "اطلاعات ثبت نام معتبر نیست."
      });
    }

    const name = username.trim().toLowerCase();

    if (!/^[a-z0-9_]{3,20}$/.test(name)) {
      return res.status(400).json({
        error: "نام کاربری باید ۳ تا ۲۰ حرف انگلیسی باشد."
      });
    }

    if (password.length < 8 || password.length > 100) {
      return res.status(400).json({
        error: "رمز عبور باید حداقل ۸ کاراکتر باشد."
      });
    }

    const salt = crypto.randomBytes(16).toString("hex");

    const users = await db(
      "playra_users",
      "",
      "POST",
      [{
        username: name,
        password_hash: hashPassword(password, salt),
        salt,
        vip: false
      }]
    );

    const user = users[0];
    const token = await createSession(user.id);

    res.status(201).json({
      token,
      user: safeUser(user)
    });

  } catch (error) {
    console.error("REGISTER:", error.message);

    if (error.message.includes("23505")) {
      return res.status(409).json({
        error: "این نام کاربری قبلاً ثبت شده است."
      });
    }

    res.status(500).json({
      error: "ثبت نام انجام نشد."
    });
  }
});

// ورود
app.post("/api/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body || {};

    if (
      typeof username !== "string" ||
      typeof password !== "string"
    ) {
      return res.status(400).json({
        error: "اطلاعات ورود معتبر نیست."
      });
    }

    const name = username.trim().toLowerCase();

    const users = await db(
      "playra_users",
      `username=eq.${encodeURIComponent(name)}&select=id,username,password_hash,salt,vip`
    );

    if (!users.length) {
      return res.status(401).json({
        error: "نام کاربری یا رمز عبور اشتباه است."
      });
    }

    const user = users[0];
    const calculated = hashPassword(password, user.salt);

    const valid = crypto.timingSafeEqual(
      Buffer.from(calculated, "hex"),
      Buffer.from(user.password_hash, "hex")
    );

    if (!valid) {
      return res.status(401).json({
        error: "نام کاربری یا رمز عبور اشتباه است."
      });
    }

    const token = await createSession(user.id);

    res.json({
      token,
      user: safeUser(user)
    });

  } catch (error) {
    console.error("LOGIN:", error.message);

    res.status(500).json({
      error: "ورود ناموفق بود."
    });
  }
});

// اطلاعات حساب
app.get("/api/me", async (req, res) => {
  try {
    const user = await getUser(req);

    if (!user) {
      return res.status(401).json({
        error: "ابتدا وارد حساب شو."
      });
    }

    res.json({ user: safeUser(user) });

  } catch (error) {
    console.error("ME:", error.message);
    res.status(500).json({ error: "خطای سرور." });
  }
});

// خروج
app.post("/api/auth/logout", async (req, res) => {
  try {
    const header = req.headers.authorization || "";

    if (header.startsWith("Bearer ")) {
      const token = header.slice(7);

      if (/^[a-f0-9]{64}$/.test(token)) {
        await db(
          "playra_sessions",
          `token_hash=eq.${hashToken(token)}`,
          "DELETE"
        );
      }
    }

    res.json({ success: true });

  } catch (error) {
    console.error("LOGOUT:", error.message);
    res.status(500).json({ error: "خطا در خروج." });
  }
});

// ورود به بازی
app.post("/api/games/join", async (req, res) => {
  try {
    const user = await getUser(req);

    if (!user) {
      return res.status(401).json({
        error: "ابتدا وارد حساب شو."
      });
    }

    const { game } = req.body || {};

    const allowed = [
      "hokm",
      "mafia",
      "backgammon",
      "name-family"
    ];

    if (!allowed.includes(game)) {
      return res.status(400).json({
        error: "بازی معتبر نیست."
      });
    }

    if (game === "mafia" && !user.vip) {
      return res.status(403).json({
        error: "برای بازی مافیا اشتراک VIP لازم است."
      });
    }

    const roomId = game + "-public";

    if (!rooms.has(roomId)) {
      rooms.set(roomId, new Set());
    }

    rooms.get(roomId).add(user.username);

    res.json({
      success: true,
      roomId,
      players: rooms.get(roomId).size
    });

  } catch (error) {
    console.error("GAME:", error.message);
    res.status(500).json({
      error: "ورود به بازی ناموفق بود."
    });
  }
});

// ارتباط آنلاین
io.on("connection", (socket) => {
  console.log("Player connected:", socket.id);

  socket.on("disconnect", () => {
    console.log("Player disconnected:", socket.id);
  });
});

// خطاهای سرور
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({
    error: "خطای داخلی سرور."
  });
});

// اجرای سرور
server.listen(PORT, "0.0.0.0", () => {
  console.log("PLAYRA running on port " + PORT);
});
