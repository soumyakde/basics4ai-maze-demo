"""
Basics4AI — Goal-Based Problem-Solving: The Paper Maze
=========================================================
Individual activity digitizing a paper maze, to save on printouts. Each
child's token is auto-placed at Start (they never choose a starting
point, so the "don't start at Finish" paper-maze rule has no digital
equivalent to violate). They move one cell at a time — arrow keys or
clicking an adjacent open cell, both logged identically — through a
fully-visible maze (matching the paper original: the whole layout is
visible at once, not "fog of war").

The maze itself is GENERATED, not transcribed from the user's reference
image. A hand-transcribed maze this dense (15-20+ cells per side, many
tightly-packed wall segments) carries real risk of a misread wall
silently making the puzzle unsolvable or trivially short-cuttable — a
failure mode much harder to catch than a wrong Sudoku digit. Generation
sidesteps that entirely: a randomized-DFS ("recursive backtracking")
perfect-maze algorithm produces a spanning tree over the grid, which is
solvable by mathematical construction (exactly one simple path between
any two cells) — verified again at runtime via BFS as a safety net, not
just trusted.

Scoring: "adaptation" = every move that re-enters a cell the child has
already visited (a backtrack/course-correction). +1 per adaptation,
tracked live. Winner: first to reach Finish, wins outright; adaptation
count only breaks an exact-same-finish-time tie.

One maze is generated per cohort (shared by everyone, so the race is
fair) and a fresh one is generated on every facilitator reset — so a
repeat cohort never sees a memorized layout. Server-authoritative
in-memory state (matching the Sudoku/Shopping/Tactical-Planning demos)
so the live leaderboard can't be spoofed. There's no open-ended
question in this activity, so the facilitator page is just live
standings + reset — no manual grading queue needed.
"""
from __future__ import annotations

import os
import random
import uuid
from collections import deque
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

from activity import router as activity_router

BASE_DIR = Path(__file__).resolve().parent

app = FastAPI(title="Basics4AI Paper Maze")
app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")

ROWS = 12
COLS = 12
START = (0, 0)
FINISH = (ROWS - 1, COLS - 1)

DIRS = {"N": (-1, 0), "S": (1, 0), "E": (0, 1), "W": (0, -1)}
OPPOSITE = {"N": "S", "S": "N", "E": "W", "W": "E"}


def _check_code(access_code: str):
    expected = os.environ.get("FACILITATOR_ACCESS_CODE")
    if not expected:
        raise HTTPException(500, "Server is missing FACILITATOR_ACCESS_CODE — ask the site admin to set it.")
    if access_code != expected:
        raise HTTPException(401, "Incorrect access code.")


def generate_maze(rows: int, cols: int) -> list[list[dict]]:
    """Randomized-DFS perfect maze: every cell reachable via exactly one
    simple path from any other — solvable by construction."""
    walls = [[{"N": True, "S": True, "E": True, "W": True} for _ in range(cols)] for _ in range(rows)]
    visited = [[False] * cols for _ in range(rows)]

    stack = [(0, 0)]
    visited[0][0] = True
    while stack:
        r, c = stack[-1]
        candidates = []
        for d, (dr, dc) in DIRS.items():
            nr, nc = r + dr, c + dc
            if 0 <= nr < rows and 0 <= nc < cols and not visited[nr][nc]:
                candidates.append((d, nr, nc))
        if candidates:
            d, nr, nc = random.choice(candidates)
            walls[r][c][d] = False
            walls[nr][nc][OPPOSITE[d]] = False
            visited[nr][nc] = True
            stack.append((nr, nc))
        else:
            stack.pop()
    return walls


def bfs_shortest_path_length(walls, rows, cols, start, finish) -> int | None:
    """Safety-net verification that the generated maze is actually
    solvable, and how long the optimal path is — never trusted blindly."""
    visited = [[False] * cols for _ in range(rows)]
    q = deque([(start[0], start[1], 0)])
    visited[start[0]][start[1]] = True
    while q:
        r, c, dist = q.popleft()
        if (r, c) == finish:
            return dist
        for d, (dr, dc) in DIRS.items():
            if not walls[r][c][d]:
                nr, nc = r + dr, c + dc
                if 0 <= nr < rows and 0 <= nc < cols and not visited[nr][nc]:
                    visited[nr][nc] = True
                    q.append((nr, nc, dist + 1))
    return None


def _new_maze_state() -> dict:
    walls = generate_maze(ROWS, COLS)
    optimal_length = bfs_shortest_path_length(walls, ROWS, COLS, START, FINISH)
    if optimal_length is None:
        # Should be mathematically impossible for a spanning-tree maze;
        # regenerate rather than ever serve a broken maze.
        return _new_maze_state()
    return {"walls": walls, "optimal_length": optimal_length, "generated_at": datetime.now(timezone.utc).isoformat()}


# In-memory only — short, single-session, non-research classroom activity.
_maze = _new_maze_state()
_players: dict[str, dict] = {}


def _walls_json(walls) -> list[list[dict]]:
    return walls  # already JSON-serializable (list of list of dict)


def _new_player(name: str) -> dict:
    return {
        "name": name,
        "position": list(START),
        "visited": {START},
        "adaptation_count": 0,
        "move_count": 0,
        "joined_at": datetime.now(timezone.utc).isoformat(),
        "finished_at": None,
    }


def _valid_moves(position: list[int]) -> list[str]:
    r, c = position
    return [d for d in DIRS if not _maze["walls"][r][c][d]]


def _public_state(player_id: str, player: dict) -> dict:
    return {
        "player_id": player_id,
        "name": player["name"],
        "rows": ROWS,
        "cols": COLS,
        "walls": _walls_json(_maze["walls"]),
        "start": list(START),
        "finish": list(FINISH),
        "position": player["position"],
        "visited": [list(v) for v in player["visited"]],
        "valid_moves": _valid_moves(player["position"]),
        "adaptation_count": player["adaptation_count"],
        "move_count": player["move_count"],
        "joined_at": player["joined_at"],
        "finished": player["finished_at"] is not None,
        "finished_at": player["finished_at"],
    }


# ---------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------

@app.get("/")
def serve_index():
    return FileResponse(BASE_DIR / "static" / "index.html")


@app.get("/facilitator")
def serve_facilitator_page():
    return FileResponse(BASE_DIR / "static" / "facilitator.html")


@app.get("/leaderboard")
def serve_leaderboard_page():
    return FileResponse(BASE_DIR / "static" / "leaderboard.html")


# --- Paper maze + concept questions activity (see activity.py) ---
app.include_router(activity_router)


@app.get("/paper-maze")
def serve_paper_maze_page():
    return FileResponse(BASE_DIR / "static" / "activity.html")


@app.get("/paper-maze/facilitator")
def serve_paper_maze_facilitator_page():
    return FileResponse(BASE_DIR / "static" / "activity-facilitator.html")


class JoinBody(BaseModel):
    name: str


@app.post("/api/join")
def join(body: JoinBody):
    name = body.name.strip()[:40]
    if not name:
        raise HTTPException(400, "Please enter a name.")
    player_id = uuid.uuid4().hex[:12]
    _players[player_id] = _new_player(name)
    return JSONResponse(_public_state(player_id, _players[player_id]))


def _get_player(player_id: str) -> dict:
    player = _players.get(player_id)
    if not player:
        raise HTTPException(404, "Unknown player — please rejoin.")
    return player


@app.get("/api/state")
def get_state(player_id: str):
    player = _get_player(player_id)
    return JSONResponse(_public_state(player_id, player))


class MoveBody(BaseModel):
    player_id: str
    direction: str


@app.post("/api/move")
def move(body: MoveBody):
    player = _get_player(body.player_id)
    if player["finished_at"] is not None:
        return JSONResponse({**_public_state(body.player_id, player), "moved": False, "reason": "already_finished"})
    if body.direction not in DIRS:
        raise HTTPException(400, "Direction must be one of N, S, E, W.")

    r, c = player["position"]
    if _maze["walls"][r][c][body.direction]:
        return JSONResponse({**_public_state(body.player_id, player), "moved": False, "reason": "blocked"})

    dr, dc = DIRS[body.direction]
    new_pos = (r + dr, c + dc)
    is_backtrack = new_pos in player["visited"]

    player["position"] = list(new_pos)
    player["visited"].add(new_pos)
    player["move_count"] += 1
    if is_backtrack:
        player["adaptation_count"] += 1
    if new_pos == FINISH:
        player["finished_at"] = datetime.now(timezone.utc).isoformat()

    return JSONResponse({**_public_state(body.player_id, player), "moved": True, "backtrack": is_backtrack})


@app.get("/api/leaderboard")
def leaderboard():
    finished = []
    in_progress = []
    for pid, player in _players.items():
        entry = {
            "player_id": pid,
            "name": player["name"],
            "adaptation_count": player["adaptation_count"],
            "move_count": player["move_count"],
            "finished": player["finished_at"] is not None,
            "finished_at": player["finished_at"],
        }
        if player["finished_at"] is not None:
            finished.append(entry)
        else:
            in_progress.append(entry)
    # First to finish wins outright; adaptation count only breaks an
    # exact-same-timestamp tie.
    finished.sort(key=lambda p: (p["finished_at"], p["adaptation_count"]))
    return JSONResponse({"finished": finished, "in_progress": in_progress, "optimal_length": _maze["optimal_length"]})


class AccessBody(BaseModel):
    access_code: str


@app.post("/api/facilitator/reset")
def facilitator_reset(body: AccessBody):
    _check_code(body.access_code)
    global _maze
    cleared_count = len(_players)
    _players.clear()
    _maze = _new_maze_state()
    return JSONResponse({"ok": True, "cleared_count": cleared_count, "optimal_length": _maze["optimal_length"]})


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", 9400)))
