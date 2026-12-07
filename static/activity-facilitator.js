// Facilitator view for the paper-maze question activity. All data calls are
// access-code gated (responses are research-ish data, unlike the public
// leaderboard of the digital maze).

const $ = (id) => document.getElementById(id);
let lastData = null;

function esc(s) { const d = document.createElement("div"); d.textContent = s == null ? "" : String(s); return d.innerHTML; }
function setStatus(msg, cls) { $("status").textContent = msg || ""; $("status").className = "form-status " + (cls || ""); }

async function post(path) {
  const code = $("accessCode").value;
  if (!code) { setStatus("Enter the access code first.", "error"); return null; }
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ access_code: code }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { setStatus(data.detail || "Something went wrong.", "error"); return null; }
  return data;
}

function render(d) {
  lastData = d;
  const pb = $("peopleBody");
  $("peopleEmpty").classList.toggle("hidden", d.participants.length > 0);
  pb.innerHTML = d.participants.map((p) =>
    `<tr><td>${esc(p.label)}</td><td>${p.answered} / ${d.total}</td><td>${p.done ? "Finished" : "In progress"}</td><td>${p.score}</td></tr>`).join("");
  $("stepsWrap").innerHTML = d.steps.map((s) => {
    const rows = s.options.map((o, i) =>
      `<tr><td>${String.fromCharCode(65 + i)}. ${esc(o)}${s.correct === i ? " ✔" : ""}</td><td>${s.counts[i]}</td></tr>`).join("");
    const tag = s.flag ? `Flag ${s.flag} · ` : "";
    return `<h4 style="margin:18px 0 6px">${esc(s.id)} · ${tag}${esc(s.stage)}${s.scored ? " (scored)" : ""}</h4>
      <p class="fine">${esc(s.text)}</p>
      <table class="standings-table"><tbody>${rows}</tbody></table>`;
  }).join("");
}

async function load() {
  const d = await post("/api/act/facilitator/summary");
  if (d) { render(d); setStatus("Loaded " + d.participants.length + " participant(s).", "ok"); }
}

function csvCell(v) { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

$("loadBtn").addEventListener("click", load);

$("csvBtn").addEventListener("click", async () => {
  await load();
  if (!lastData) return;
  const head = ["participant_code", "seq", "step_id", "kind", "flag", "stage", "scored", "choice_index", "choice_text", "best_answer"];
  const lines = [head.join(",")];
  lastData.participants.forEach((p) => p.answers.forEach((a) => {
    lines.push([p.label, a.seq, a.step_id, a.kind, a.flag, a.stage, a.scored, a.choice, a.choice_text,
      a.correct == null ? "" : (a.correct ? "yes" : "no")].map(csvCell).join(","));
  }));
  const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "paper_maze_responses.csv";
  document.body.appendChild(a); a.click(); a.remove();
});

$("resetBtn").addEventListener("click", async () => {
  if (!window.confirm("Clear ALL responses? This cannot be undone. Download the CSV first.")) return;
  const d = await post("/api/act/facilitator/reset");
  if (d) { setStatus("Cleared " + d.cleared_count + " participant(s).", "ok"); load(); }
});
