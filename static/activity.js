// Paper maze + concept questions: learner page.
// The server owns the question order and never sends the best answer before
// the learner has answered. Nothing is timed; no timestamps are sent.

const $ = (id) => document.getElementById(id);
let pid = null;
let current = null;      // state from the server for the question now shown
let pendingNext = null;  // state to show after the reveal card
let busy = false;

function saveId(v) { try { sessionStorage.setItem("act_pid", v); } catch (e) {} }
function loadId() { try { return sessionStorage.getItem("act_pid"); } catch (e) { return null; } }

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || "Something went wrong.");
  return data;
}

function show(which) {
  ["introScreen", "questionScreen", "doneScreen"].forEach((id) => $(id).classList.toggle("hidden", id !== which));
}

function setStatus(msg, cls) { $("qStatus").textContent = msg || ""; $("qStatus").className = "form-status " + (cls || ""); }

function renderState(st) {
  current = st;
  $("myCode").textContent = "Your code: " + st.label;
  if (st.done) {
    show("doneScreen");
    $("doneBanner").textContent = "You finished all " + st.total + " taps!";
    $("doneScore").textContent = "Concept questions: " + st.score + " out of " + st.score_out_of +
      " best answers. (Strategy questions have no wrong answer and are not scored.)";
    return;
  }
  show("questionScreen");
  $("revealCard").classList.add("hidden");
  $("qCard").classList.remove("hidden");
  setStatus("");
  const s = st.step;
  const tapNo = st.answered + 1;
  $("progressText").textContent = tapNo + " / " + st.total;
  $("progressFill").style.width = Math.round((st.answered / st.total) * 100) + "%";

  const badge = $("flagBadge");
  if (s.flag) { badge.textContent = "Flag " + s.flag; badge.classList.remove("hidden"); }
  else badge.classList.add("hidden");
  $("qTag").textContent = s.stage;

  const cue = $("pencilCue");
  if (s.cue) { cue.textContent = s.cue; cue.classList.remove("hidden"); } else cue.classList.add("hidden");

  $("qText").textContent = s.text;
  $("qNote").textContent = s.kind === "strategy"
    ? "No wrong answer here. Pick the one that is most like you. \"I guessed\" is a fine answer."
    : (s.kind === "opening" && s.id === "O3" ? "Just your best guess. We will look back at this at the end." : "");

  const box = $("qOptions");
  box.innerHTML = "";
  s.options.forEach((text, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-outline q-option";
    b.textContent = String.fromCharCode(65 + i) + ".  " + text;
    b.addEventListener("click", () => submit(s.id, i));
    box.appendChild(b);
  });
}

async function submit(stepId, choice) {
  if (busy) return;
  busy = true;
  document.querySelectorAll(".q-option").forEach((b) => (b.disabled = true));
  try {
    const out = await api("/api/act/answer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pid, step_id: stepId, choice }),
    });
    if (out.reveal) {
      pendingNext = out;
      const r = out.reveal;
      $("qCard").classList.add("hidden");
      const v = $("revealVerdict");
      if (r.correct === true) v.textContent = "Best answer. ✔";
      else if (r.correct === false) v.textContent = "Good try. The best answer was: " + r.best_answer;
      else v.textContent = "Noted.";
      $("revealText").textContent = r.text;
      $("revealCard").classList.remove("hidden");
      $("progressFill").style.width = Math.round((out.answered / out.total) * 100) + "%";
    } else {
      renderState(out);
    }
  } catch (err) {
    setStatus(err.message, "error");
    document.querySelectorAll(".q-option").forEach((b) => (b.disabled = false));
  } finally {
    busy = false;
  }
}

$("nextBtn").addEventListener("click", () => { if (pendingNext) { const n = pendingNext; pendingNext = null; renderState(n); } });

$("startBtn").addEventListener("click", async () => {
  try {
    const st = await api("/api/act/start", { method: "POST" });
    pid = st.pid; saveId(pid); renderState(st);
  } catch (err) {
    $("startStatus").textContent = err.message; $("startStatus").className = "form-status error";
  }
});

(async function resume() {
  const saved = loadId();
  if (!saved) return;
  try {
    const st = await api("/api/act/state?pid=" + encodeURIComponent(saved));
    pid = saved;
    // A reload during a reveal card goes straight to the next question.
    renderState(st);
  } catch (e) { /* unknown id (server restarted): stay on intro */ }
})();
