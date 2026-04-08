require("dotenv").config();
const express = require("express");
const twilio = require("twilio");
const path = require("path");

const app = express();

// ── Middleware ────────────────────────────────────────────────────────────────
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, ngrok-skip-browser-warning");
  res.setHeader("Content-Security-Policy", "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:;");
  if (req.method === "OPTIONS") return res.sendStatus(200);
  next();
});

app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// ── Access Token (for browser SDK) ───────────────────────────────────────────
app.get("/token", (req, res) => {
  try {
    const { AccessToken } = twilio.jwt;
    const { VoiceGrant } = AccessToken;

    const token = new AccessToken(
      process.env.TWILIO_ACCOUNT_SID,
      process.env.TWILIO_API_KEY,
      process.env.TWILIO_API_SECRET,
      { identity: "browser-user", ttl: 3600 }
    );

    token.addGrant(new VoiceGrant({
      outgoingApplicationSid: process.env.TWILIO_TWIML_APP_SID,
      incomingAllow: true,
    }));

    console.log("✅ Token issued");
    res.json({ token: token.toJwt() });
  } catch (err) {
    console.error("❌ Token error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── /voice webhook ────────────────────────────────────────────────────────────
// Twilio calls this URL when browser SDK does device.connect()
app.post("/voice", (req, res) => {
  const body = req.body || {};
  console.log("\n📞 /voice hit:", JSON.stringify(body));

  const { VoiceResponse } = twilio.twiml;
  const response = new VoiceResponse();

  let to = body.To || body.to || "";
  if (to && !to.startsWith("+") && !to.startsWith("client:")) {
    to = "+" + to;
  }

  if (to) {
    const dial = response.dial({
      callerId: process.env.TWILIO_PHONE_NUMBER,
      answerOnBridge: true,
    });
    dial.number(to);
    console.log("📤 Dialling:", to);
  } else {
    response.say("No destination number provided.");
    console.warn("⚠️  No To param in /voice");
  }

  res.type("text/xml");
  res.send(response.toString());
});

// ── Health check ──────────────────────────────────────────────────────────────
app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    phone: process.env.TWILIO_PHONE_NUMBER,
    appSid: process.env.TWILIO_TWIML_APP_SID,
  });
});

// ── Start ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n✅  Server → http://localhost:${PORT}`);
  console.log(`    Phone  : ${process.env.TWILIO_PHONE_NUMBER}`);
  console.log(`    AppSID : ${process.env.TWILIO_TWIML_APP_SID}\n`);
});