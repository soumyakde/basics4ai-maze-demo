// Paper Maze controller: join, render the full maze as SVG (walls,
// visited trail, token), move via arrow keys or clicking an adjacent
// open cell, live stats, live leaderboard. All move validation and
// adaptation-counting is server-authoritative — this file only renders
// what the server returns and submits move attempts.

const CELL = 34; // px per cell in the SVG
const SVG_NS = "http://www.w3.org/2000/svg";

let playerId = localStorage.getItem("maze_player_id");
let currentState = null;
let elapsedTimer = null;
let leaderboardTimer = null;

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str || "";
  return div.innerHTML;
}

// ---------------------------------------------------------------------
// Join / resume
// ---------------------------------------------------------------------

document.getElementById("joinBtn").addEventListener("click", async () => {
  const statusEl = document.getElementById("joinStatus");
  const name = document.getElementById("nameInput").value.trim();
  if (!name) {
    statusEl.textContent = "Please enter a name first.";
    statusEl.className = "form-status error";
    return;
  }
  try {
    const res = await fetch("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      const err = await res.json();
      statusEl.textContent = err.detail || "Something went wrong.";
      statusEl.className = "form-status error";
      return;
    }
    const data = await res.json();
    playerId = data.player_id;
    localStorage.setItem("maze_player_id", playerId);
    applyState(data);
    showMazeScreen();
    startTimers();
  } catch (err) {
    statusEl.textContent = "Network error: " + err;
    statusEl.className = "form-status error";
  }
});

async function tryResume() {
  if (!playerId) return false;
  try {
    const res = await fetch(`/api/state?player_id=${encodeURIComponent(playerId)}`);
    if (!res.ok) {
      localStorage.removeItem("maze_player_id");
      playerId = null;
      return false;
    }
    const data = await res.json();
    applyState(data);
    showMazeScreen();
    startTimers();
    return true;
  } catch (err) {
    return false;
  }
}

function showMazeScreen() {
  document.getElementById("joinScreen").classList.add("hidden");
  document.getElementById("mazeScreen").classList.remove("hidden");
}

// ---------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------

function applyState(data) {
  currentState = data;
  document.getElementById("myName").textContent = data.name;
  document.getElementById("adaptationCount").textContent = data.adaptation_count;
  renderMaze(data);

  if (data.finished) {
    const banner = document.getElementById("finishedBanner");
    banner.classList.remove("hidden");
    banner.textContent = `🎉 You reached Finish! ${data.adaptation_count} adaptation${data.adaptation_count === 1 ? "" : "s"}. Watch the leaderboard to see your rank.`;
    document.getElementById("moveHint").classList.add("hidden");
  }
}

function renderMaze(data) {
  const svg = document.getElementById("mazeSvg");
  const width = data.cols * CELL;
  const height = data.rows * CELL;
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", width);
  svg.setAttribute("height", height);
  svg.innerHTML = "";

  const visitedSet = new Set(data.visited.map(([r, c]) => `${r},${c}`));

  // Cell backgrounds (visited trail, start, finish)
  for (let r = 0; r < data.rows; r++) {
    for (let c = 0; c < data.cols; c++) {
      let cls = null;
      if (r === data.start[0] && c === data.start[1]) cls = "maze-cell-start";
      else if (r === data.finish[0] && c === data.finish[1]) cls = "maze-cell-finish";
      else if (visitedSet.has(`${r},${c}`)) cls = "maze-cell-visited";
      if (cls) {
        const rect = document.createElementNS(SVG_NS, "rect");
        rect.setAttribute("x", c * CELL);
        rect.setAttribute("y", r * CELL);
        rect.setAttribute("width", CELL);
        rect.setAttribute("height", CELL);
        rect.setAttribute("class", cls);
        svg.appendChild(rect);
      }
    }
  }

  // Start/Finish labels
  addLabel(svg, data.start[1] * CELL + CELL / 2, data.start[0] * CELL + CELL / 2 + 4, "S");
  addLabel(svg, data.finish[1] * CELL + CELL / 2, data.finish[0] * CELL + CELL / 2 + 4, "F");

  // Walls
  for (let r = 0; r < data.rows; r++) {
    for (let c = 0; c < data.cols; c++) {
      const w = data.walls[r][c];
      const x = c * CELL, y = r * CELL;
      if (w.N) addLine(svg, x, y, x + CELL, y);
      if (w.S) addLine(svg, x, y + CELL, x + CELL, y + CELL);
      if (w.W) addLine(svg, x, y, x, y + CELL);
      if (w.E) addLine(svg, x + CELL, y, x + CELL, y + CELL);
    }
  }

  // Clickable adjacent cells (only currently-valid moves)
  if (!data.finished) {
    const DIRS = { N: [-1, 0], S: [1, 0], E: [0, 1], W: [0, -1] };
    for (const d of data.valid_moves) {
      const [dr, dc] = DIRS[d];
      const nr = data.position[0] + dr, nc = data.position[1] + dc;
      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", nc * CELL);
      rect.setAttribute("y", nr * CELL);
      rect.setAttribute("width", CELL);
      rect.setAttribute("height", CELL);
      rect.setAttribute("class", "maze-clickable");
      rect.addEventListener("click", () => attemptMove(d));
      svg.appendChild(rect);
    }
  }

  // Token
  const token = document.createElementNS(SVG_NS, "circle");
  token.setAttribute("cx", data.position[1] * CELL + CELL / 2);
  token.setAttribute("cy", data.position[0] * CELL + CELL / 2);
  token.setAttribute("r", CELL * 0.28);
  token.setAttribute("class", "maze-token");
  svg.appendChild(token);
}

function addLine(svg, x1, y1, x2, y2) {
  const line = document.createElementNS(SVG_NS, "line");
  line.setAttribute("x1", x1);
  line.setAttribute("y1", y1);
  line.setAttribute("x2", x2);
  line.setAttribute("y2", y2);
  line.setAttribute("class", "maze-wall");
  svg.appendChild(line);
}

function addLabel(svg, x, y, text) {
  const t = document.createElementNS(SVG_NS, "text");
  t.setAttribute("x", x);
  t.setAttribute("y", y);
  t.setAttribute("class", "maze-label");
  t.textContent = text;
  svg.appendChild(t);
}

// ---------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------

const KEY_TO_DIR = {
  ArrowUp: "N", ArrowDown: "S", ArrowRight: "E", ArrowLeft: "W",
  w: "N", s: "S", d: "E", a: "W",
  W: "N", S: "S", D: "E", A: "W",
};

document.addEventListener("keydown", (e) => {
  if (!currentState || currentState.finished) return;
  const dir = KEY_TO_DIR[e.key];
  if (!dir) return;
  e.preventDefault();
  attemptMove(dir);
});

async function attemptMove(direction) {
  if (!currentState || currentState.finished) return;
  try {
    const res = await fetch("/api/move", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ player_id: playerId, direction }),
    });
    if (!res.ok) return;
    const data = await res.json();
    applyState(data);
    if (data.moved === false && data.reason === "blocked") {
      flashBlocked();
    }
  } catch (err) {
    // silent — next move attempt will resync via applyState anyway
  }
}

function flashBlocked() {
  const hint = document.getElementById("moveHint");
  const original = hint.textContent;
  hint.textContent = "That way is blocked by a wall!";
  hint.classList.add("blocked-flash");
  setTimeout(() => {
    hint.textContent = original;
    hint.classList.remove("blocked-flash");
  }, 900);
}

// ---------------------------------------------------------------------
// Elapsed time + leaderboard polling
// ---------------------------------------------------------------------

function updateElapsed() {
  if (!currentState) return;
  const start = new Date(currentState.joined_at).getTime();
  const end = currentState.finished ? new Date(currentState.finished_at).getTime() : Date.now();
  const totalSeconds = Math.max(0, Math.floor((end - start) / 1000));
  const mm = Math.floor(totalSeconds / 60);
  const ss = totalSeconds % 60;
  document.getElementById("elapsedTime").textContent = `${mm}:${String(ss).padStart(2, "0")}`;
}

function renderLeaderboard(finished) {
  const list = document.getElementById("leaderboardList");
  list.innerHTML = "";
  if (!finished.length) {
    const li = document.createElement("li");
    li.textContent = "No one has finished yet.";
    list.appendChild(li);
    return;
  }
  finished.forEach((p, i) => {
    const li = document.createElement("li");
    const isMe = p.player_id === playerId;
    li.innerHTML = `
      <span class="lb-rank">${i + 1}.</span>
      <span class="lb-name${isMe ? " me" : ""}">${escapeHtml(p.name)}${isMe ? " (you)" : ""}</span>
      <span class="lb-meta">${p.adaptation_count} adapt.</span>
    `;
    list.appendChild(li);
  });
}

async function pollLeaderboard() {
  try {
    const res = await fetch("/api/leaderboard");
    if (!res.ok) return;
    const data = await res.json();
    renderLeaderboard(data.finished);
  } catch (err) {
    // silent
  }
}

function startTimers() {
  updateElapsed();
  if (elapsedTimer) clearInterval(elapsedTimer);
  elapsedTimer = setInterval(updateElapsed, 1000);

  pollLeaderboard();
  if (leaderboardTimer) clearInterval(leaderboardTimer);
  leaderboardTimer = setInterval(pollLeaderboard, 2500);
}

// ---------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------

tryResume();
