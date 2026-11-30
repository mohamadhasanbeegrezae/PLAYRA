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

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Supabase settings are missing!");
}

// اتصال دیتابیس
async function db(table, params = "", method = "GET", body = null) {
  const url = `${SUPABASE_URL}/rest/v1/${table}${params ? "?" + params : ""}`;

  const response = await fetch(url, {
    method,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: body === null ? undefined : JSON.stringify(body)
  });

  const result = await response.text();

  if (!response.ok) {
    throw new Error(result);
  }

  return result ? JSON.parse(result) : [];
}

// رمزنگاری رمز عبور
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

// ساخت توکن
function makeToken() {
  return crypto.randomBytes(32).toString("hex");
}

// هش توکن
function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// اطلاعات عمومی کاربر
function safeUser(user) {
  return {
    username: user.username,
    vip: user.vip
  };
}

// دریافت کاربر
async function getUser(req) {
  const header = req.headers.authorization || "";

  if (!header.startsWith("Bearer ")) return null;

  const token = header.slice(7);

  if (!/^[a-f0-9]{64}$/.test(token)) return null;

  const sessions = await db(
    "playra_sessions",
    `token_hash
