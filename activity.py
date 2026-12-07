"""
Basics4AI -- Paper Maze + Concept Questions activity (v0_1)
==========================================================
A second, separate activity inside the same demo app. Learners solve the
PRINTED circle maze (handout PDF: static/handout/) with a pencil and answer
multiple-choice questions here at five numbered flags. The earlier digital
maze (app.py, /) is untouched.

Question set: "Maze Activity: Milestone Questions" v0_2 (Sense-Process-
Decide-Act-Learn-React framework + means-end analysis).

21 taps in total:
  3 opening  (O1-O3)
  5 scored concept questions (one per flag)
  10 reusable strategy questions (S1 + S2 at each of the 5 flags; recorded,
     NOT scored, with honest "I guessed" / "Not sure" options)
  3 closing  (C1-C3)

Design rules (from the question-set document):
  * Multiple choice only.
  * No speed scoring. NO timestamps or timings are stored at all -- only
    which option was chosen, in order.
  * Records strategy and reasoning only. Makes no learning-gain claim.
  * A reveal card is shown after each concept answer (and after C1/C2).
  * Nothing identifying learners: the app issues an anonymous participant
    code (e.g. "P-4821"); there is no name field.
  * Correct answers are never sent to the browser before the learner has
    answered that step.

Server-authoritative, in-memory state (same pattern as app.py): a redeploy
or restart clears everything. Facilitators can export the responses (JSON
or CSV from the page) before that happens.

Maze credit: "Maze: MazesForFun.com, used and adapted with permission".
"""
from __future__ import annotations

import os
import random
import uuid

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel

router = APIRouter(prefix="/api/act")

CREDIT = "Maze: MazesForFun.com, used and adapted with permission"

S1 = {
    "text": "How did you choose your next move?",
    "stage": "Decide",
    "options": [
        "I looked ahead along the corridors",
        "I picked the direction that seemed closest to the exit",
        "I worked backward from the exit",
        "I guessed and tried it",
    ],
}
S2 = {
    "text": "What happened, and what will you do next?",
    "stage": "Learn / React",
    "options": [
        "It worked, same plan",
        "Dead end, I will change my plan",
        "Dead end, I will go back and try the other path",
        "Not sure",
    ],
}

# (flag number, stage label, question, options, correct index, reveal card)
CONCEPTS = [
    (1, "Sense", "Which of these can you directly sense from the paper maze?",
     ["The correct route", "Where the walls and openings are", "What is around the next corner, for sure"], 1,
     'A robot senses only what its sensors give it. You can see the whole paper maze, so it is "fully observable."'),
    (2, "Process: symbolic distance",
     'You are closer to the exit in a straight line, but a wall blocks you. Is the exit really "closer" in terms of steps?',
     ["Yes, a straight line is all that matters", "Not necessarily; steps along the route are what count",
      "The distance never changes"], 1,
     "Means-end analysis reduces the distance between the present state and the goal state, but you have to measure the right distance."),
    (3, "Decide: sub-goals", "Which sub-goal would help you at this point?",
     ['"Reach the right side of the maze"', '"Draw faster"', '"Go back to the start"'], 0,
     "Breaking a big goal into smaller goals is called decomposition."),
    (4, "Learn", "Earlier you hit a dead end. Remembering it so you do not repeat it is which stage?",
     ["Sense", "Act", "Learn"], 2,
     "Only AI-enabled systems learn from experience. A robot that cannot remember dead ends would repeat them."),
    (5, "React: moving away from the goal",
     "This stretch leads toward the middle, but the exit is on the edge. Why would a good route do this?",
     ["The maze is broken", "Sometimes you must move away from the goal to reach it", "You took a wrong turn"], 1,
     "Always getting closer gets stuck. Real problem solving sometimes goes backward before it goes forward."),
]

PENCIL_CUE = {
    1: "Pencil time: take the robot from START to flag 1 on your paper maze. Then answer below.",
    2: "Pencil time: continue from flag 1 to flag 2. Then answer below.",
    3: "Pencil time: continue from flag 2 to flag 3. Then answer below.",
    4: "Pencil time: continue from flag 3 to flag 4. Then answer below.",
    5: "Pencil time: continue from flag 4, through the stretch toward the middle, back out to the edge, and on to the EXIT. Then answer below.",
}

OPENING = [
    ("O1", "Process", "What is the goal state of this activity?",
     ["Draw as many lines as possible", "Get from the entrance arrow to the exit arrow", "Finish before everyone else"], 1, None),
    ("O2", "Sense", "What is the initial state?",
     ["Standing at the exit", "At the entrance, before any pencil line", "Anywhere on the path"], 1, None),
    ("O3", "Process", "Predict. The entrance and exit look close together. How does the real route compare?",
     ["About the same as the gap between them", "A bit longer", "Many times longer"], None, None),
]

CLOSING = [
    ("C1", "Learn vs. rule-following",
     "Robot A turns left at every fork and never changes. Robot B remembers dead ends and avoids them next time. Which one is AI-enabled by this course's test?",
     ["Robot A", "Robot B", "Both"], 1,
     "A system is AI-enabled if it learns from data or experience and adapts. A machine that only follows fixed rules is an artificial agent but not AI."),
    ("C2", "Process: check", "Look back at your answer to O3. Was your guess about the route length right?",
     ["Right", "Too short", "Too long"], None,
     "The real route is roughly 8 to 9 times longer than the straight gap between entrance and exit (approximate: the count follows the walls). So \"Many times longer\" was the best answer to the earlier prediction."),
    ("C3", "Reflection", "Which stage was hardest to do on purpose, not by instinct?",
     ["Sense", "Process", "Decide", "Learn / React"], None, None),
]


def _build_steps() -> list[dict]:
    steps: list[dict] = []
    for sid, stage, text, opts, correct, reveal in OPENING:
        steps.append(dict(id=sid, kind="opening", flag=None, stage=stage, text=text, options=opts,
                          correct=correct, reveal=reveal, scored=False, cue=None))
    for flag, stage, text, opts, correct, reveal in CONCEPTS:
        steps.append(dict(id=f"F{flag}", kind="concept", flag=flag, stage=stage, text=text, options=opts,
                          correct=correct, reveal=reveal, scored=True, cue=PENCIL_CUE[flag]))
        for key, s in (("S1", S1), ("S2", S2)):
            steps.append(dict(id=f"F{flag}-{key}", kind="strategy", flag=flag, stage=s["stage"], text=s["text"],
                              options=s["options"], correct=None, reveal=None, scored=False, cue=None))
    for sid, stage, text, opts, correct, reveal in CLOSING:
        steps.append(dict(id=sid, kind="closing", flag=None, stage=stage, text=text, options=opts,
                          correct=correct, reveal=reveal, scored=False, cue=None))
    return steps


STEPS = _build_steps()
STEP_BY_ID = {s["id"]: s for s in STEPS}
TOTAL = len(STEPS)
assert TOTAL == 21, TOTAL
assert sum(1 for s in STEPS if s["scored"]) == 5
assert sum(1 for s in STEPS if s["kind"] == "strategy") == 10

# pid -> {"label": str, "answers": [ {step_id, choice, ...} ]}
_participants: dict[str, dict] = {}


def _check_code(access_code: str):
    expected = os.environ.get("FACILITATOR_ACCESS_CODE")
    if not expected:
        raise HTTPException(500, "Server is missing FACILITATOR_ACCESS_CODE -- ask the site admin to set it.")
    if access_code != expected:
        raise HTTPException(401, "Incorrect access code.")


def _get(pid: str) -> dict:
    p = _participants.get(pid)
    if not p:
        raise HTTPException(404, "Unknown participant -- please start again.")
    return p


def _public_step(step: dict) -> dict:
    # NOTE: no "correct" and no "reveal" here -- only sent after answering.
    return {"id": step["id"], "kind": step["kind"], "flag": step["flag"], "stage": step["stage"],
            "text": step["text"], "options": step["options"], "scored": step["scored"], "cue": step["cue"]}


def _score(p: dict) -> int:
    return sum(1 for a in p["answers"] if a["scored"] and a["correct"])


def _state(pid: str, p: dict) -> dict:
    n = len(p["answers"])
    done = n >= TOTAL
    return {"pid": pid, "label": p["label"], "total": TOTAL, "answered": n, "done": done,
            "step": None if done else _public_step(STEPS[n]),
            "score": _score(p) if done else None, "score_out_of": 5, "credit": CREDIT}


@router.post("/start")
def start():
    pid = uuid.uuid4().hex[:12]
    label = "P-%04d" % random.randint(0, 9999)
    _participants[pid] = {"label": label, "answers": []}
    return JSONResponse(_state(pid, _participants[pid]))


@router.get("/state")
def state(pid: str):
    return JSONResponse(_state(pid, _get(pid)))


class AnswerBody(BaseModel):
    pid: str
    step_id: str
    choice: int


@router.post("/answer")
def answer(body: AnswerBody):
    p = _get(body.pid)
    n = len(p["answers"])
    if n >= TOTAL:
        raise HTTPException(409, "All questions are already answered.")
    step = STEPS[n]
    if body.step_id != step["id"]:
        # Stale tap (e.g. double-click or old tab): tell the client where we really are.
        raise HTTPException(409, "That is not the current question -- reload to continue.")
    if not (0 <= body.choice < len(step["options"])):
        raise HTTPException(400, "Choice out of range.")

    correct = None if step["correct"] is None else (body.choice == step["correct"])
    rec = {"seq": n + 1, "step_id": step["id"], "kind": step["kind"], "flag": step["flag"], "stage": step["stage"],
           "scored": step["scored"], "choice": body.choice, "choice_text": step["options"][body.choice],
           "correct": correct}
    p["answers"].append(rec)

    out = _state(body.pid, p)
    out["recorded"] = {"step_id": step["id"], "choice": body.choice}
    if step["reveal"]:
        out["reveal"] = {"text": step["reveal"], "correct": correct,
                         "best_answer": None if step["correct"] is None else step["options"][step["correct"]],
                         "scored": step["scored"]}
    return JSONResponse(out)


# ---------------------------------------------------------------------
# Facilitator (access-code gated, same pattern as app.py)
# ---------------------------------------------------------------------

class AccessBody(BaseModel):
    access_code: str


@router.post("/facilitator/summary")
def summary(body: AccessBody):
    _check_code(body.access_code)
    steps = []
    for s in STEPS:
        counts = [0] * len(s["options"])
        for p in _participants.values():
            for a in p["answers"]:
                if a["step_id"] == s["id"]:
                    counts[a["choice"]] += 1
        steps.append({"id": s["id"], "kind": s["kind"], "flag": s["flag"], "stage": s["stage"], "text": s["text"],
                      "options": s["options"], "counts": counts, "correct": s["correct"] if s["scored"] else None,
                      "scored": s["scored"]})
    people = [{"label": p["label"], "answered": len(p["answers"]), "done": len(p["answers"]) >= TOTAL,
               "score": _score(p), "answers": p["answers"]} for p in _participants.values()]
    return JSONResponse({"total": TOTAL, "participants": people, "steps": steps})


@router.post("/facilitator/reset")
def reset(body: AccessBody):
    _check_code(body.access_code)
    n = len(_participants)
    _participants.clear()
    return JSONResponse({"ok": True, "cleared_count": n})
