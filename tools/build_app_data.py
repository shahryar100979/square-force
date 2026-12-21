#!/usr/bin/env python3
"""Build the web app's learning data from the iOS checkout.

Usage: python3 -I tools/build_app_data.py /path/to/square-force-ios app/data

The iOS app stays the single source of lessons, puzzles and opening names. This copies
what the browser needs and drops build-only fields.
"""
import json
import pathlib
import re
import sys

ios, out = map(pathlib.Path, sys.argv[1:3])
app = ios / "iOS" / "SquareForce"
out.mkdir(parents=True, exist_ok=True)


def key(fen):
    return " ".join(fen.split(" ")[:4])


def write(name, value):
    path = out / name
    path.write_text(json.dumps(value, separators=(",", ":"), ensure_ascii=False))
    print(f"{name}: {path.stat().st_size // 1024} KB")


# Lessons ---------------------------------------------------------------
studies = json.loads((app / "Studies.json").read_text())
keep = ["id", "phase", "title", "focus", "fen", "category", "practiceSide", "example", "exampleNotes", "practiceGoal", "recallPlies"]
lessons = [{k: s[k] for k in keep if k in s} for s in studies]

# Basics: the coach tasks written in GuidedStudy.swift (goal checks run in the browser).
source = (app / "GuidedStudy.swift").read_text()
start = source.index("    var coachTasks:[CoachLessonTask] {")
block = source[start:source.index("        default:return []", start)]
string = r'"((?:[^"\\]|\\.)*)"'


def strings(text):
    return [s.replace('\\"', '"') for s in re.findall(string, text)]


def parse_task(text, lesson_fen):
    task = {}
    m = re.search(r'id:' + string, text); task["id"] = m.group(1)
    m = re.search(r'fen:(?:' + string + r'|fen)', text); task["fen"] = m.group(1) or lesson_fen
    for field in ["piece", "prompt", "explanation", "hint", "reply"]:
        m = re.search(r'\b' + field + r':' + string, text)
        if m:
            task[field] = m.group(1).replace('\\"', '"')
    if "\\(" in json.dumps(task):
        return None
    g = re.search(r'goal:\.(\w+)(?:\(([^)]*)\))?', text)
    task["goal"] = g.group(1)
    if g.group(2):
        args = strings(g.group(2))
        if g.group(1) == "outcome":
            task["result"], task["reason"] = args[0], args[1]
        elif args:
            task["arg"] = args[0]
        elif g.group(1) == "holdDraw":
            task["arg"] = strings(g.group(2))
    s = re.search(r'setup:\((?:' + string + r'|fen|ChessPosition\.startingFEN),\[([^\]]*)\]\)', text)
    if s:
        root = s.group(1) or ("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" if "startingFEN" in s.group(0) else lesson_fen)
        task["setup"] = {"fen": root, "moves": strings(s.group(2))}
    c = re.search(r'continuation:\[([^\]]*)\]', text)
    if c:
        task["continuation"] = strings(c.group(1))
    r = re.search(r'replies:\[([^\]]*)\]', text)
    if r:
        pairs = strings(r.group(1))
        task["replies"] = dict(zip(pairs[0::2], pairs[1::2]))
    if "isComparison:true" in text:
        task["comparison"] = True
    return task


by_id = {l["id"]: l for l in lessons}
coach_tasks = {}
for case in re.finditer(r'case "([\w-]+)":return \[(.*?)\n        \]', block, re.S):
    lesson = by_id.get(case.group(1))
    if not lesson:
        continue
    tasks = []
    for item in re.split(r'\n\s*(?=\.init\()', case.group(2)):
        if ".init(" not in item:
            continue
        task = parse_task(item, lesson["fen"])
        if task:
            tasks.append(task)
    coach_tasks[lesson["id"]] = tasks
    if tasks and lesson["phase"] == "Fundamentals":
        lesson["tasks"] = tasks

# "Try alone" at the end of a lesson: its recall task, or (without one) a move of the lesson's own line.
start = source.index("    var recallTask:CoachLessonTask? {")
recall_block = source[start:source.index("        default:return nil", start)]
for case in re.finditer(r'case "([\w-]+)":return (.*)', recall_block):
    lesson = by_id.get(case.group(1))
    if not lesson:
        continue
    body, tasks = case.group(2).strip(), coach_tasks.get(case.group(1), [])
    ref = re.fullmatch(r'coachTasks(?:\[(\d+)\]|\.(first|last))', body)
    if ref:
        index = int(ref.group(1)) if ref.group(1) else 0 if ref.group(2) == "first" else -1
        task = tasks[index] if tasks and -len(tasks) <= index < len(tasks) else None
    else:
        task = parse_task(body, lesson["fen"]) if body.startswith(".init(") else None
    if task:
        lesson["recall"] = task
write("lessons.json", lessons)

# Accepted alternatives: an offline Stockfish 18 search rates these moves at least as high
# as the lesson's own move in that exact position.
stronger = json.loads((app / "StrongerAlternatives.json").read_text())
alternatives = {}
for entry in stronger["positions"]:
    moves = sorted({m["move"] for m in entry.get("moves", [])})
    if moves:
        alternatives.setdefault(key(entry["fen"]), set()).update(moves)
write("alternatives.json", {k: sorted(v) for k, v in alternatives.items()})

# Puzzles ----------------------------------------------------------------
puzzles = json.loads((app / "Puzzles.json").read_text())
write("puzzles.json", [{k: p[k] for k in ["id", "fen", "line", "rating", "themes", "setup"] if k in p} for p in puzzles])

# Opening names (CC0 Lichess chess-openings data, as bundled by the app) ----
book = json.loads((app / "opening-book.json").read_text())
write("openings.json", [[l["opening"]["name"], l["opening"]["eco"], l["line"]] for l in book["lines"]])
