require("dotenv").config();

const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const DATA_DIR = path.join(__dirname, "data");
fs.mkdirSync(DATA_DIR, { recursive: true });

if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

const db = new Database(path.join(DATA_DIR, "mikey-clinic.sqlite"));
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    service TEXT NOT NULL,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    message TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Pending',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL
  );
`);

const adminUsername = process.env.ADMIN_USERNAME || "admin";
const adminPassword = process.env.ADMIN_PASSWORD;
if (!adminPassword || adminPassword === "ChangeThisPassword123!") {
  console.warn("WARNING: Set a unique ADMIN_PASSWORD in your .env before deployment.");
}
const existingAdmin = db.prepare("SELECT id FROM admins WHERE username = ?").get(adminUsername);
if (!existingAdmin && adminPassword) {
  const hash = bcrypt.hashSync(adminPassword, 12);
  db.prepare("INSERT INTO admins (username, password_hash) VALUES (?, ?)").run(adminUsername, hash);
}

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'"],
      frameAncestors: ["'self'", "*"]
    }
  },
  crossOriginEmbedderPolicy: false
}));
app.use(express.json({ limit: "30kb" }));
app.use(express.urlencoded({ extended: false, limit: "10kb" }));
app.use(session({
  name: "mikey_admin_session",
  secret: process.env.SESSION_SECRET || "development-only-change-this-secret",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 8 * 60 * 60 * 1000
  }
}));

const chatLimiter = rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
const bookingLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false });

app.use(express.static(path.join(__dirname, "public"), { index: false }));

const clinic = {
  name: "MIKEY CLINIC",
  tagline: "Your Smile, Our Priority!",
  cityAddress: "Agartala, Tripura, India",
  exactAddress: process.env.CLINIC_EXACT_ADDRESS || "",
  phone: "+91 9233408628",
  hours: process.env.CLINIC_OPENING_HOURS || "",
  services: [
    { name: "Dental Checkup", price: 200 },
    { name: "Teeth Cleaning", price: 800 },
    { name: "Teeth Whitening", price: 2500 },
    { name: "Tooth Extraction", price: 700 },
    { name: "Root Canal Treatment", price: 3000 },
    { name: "Dental Consultation", price: 200 }
  ]
};

function cleanText(value, max = 500) {
  return String(value || "").trim().replace(/[<>]/g, "").slice(0, max);
}
function isValidDate(date) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= new Date().toISOString().slice(0, 10);
}
function requireAdmin(req, res, next) {
  if (!req.session.adminId) return res.status(401).json({ error: "Please log in." });
  next();
}
function saveConversation(sessionId, role, message) {
  db.prepare("INSERT INTO conversations (session_id, role, message) VALUES (?, ?, ?)")
    .run(sessionId, role, cleanText(message, 3000));
}

app.get("/", (req, res) => res.sendFile(path.join(__dirname, "public", "demo.html")));
app.get("/widget", (req, res) => res.sendFile(path.join(__dirname, "public", "widget.html")));
app.get("/embed.js", (req, res) => {
  res.type("application/javascript").send(`
(function () {
  if (document.getElementById("mikey-clinic-chat-frame")) return;
  var frame = document.createElement("iframe");
  frame.id = "mikey-clinic-chat-frame";
  frame.title = "MIKEY CLINIC AI Receptionist";
  frame.src = ${JSON.stringify(BASE_URL + "/widget")};
  frame.style.cssText = "position:fixed;right:20px;bottom:20px;width:82px;height:82px;border:0;z-index:2147483000;background:transparent;";
  frame.setAttribute("allow", "clipboard-write");
  document.body.appendChild(frame);
})();
  `);
});

app.get("/api/clinic", (req, res) => res.json(clinic));

app.post("/api/chat", chatLimiter, async (req, res) => {
  const message = cleanText(req.body.message, 1500);
  const sessionId = cleanText(req.body.sessionId, 100);
  const history = Array.isArray(req.body.history) ? req.body.history.slice(-8) : [];
  if (!message || !sessionId) return res.status(400).json({ error: "Message and session ID are required." });

  saveConversation(sessionId, "user", message);

  if (!process.env.ANTHROPIC_API_KEY) {
    const reply = fallbackReply(message);
    saveConversation(sessionId, "assistant", reply);
    return res.json({ reply, mode: "fallback" });
  }

  const systemPrompt = `
You are MIKEY AI, the virtual receptionist for ${clinic.name}.
Tagline: ${clinic.tagline}
Location: ${clinic.exactAddress || clinic.cityAddress}
Phone: ${clinic.phone}
Hours: ${clinic.hours || "Not provided; ask the patient to call the clinic."}
Services and DEMO estimated prices (INR): ${clinic.services.map(s => `${s.name}: ₹${s.price}`).join("; ")}.
These prices are unverified demo estimates. Always say final charges depend on the dentist's examination and actual treatment needs.
Speak politely and briefly. Support English, Hindi and Hinglish; reply in the patient's language.
Help explain services and collect appointment request details, but do not claim a booking is confirmed.
Do not diagnose, prescribe medicines, recommend a specific treatment as medically necessary, or guarantee results.
For severe pain, facial swelling, uncontrolled bleeding, fever with dental symptoms, difficulty breathing or swallowing, advise urgent in-person professional care; difficulty breathing/swallowing requires emergency care.
Do not ask for detailed medical history or unnecessary sensitive information.
If asked for exact address or opening hours and those are not provided, say they have not been confirmed and provide the phone number.
This is general information, not a substitute for a dentist's examination.
`;
  try {
    const messages = history
      .filter(m => m && ["user", "assistant"].includes(m.role))
      .map(m => ({ role: m.role, content: cleanText(m.content, 1500) }));
    messages.push({ role: "user", content: message });

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest",
        max_tokens: 450,
        system: systemPrompt,
        messages
      })
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error("Anthropic API error:", response.status, detail.slice(0, 500));
      throw new Error("AI service unavailable");
    }
    const data = await response.json();
    const reply = (data.content || []).filter(x => x.type === "text").map(x => x.text).join("\n")
      || "Sorry, I couldn't prepare a response. Please call the clinic.";
    saveConversation(sessionId, "assistant", reply);
    res.json({ reply, mode: "ai" });
  } catch (err) {
    const reply = "Sorry, the AI assistant is temporarily unavailable. Please contact MIKEY CLINIC at +91 9233408628.";
    saveConversation(sessionId, "assistant", reply);
    res.status(200).json({ reply, mode: "fallback" });
  }
});

function fallbackReply(message) {
  const m = message.toLowerCase();
  if (/(price|cost|fee|charge|कीमत|कितना|दाम)/i.test(m)) {
    return "Our demo estimated prices are: Dental Checkup ₹200, Teeth Cleaning ₹800, Teeth Whitening ₹2,500, Tooth Extraction ₹700, Root Canal ₹3,000 and Consultation ₹200. These are unverified demo estimates; final charges depend on the dentist's examination. Call +91 9233408628 to confirm.";
  }
  if (/(clean|सफाई|cleaning)/i.test(m)) return "MIKEY CLINIC lists Teeth Cleaning at a demo estimate of ₹800. Final charges depend on the dentist's examination. Would you like to request an appointment?";
  if (/(appointment|book|booking|अपॉइंटमेंट)/i.test(m)) return "I can help you submit an appointment request. Please use the appointment form on the clinic website, or call +91 9233408628. Your appointment is not confirmed until the clinic confirms it.";
  if (/(address|location|कहाँ|पता)/i.test(m)) return "MIKEY CLINIC is listed in Agartala, Tripura, India. The exact street address has not been provided yet. Please call +91 9233408628 for directions.";
  if (/(hello|hi|hey|नमस्ते|हेलो)/i.test(m)) return "Hello! Welcome to MIKEY CLINIC 🦷 I'm MIKEY AI. I can help with services, demo prices, appointment requests and clinic contact details. How can I help?";
  return "Thanks for contacting MIKEY CLINIC. I can share general service information and demo prices or help you request an appointment. For assistance, call +91 9233408628. I can't diagnose or prescribe treatment.";
}

app.post("/api/appointments", bookingLimiter, (req, res) => {
  const name = cleanText(req.body.name, 100);
  const phone = cleanText(req.body.phone, 15).replace(/[^\d+]/g, "");
  const service = cleanText(req.body.service, 100);
  const date = cleanText(req.body.date, 10);
  const time = cleanText(req.body.time, 30);
  const message = cleanText(req.body.message, 500);

  if (!name || !/^\+?\d{10,13}$/.test(phone) || !service || !date || !time) {
    return res.status(400).json({ error: "Please provide a name, valid phone number, service, date and time." });
  }
  if (!isValidDate(date)) return res.status(400).json({ error: "Please choose today or a future date." });
  const knownService = clinic.services.some(s => s.name === service);
  if (!knownService) return res.status(400).json({ error: "Please select a listed service." });

  const result = db.prepare(`
    INSERT INTO appointments (name, phone, service, date, time, message)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(name, phone, service, date, time, message);

  res.json({
    success: true,
    id: result.lastInsertRowid,
    message: "Your appointment request has been submitted. It is pending until the clinic contacts you to confirm."
  });
});

app.post("/api/admin/login", rateLimit({ windowMs: 15 * 60 * 1000, limit: 8 }), (req, res) => {
  const username = cleanText(req.body.username, 80);
  const password = String(req.body.password || "");
  const admin = db.prepare("SELECT * FROM admins WHERE username = ?").get(username);
  if (!admin || !bcrypt.compareSync(password, admin.password_hash)) {
    return res.status(401).json({ error: "Invalid username or password." });
  }
  req.session.adminId = admin.id;
  req.session.adminUsername = admin.username;
  res.json({ success: true });
});
app.post("/api/admin/logout", requireAdmin, (req, res) => {
  req.session.destroy(() => res.json({ success: true }));
});
app.get("/api/admin/me", requireAdmin, (req, res) => res.json({ username: req.session.adminUsername }));
app.get("/api/admin/appointments", requireAdmin, (req, res) => {
  res.json(db.prepare("SELECT * FROM appointments ORDER BY created_at DESC LIMIT 300").all());
});
app.patch("/api/admin/appointments/:id", requireAdmin, (req, res) => {
  const status = cleanText(req.body.status, 30);
  if (!["Pending", "Confirmed", "Completed", "Cancelled"].includes(status)) {
    return res.status(400).json({ error: "Invalid status." });
  }
  const result = db.prepare("UPDATE appointments SET status = ? WHERE id = ?").run(status, Number(req.params.id));
  if (!result.changes) return res.status(404).json({ error: "Appointment not found." });
  res.json({ success: true });
});
app.get("/api/admin/conversations", requireAdmin, (req, res) => {
  res.json(db.prepare("SELECT * FROM conversations ORDER BY created_at DESC LIMIT 500").all());
});

app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "public", "admin.html")));

app.listen(PORT, () => {
  console.log(`MIKEY CLINIC chatbot running at ${BASE_URL}`);
});
