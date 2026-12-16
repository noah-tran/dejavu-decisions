#!/usr/bin/env python3
"""Déjà Vu Decision & Assumption Drift Store CLI.

Zero external dependencies (Python 3 standard library only: sqlite3, argparse,
pathlib, re, json, datetime). Supports:
  - log:    Append Markdown entry to .dejavu/decisions.md & index into FTS5 DB
  - search: Query .dejavu/decisions.db (FTS5 BM25) + zero-day workspace scan
  - undo:   Remove the most recent decision from DB and .dejavu/decisions.md
  - list:   List recent logged decisions
"""

from __future__ import annotations

import argparse
import datetime
import json
import pathlib
import re
import sqlite3
import sys
import time
from typing import Any

STORE_DIR_NAME = ".dejavu"
MARKDOWN_FILE_NAME = "decisions.md"
DB_FILE_NAME = "decisions.db"
GITIGNORE_RULE = ".dejavu/*.db*"

EXCLUDED_DIRS = {
    ".git",
    ".dejavu",
    "node_modules",
    "__pycache__",
    ".venv",
    "venv",
    "dist",
    "build",
    ".next",
    ".cache",
}
SCAN_EXTENSIONS = {".md", ".txt", ".csv"}
MAX_SCAN_FILE_BYTES = 512 * 1024
FTS5_RESERVED = {"AND", "OR", "NOT", "NEAR"}


def get_store_paths(workspace: pathlib.Path) -> tuple[pathlib.Path, pathlib.Path, pathlib.Path]:
    store_dir = workspace / STORE_DIR_NAME
    return store_dir, store_dir / MARKDOWN_FILE_NAME, store_dir / DB_FILE_NAME


def ensure_gitignore_rule(workspace: pathlib.Path) -> bool:
    """If workspace is a git repo, ensure .dejavu/*.db* is gitignored while keeping decisions.md tracked."""
    if not (workspace / ".git").exists():
        return False

    gitignore_path = workspace / ".gitignore"
    existing = ""
    if gitignore_path.exists():
        existing = gitignore_path.read_text(encoding="utf-8", errors="ignore")
        lines = {line.strip() for line in existing.splitlines()}
        if GITIGNORE_RULE in lines:
            return False

    prefix = ""
    if existing and not existing.endswith("\n"):
        prefix = "\n"
    addition = f"{prefix}# Déjà Vu SQLite FTS5 index (keep .dejavu/decisions.md tracked)\n{GITIGNORE_RULE}\n"
    with gitignore_path.open("a", encoding="utf-8") as f:
        f.write(addition)
    return True


def init_db(db_path: pathlib.Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS decisions (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            id TEXT UNIQUE NOT NULL,
            created_at TEXT NOT NULL,
            title TEXT NOT NULL,
            decision TEXT NOT NULL,
            rationale TEXT NOT NULL,
            constraints TEXT NOT NULL,
            source TEXT NOT NULL
        );

        CREATE VIRTUAL TABLE IF NOT EXISTS decisions_fts USING fts5(
            id UNINDEXED,
            title,
            decision,
            rationale,
            constraints,
            source,
            tokenize = 'unicode61'
        );
        """
    )
    conn.commit()
    return conn


def next_decision_id(conn: sqlite3.Connection, now: datetime.datetime) -> str:
    year = now.strftime("%Y")
    prefix = f"DEC-{year}-"
    rows = conn.execute(
        "SELECT id FROM decisions WHERE id LIKE ?", (f"{prefix}%",)
    ).fetchall()
    max_num = 0
    for row in rows:
        suffix = row["id"][len(prefix) :]
        if suffix.isdigit():
            max_num = max(max_num, int(suffix))
    return f"{prefix}{max_num + 1:03d}"


def format_markdown_entry(entry: dict[str, str]) -> str:
    return (
        f"<!-- dejavu:id={entry['id']} -->\n"
        f"## {entry['id']} — {entry['title']}\n"
        f"- **Date:** {entry['created_at']}\n"
        f"- **Decision:** {entry['decision']}\n"
        f"- **Rationale:** {entry['rationale']}\n"
        f"- **Constraints:** {entry['constraints']}\n"
        f"- **Source:** {entry['source']}\n"
        f"<!-- /dejavu:id={entry['id']} -->\n"
    )


def append_markdown_entry(md_path: pathlib.Path, entry: dict[str, str]) -> None:
    md_path.parent.mkdir(parents=True, exist_ok=True)
    header = "# Déjà Vu Decision Log\n\n"
    block = format_markdown_entry(entry)
    if not md_path.exists():
        md_path.write_text(header + block + "\n", encoding="utf-8")
        return

    current = md_path.read_text(encoding="utf-8", errors="ignore")
    sep = "\n" if current.endswith("\n") else "\n\n"
    if current.endswith("\n\n"):
        sep = ""
    md_path.write_text(current + sep + block + "\n", encoding="utf-8")


def remove_markdown_entry(md_path: pathlib.Path, decision_id: str) -> bool:
    if not md_path.exists():
        return False
    content = md_path.read_text(encoding="utf-8", errors="ignore")
    pattern = re.compile(
        rf"<!-- dejavu:id={re.escape(decision_id)} -->.*?<!-- /dejavu:id={re.escape(decision_id)} -->\s*",
        re.DOTALL,
    )
    updated, count = pattern.subn("", content, count=1)
    if count > 0:
        md_path.write_text(updated.rstrip() + "\n", encoding="utf-8")
        return True
    return False


def tokenize_query(query: str) -> list[str]:
    cleaned = re.sub(r"[^\w\s]", " ", query, flags=re.UNICODE)
    tokens: list[str] = []
    seen: set[str] = set()
    for raw in cleaned.split():
        tok = raw.strip().lower()
        if not tok or tok.upper() in FTS5_RESERVED:
            continue
        if tok not in seen:
            seen.add(tok)
            tokens.append(tok)
    return tokens


def build_safe_fts5_query(query: str) -> str | None:
    tokens = tokenize_query(query)
    if not tokens:
        return None
    parts = [f'"{t}"*' if len(t) >= 2 else f'"{t}"' for t in tokens]
    if len(parts) == 1:
        return parts[0]
    phrase = '"' + " ".join(tokens) + '"'
    return f"({phrase} OR " + " OR ".join(parts) + ")"


def search_db(db_path: pathlib.Path, query: str, limit: int) -> list[dict[str, Any]]:
    if not db_path.exists():
        return []
    fts_query = build_safe_fts5_query(query)
    if not fts_query:
        return []

    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            """
            SELECT
                d.id,
                d.created_at,
                d.title,
                d.decision,
                d.rationale,
                d.constraints,
                d.source,
                bm25(decisions_fts, 0.0, 5.0, 3.0, 2.0, 3.0, 1.0) AS score
            FROM decisions_fts
            JOIN decisions d ON d.id = decisions_fts.id
            WHERE decisions_fts MATCH ?
            ORDER BY score ASC, d.seq DESC
            LIMIT ?
            """,
            (fts_query, limit),
        ).fetchall()
        return [
            {
                "id": r["id"],
                "date": r["created_at"],
                "title": r["title"],
                "decision": r["decision"],
                "rationale": r["rationale"],
                "constraints": r["constraints"],
                "source": r["source"],
            }
            for r in rows
        ]
    except sqlite3.OperationalError:
        return []
    finally:
        conn.close()


def scan_workspace_files(
    workspace: pathlib.Path, query: str, limit: int
) -> list[dict[str, Any]]:
    """Zero-day fallback: scan existing .md, .txt, .csv files in workspace."""
    tokens = tokenize_query(query)
    if not tokens or not workspace.exists():
        return []

    # Prioritize tokens of length >= 2 for cleaner matching
    significant = [t for t in tokens if len(t) >= 2] or tokens
    matches: list[tuple[int, int, dict[str, Any]]] = []

    def walk(directory: pathlib.Path) -> None:
        try:
            entries = sorted(directory.iterdir(), key=lambda p: p.name.lower())
        except OSError:
            return
        for entry in entries:
            if entry.is_dir():
                if entry.name in EXCLUDED_DIRS or entry.name.startswith("."):
                    continue
                walk(entry)
            elif entry.is_file() and entry.suffix.lower() in SCAN_EXTENSIONS:
                try:
                    if entry.stat().st_size > MAX_SCAN_FILE_BYTES:
                        continue
                    text = entry.read_text(encoding="utf-8", errors="ignore")
                except OSError:
                    continue

                lower_text = text.lower()
                matched_terms = [t for t in significant if t in lower_text]
                if not matched_terms:
                    continue

                snippets: list[dict[str, Any]] = []
                total_hits = 0
                for idx, line in enumerate(text.splitlines(), start=1):
                    lower_line = line.lower()
                    line_hits = [t for t in matched_terms if t in lower_line]
                    if line_hits:
                        total_hits += len(line_hits)
                        if len(snippets) < 3:
                            snippets.append(
                                {
                                    "line": idx,
                                    "text": line.strip()[:240],
                                }
                            )

                rel_path = entry.relative_to(workspace).as_posix()
                matches.append(
                    (
                        len(matched_terms),
                        total_hits,
                        {
                            "file": rel_path,
                            "matched_terms": matched_terms,
                            "snippets": snippets,
                        },
                    )
                )

    walk(workspace)
    matches.sort(key=lambda item: (-item[0], -item[1], item[2]["file"]))
    return [item[2] for item in matches[:limit]]


def cmd_log(args: argparse.Namespace) -> int:
    workspace = pathlib.Path(args.workspace).resolve()
    _, md_path, db_path = get_store_paths(workspace)

    conn = init_db(db_path)
    try:
        now = datetime.datetime.now(datetime.timezone.utc)
        decision_id = next_decision_id(conn, now)
        entry = {
            "id": decision_id,
            "created_at": now.strftime("%Y-%m-%d"),
            "title": args.title.strip(),
            "decision": args.decision.strip(),
            "rationale": (args.rationale or "Not stated").strip(),
            "constraints": (args.constraints or "None stated").strip(),
            "source": (args.source or "conversation").strip(),
        }

        conn.execute(
            """
            INSERT INTO decisions (id, created_at, title, decision, rationale, constraints, source)
            VALUES (:id, :created_at, :title, :decision, :rationale, :constraints, :source)
            """,
            entry,
        )
        conn.execute(
            """
            INSERT INTO decisions_fts (id, title, decision, rationale, constraints, source)
            VALUES (:id, :title, :decision, :rationale, :constraints, :source)
            """,
            entry,
        )
        conn.commit()
    finally:
        conn.close()

    append_markdown_entry(md_path, entry)
    gitignore_updated = ensure_gitignore_rule(workspace)

    print(
        json.dumps(
            {
                "status": "logged",
                "id": entry["id"],
                "title": entry["title"],
                "date": entry["created_at"],
                "markdown_path": str(md_path),
                "db_path": str(db_path),
                "gitignore_updated": gitignore_updated,
            },
            indent=2,
        )
    )
    return 0


def cmd_search(args: argparse.Namespace) -> int:
    start = time.perf_counter()
    workspace = pathlib.Path(args.workspace).resolve()
    _, _, db_path = get_store_paths(workspace)

    logged = search_db(db_path, args.query, args.limit)
    workspace_hits = scan_workspace_files(workspace, args.query, args.limit)
    elapsed_ms = round((time.perf_counter() - start) * 1000, 2)

    print(
        json.dumps(
            {
                "query": args.query,
                "elapsed_ms": elapsed_ms,
                "store_exists": db_path.exists(),
                "logged_decisions": logged,
                "workspace_precedents": workspace_hits,
            },
            indent=2,
        )
    )
    return 0


def cmd_undo(args: argparse.Namespace) -> int:
    workspace = pathlib.Path(args.workspace).resolve()
    _, md_path, db_path = get_store_paths(workspace)

    if not db_path.exists():
        print(
            json.dumps(
                {"status": "noop", "message": "No decision store found to undo."}
            )
        )
        return 0

    conn = init_db(db_path)
    try:
        row = conn.execute(
            "SELECT seq, id, title FROM decisions ORDER BY seq DESC LIMIT 1"
        ).fetchone()
        if not row:
            print(
                json.dumps(
                    {"status": "noop", "message": "No logged decisions to undo."}
                )
            )
            return 0

        decision_id = row["id"]
        title = row["title"]
        conn.execute("DELETE FROM decisions WHERE seq = ?", (row["seq"],))
        conn.execute("DELETE FROM decisions_fts WHERE id = ?", (decision_id,))
        conn.commit()
    finally:
        conn.close()

    md_removed = remove_markdown_entry(md_path, decision_id)
    print(
        json.dumps(
            {
                "status": "undone",
                "removed_id": decision_id,
                "removed_title": title,
                "markdown_updated": md_removed,
            },
            indent=2,
        )
    )
    return 0


def cmd_list(args: argparse.Namespace) -> int:
    workspace = pathlib.Path(args.workspace).resolve()
    _, _, db_path = get_store_paths(workspace)

    if not db_path.exists():
        print(json.dumps({"store_exists": False, "decisions": []}, indent=2))
        return 0

    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            """
            SELECT id, created_at, title, decision, rationale, constraints, source
            FROM decisions
            ORDER BY seq DESC
            LIMIT ?
            """,
            (args.limit,),
        ).fetchall()
        items = [
            {
                "id": r["id"],
                "date": r["created_at"],
                "title": r["title"],
                "decision": r["decision"],
                "rationale": r["rationale"],
                "constraints": r["constraints"],
                "source": r["source"],
            }
            for r in rows
        ]
    finally:
        conn.close()

    print(json.dumps({"store_exists": True, "decisions": items}, indent=2))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="dejavu_store.py",
        description="Déjà Vu local decision & precedent store (Python stdlib + SQLite FTS5).",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_log = sub.add_parser("log", help="Log a finalized decision to Markdown & SQLite FTS5")
    p_log.add_argument("--title", required=True, help="Concise 5-8 word summary")
    p_log.add_argument("--decision", required=True, help="What was decided")
    p_log.add_argument("--rationale", default="Not stated", help="Why it was decided")
    p_log.add_argument("--constraints", default="None stated", help="Key numbers, terms, or boundaries")
    p_log.add_argument("--source", default="conversation", help="Source file or 'conversation'")
    p_log.add_argument("--workspace", default=".", help="Workspace root directory")
    p_log.set_defaults(func=cmd_log)

    p_search = sub.add_parser("search", help="Search logged decisions and workspace files")
    p_search.add_argument("query", help="Keywords or terms to search")
    p_search.add_argument("--workspace", default=".", help="Workspace root directory")
    p_search.add_argument("--limit", type=int, default=5, help="Max results per source")
    p_search.set_defaults(func=cmd_search)

    p_undo = sub.add_parser("undo", help="Undo the most recently logged decision")
    p_undo.add_argument("--workspace", default=".", help="Workspace root directory")
    p_undo.set_defaults(func=cmd_undo)

    p_list = sub.add_parser("list", help="List recent logged decisions")
    p_list.add_argument("--limit", type=int, default=10, help="Max decisions to return")
    p_list.add_argument("--workspace", default=".", help="Workspace root directory")
    p_list.set_defaults(func=cmd_list)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
