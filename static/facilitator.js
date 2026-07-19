// Facilitator standings: the leaderboard itself is public (same as the
// student page's sidebar), so it polls immediately with no access code
// needed. Only the destructive Reset action is access-code gated.

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str || "";
  return div.innerHTML;
}

function renderStandings(data) {
  const body = document.getElementById("standingsBody");
  const empty = document.getElementById("emptyState");
  document.getElementById("optimalLength").textContent = `Optimal path for this maze: ${data.optimal_length} moves.`;

  const rows = [];
  data.finished.forEach((p, i) => {
    rows.push({ rank: i + 1, name: p.name, status: "Finished", adaptations: p.adaptation_count });
  });
  data.in_progress.forEach((p) => {
    rows.push({ rank: "—", name: p.name, status: "In progress", adaptations: p.adaptation_count });
  });

  if (!rows.length) {
    body.innerHTML = "";
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");
  body.innerHTML = rows.map((r) => `
    <tr>
      <td>${r.rank}</td>
      <td>${escapeHtml(r.name)}</td>
      <td>${r.status}</td>
      <td>${r.adaptations}</td>
    </tr>
  `).join("");
}

async function pollStandings() {
  try {
    const res = await fetch("/api/leaderboard");
    if (!res.ok) return;
    renderStandings(await res.json());
  } catch (err) {
    // silent — retries next tick
  }
}

pollStandings();
setInterval(pollStandings, 2500);

document.getElementById("resetBtn").addEventListener("click", async () => {
  const code = document.getElementById("accessCode").value;
  const statusEl = document.getElementById("accessStatus");
  if (!code) {
    statusEl.textContent = "Enter the access code first.";
    statusEl.className = "form-status error";
    return;
  }
  if (!window.confirm("Reset for the next cohort? This generates a brand-new maze and clears every child's progress. Cannot be undone.")) return;

  try {
    const res = await fetch("/api/facilitator/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ access_code: code }),
    });
    if (!res.ok) {
      const err = await res.json();
      statusEl.textContent = err.detail || "Something went wrong.";
      statusEl.className = "form-status error";
      return;
    }
    const data = await res.json();
    statusEl.textContent = `Reset complete — cleared ${data.cleared_count} player(s). New maze ready (optimal path: ${data.optimal_length} moves).`;
    statusEl.className = "form-status ok";
    pollStandings();
  } catch (err) {
    statusEl.textContent = "Network error: " + err;
    statusEl.className = "form-status error";
  }
});
