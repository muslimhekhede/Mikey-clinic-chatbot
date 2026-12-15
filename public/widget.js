(() => {
  const launcher = document.getElementById("launcher");
  const panel = document.getElementById("panel");
  const close = document.getElementById("close");
  const messages = document.getElementById("messages");
  const form = document.getElementById("chatForm");
  const input = document.getElementById("messageInput");
  const sessionId = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
  const history = [];

  function openPanel() {
    panel.style.display = "flex";
    launcher.style.display = "none";
    input.focus();
  }
  function closePanel() {
    panel.style.display = "none";
    launcher.style.display = "block";
  }
  launcher.addEventListener("click", openPanel);
  close.addEventListener("click", closePanel);

  function addMessage(text, who) {
    const div = document.createElement("div");
    div.className = "msg " + who;
    div.textContent = text;
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
    return div;
  }

  async function send(text) {
    const clean = String(text || "").trim();
    if (!clean) return;
    addMessage(clean, "user");
    history.push({ role: "user", content: clean });
    const typing = addMessage("MIKEY AI is typing…", "bot");
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: clean, sessionId, history: history.slice(-8) })
      });
      const data = await res.json();
      typing.textContent = data.reply || "Sorry, please call +91 9233408628.";
      history.push({ role: "assistant", content: typing.textContent });
    } catch {
      typing.textContent = "Sorry, I am temporarily unavailable. Please call +91 9233408628.";
    }
    messages.scrollTop = messages.scrollHeight;
  }

  form.addEventListener("submit", e => {
    e.preventDefault();
    const text = input.value;
    input.value = "";
    send(text);
  });
  document.querySelectorAll("#quick button").forEach(btn =>
    btn.addEventListener("click", () => send(btn.dataset.text))
  );
})();