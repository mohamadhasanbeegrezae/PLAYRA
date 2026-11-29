const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const path = require("path");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

app.use(express.json({ limit: "20kb" }));
app.use(express.static(__dirname));

const users = new Map();
const sessions = new Map();
const rooms = new Map();

function makeToken() {
  return crypto.randomBytes(32).toString("hex");
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function getUser(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ")
    ? header.slice(7)
    : "";

  const username = sessions.get(token);
  return username ? users.get(username) : null;
}

function safeUser(user) {
  return {
    username: user.username,
    vip: user.vip
  };
}

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/health", (req, res) => {
  res.json({ status: "ok", app: "PLAYRA" });
});

// ثبت نام
app.post("/api/auth/register", (req, res) => {
  const { username, password } = req.body || {};

  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    !/^[a-zA-Z0-9_]{3,20}$/.test(username) ||
    password.length < 8 ||
    password.length > 100
  ) {
    return res.status(400).json({
      error: "نام کاربری یا رمز عبور معتبر نیست."
    });
  }

  if (users.has(username)) {
    return res.status(409).json({
      error: "این نام کاربری قبلاً ثبت شده است."
    });
  }

  const salt = crypto.randomBytes(16).toString("hex");

  const user = {
    username,
    salt,
    passwordHash: hashPassword(password, salt),
    vip: false
  };

  users.set(username, user);

  const token = makeToken();
  sessions.set(token, username);

  res.json({
    token,
    user: safeUser(user)
  });
});

// ورود
app.post("/api/auth/login", (req, res) => {
  const { username, password } = req.body || {};
  const user = users.get(username);

  if (
    !user ||
    typeof password !== "string" ||
    hashPassword(password, user.salt) !== user.passwordHash
  ) {
    return res.status(401).json({
      error: "نام کاربری یا رمز عبور اشتباه است."
    });
  }

  const token = makeToken();
  sessions.set(token, username);

  res.json({
    token,
    user: safeUser(user)
  });
});

// اطلاعات کاربر
app.get("/api/me", (req, res) => {
  const user = getUser(req);

  if (!user) {
    return res.status(401).json({
      error: "ابتدا وارد حساب شو."
    });
  }

  res.json({ user: safeUser(user) });
});

// ورود به اتاق بازی
app.post("/api/games/join", (req, res) => {
  const user = getUser(req);

  if (!user) {
    return res.status(401).json({
      error: "ابتدا وارد حساب شو."
    });
  }

  const { game } = req.body || {};

  const allowedGames = [
    "hokm",
    "mafia",
    "backgammon",
    "name-family"
  ];

  if (!allowedGames.includes(game)) {
    return res.status(400).json({
      error: "این بازی معتبر نیست."
    });
  }

  if (game === "mafia" && !user.vip) {
    return res.status(403).json({
      error: "برای بازی مافیا اشتراک VIP لازم است."
    });
  }

  const roomId = game +
