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

// اتصال دیتابیس
async function db(table, params = "", method = "GET", body = null) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error("Supabase configuration missing");
  }

  const url = `${SUPABASE_URL}/rest/v1/${table}${params ? "?" + params : ""}`;

  const response = await fetch(url, {
    method,
    headers: {
      apikey
