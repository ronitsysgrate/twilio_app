// ─────────────────────────────────────────────────────────────────────────────
// app.js  –  place this file inside your  public/  folder
// ─────────────────────────────────────────────────────────────────────────────

let device       = null;
let activeCall   = null;
let isMuted      = false;
let timerInterval = null;
let timerSeconds  = 0;

// ── UI helpers ────────────────────────────────────────────────────────────────
function showBanner(state, text) {
  const b = document.getElementById("banner");
  b.className = "banner show " + state;
  document.getElementById("bannerText").textContent = text;
}
function hideBanner() {
  document.getElementById("banner").className = "banner";
}
function setDevice(ready, label) {
  document.getElementById("deviceDot").className = "device-dot " + (ready ? "ready" : "error");
  document.getElementById("deviceLabel").textContent = label;
}

// ── Timer ─────────────────────────────────────────────────────────────────────
function startTimer() {
  timerSeconds = 0;
  document.getElementById("timer").textContent = "00:00";
  timerInterval = setInterval(() => {
    timerSeconds++;
    const m = String(Math.floor(timerSeconds / 60)).padStart(2, "0");
    const s = String(timerSeconds % 60).padStart(2, "0");
    document.getElementById("timer").textContent = m + ":" + s;
  }, 1000);
}
function stopTimer() {
  clearInterval(timerInterval);
  document.getElementById("timer").textContent = "";
}

// ── Dialpad ───────────────────────────────────────────────────────────────────
function press(digit) {
  document.getElementById("number").value += digit;
  onInput();
}
function delChar() {
  const el = document.getElementById("number");
  el.value = el.value.slice(0, -1);
  onInput();
}
function onInput() {
  const val = document.getElementById("number").value.trim();
  document.getElementById("btnDel").classList.toggle("show", val.length > 0);
  const ready = device && device.state === "registered";
  document.getElementById("btnCall").disabled = val.length === 0 || !ready;
}

// ── Mute ──────────────────────────────────────────────────────────────────────
function toggleMute() {
  if (!activeCall) return;
  isMuted = !isMuted;
  activeCall.mute(isMuted);
  const btn = document.getElementById("btnMute");
  btn.textContent = isMuted ? "🔇" : "🎤";
  btn.classList.toggle("muted", isMuted);
}

// ── Call state helpers ────────────────────────────────────────────────────────
function setCallingUI() {
  const btn = document.getElementById("btnCall");
  btn.className = "btn-call hangup";
  btn.textContent = "📴  Hang Up";
  btn.onclick = hangUp;
  btn.disabled = false;
}

function resetUI(result) {
  activeCall = null;
  isMuted    = false;
  stopTimer();

  const btn = document.getElementById("btnCall");
  btn.className  = "btn-call call";
  btn.textContent = "📞  Call";
  btn.onclick    = makeCall;

  const muteBtn = document.getElementById("btnMute");
  muteBtn.textContent = "🎤";
  muteBtn.classList.remove("muted");
  muteBtn.disabled = true;

  onInput();

  const msgs = {
    ended:     ["ended",  "✅ Call Ended"],
    failed:    ["failed", "❌ Call Failed"],
    rejected:  ["failed", "❌ Call Rejected"],
    cancelled: ["failed", "❌ Call Cancelled"],
  };
  if (msgs[result]) showBanner(msgs[result][0], msgs[result][1]);
  setTimeout(hideBanner, 5000);
}

function hangUp() {
  if (activeCall) activeCall.disconnect();
  resetUI("ended");
}

// ── MAKE CALL via Twilio Browser SDK ─────────────────────────────────────────
// Uses browser mic/speaker — NOT REST API
// Twilio will POST to your /voice webhook with the To number
async function makeCall() {
  let number = document.getElementById("number").value.trim();
  if (!number) { alert("Enter a phone number"); return; }
  if (!number.startsWith("+")) {
    number = "+" + number;
    document.getElementById("number").value = number;
  }

  if (!device || device.state !== "registered") {
    showBanner("failed", "❌ Device not ready. Please wait...");
    return;
  }

  hideBanner();
  showBanner("calling", "📲 Calling " + number + "…");
  setCallingUI();

  try {
    // This connects via Twilio SDK — your browser mic is the audio source
    activeCall = await device.connect({ params: { To: number } });
    console.log("📞 Call started:", activeCall);

    activeCall.on("ringing", () => {
      showBanner("calling", "🔔 Ringing " + number + "…");
    });

    activeCall.on("accept", () => {
      console.log("✅ Call accepted");
      showBanner("connected", "✅ Connected — speak now!");
      startTimer();
      document.getElementById("btnMute").disabled = false;
    });

    activeCall.on("disconnect", () => {
      console.log("📴 Call disconnected");
      resetUI("ended");
    });

    activeCall.on("cancel", () => resetUI("cancelled"));
    activeCall.on("reject",  () => resetUI("rejected"));

    activeCall.on("error", (err) => {
      console.error("❌ Call error:", err);
      showBanner("failed", "❌ " + (err.message || err));
      setTimeout(hideBanner, 6000);
      resetUI("failed");
    });

  } catch (err) {
    console.error("❌ device.connect() failed:", err);
    showBanner("failed", "❌ " + (err.message || err));
    setTimeout(hideBanner, 6000);
    resetUI("failed");
  }
}

// ── Init Twilio Device ────────────────────────────────────────────────────────
async function init() {
  setDevice(false, "Connecting…");

  // 1. Request microphone
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(t => t.stop());
    console.log("🎤 Mic granted");
  } catch (e) {
    setDevice(false, "Mic denied");
    showBanner("failed", "❌ Microphone access denied — please allow mic and reload.");
    return;
  }

  // 2. Wait for Twilio SDK to load from twilio.min.js
  let tries = 0;
  while (typeof Twilio === "undefined" && tries++ < 40) {
    await new Promise(r => setTimeout(r, 200));
  }
  if (typeof Twilio === "undefined") {
    setDevice(false, "SDK missing");
    showBanner("failed", "❌ Twilio SDK not loaded. Check twilio.min.js exists in public/.");
    return;
  }

  // 3. Get access token from server
  try {
    const resp = await fetch("/token", {
      headers: { "ngrok-skip-browser-warning": "true" }
    });
    const data = await resp.json();
    if (data.error) throw new Error(data.error);
    if (!data.token) throw new Error("No token from server");

    console.log("🔑 Token received");

    // 4. Create Twilio Device
    device = new Twilio.Device(data.token, {
      logLevel: 1,
      codecPreferences: ["opus", "pcmu"],
      enableIceRestart: true,
    });

    device.on("registered", () => {
      console.log("✅ Device registered — ready to call");
      setDevice(true, "Ready");
      hideBanner();
      onInput();
    });

    device.on("error", (err) => {
      console.error("❌ Device error:", err);
      setDevice(false, "Error");
      showBanner("failed", "❌ Device error: " + err.message);
    });

    // Auto-refresh token before it expires
    device.on("tokenWillExpire", async () => {
      console.log("🔄 Refreshing token…");
      try {
        const r = await fetch("/token", { headers: { "ngrok-skip-browser-warning": "true" } });
        const d = await r.json();
        device.updateToken(d.token);
        console.log("✅ Token refreshed");
      } catch (e) {
        console.error("❌ Token refresh failed:", e.message);
      }
    });

    // Handle incoming calls
    device.on("incoming", (call) => {
      const from = call.parameters.From || "Unknown";
      console.log("📲 Incoming from:", from);
      showBanner("calling", "📲 Incoming call from " + from);

      if (confirm("Incoming call from " + from + ". Accept?")) {
        activeCall = call;
        call.accept();
        setCallingUI();
        showBanner("connected", "✅ Connected");
        startTimer();
        document.getElementById("btnMute").disabled = false;
        call.on("disconnect", () => resetUI("ended"));
        call.on("error", (e) => { showBanner("failed", "❌ " + e.message); resetUI("failed"); });
      } else {
        call.reject();
        hideBanner();
      }
    });

    await device.register();

  } catch (err) {
    console.error("❌ Init failed:", err.message);
    setDevice(false, "Failed");
    showBanner("failed", "❌ " + err.message);
  }
}

// ── Keyboard shortcuts ────────────────────────────────────────────────────────
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter"  && !activeCall) makeCall();
  if (e.key === "Escape" &&  activeCall) hangUp();
});

// ── Boot ──────────────────────────────────────────────────────────────────────
init();