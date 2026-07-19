// Standalone projector view — polls and renders the finished-players
// leaderboard only, no controls. Meant to be left open on a classroom
// screen.

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str || "";
  return div.innerHTML;
}

function render(finished) {
  const list = document.getElementById("leaderboardList");
  const empty = document.getElementById("emptyState");
  if (!finished.length) {
    list.innerHTML = "";
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");
  list.innerHTML = "";
  finished.forEach((p, i) => {
    const li = document.createElement("li");
    li.innerHTML = `
      <span class="p-rank">${i + 1}</span>
      <span class="p-name">${escapeHtml(p.name)}</span>
      <span class="p-meta">${p.adaptation_count} adaptation${p.adaptation_count === 1 ? "" : "s"}</span>
    `;
    list.appendChild(li);
  });
}

async function poll() {
  try {
    const res = await fetch("/api/leaderboard");
    if (!res.ok) return;
    const data = await res.json();
    render(data.finished);
  } catch (err) {
    // silent — retries next tick
  }
}

poll();
setInterval(poll, 2500);
