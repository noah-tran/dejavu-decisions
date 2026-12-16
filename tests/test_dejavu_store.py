import json
import pathlib
import subprocess
import sys
import tempfile
import unittest

SCRIPT_PATH = (
    pathlib.Path(__file__).resolve().parent.parent
    / "skills"
    / "dejavu"
    / "scripts"
    / "dejavu_store.py"
)
SAMPLE_WORKSPACE = (
    pathlib.Path(__file__).resolve().parent.parent / "examples" / "sample-workspace"
)


def run_cli(*args: str) -> dict:
    proc = subprocess.run(
        [sys.executable, str(SCRIPT_PATH), *args],
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout)


class TestDejavuStore(unittest.TestCase):
    def test_zero_day_workspace_search_without_db(self) -> None:
        """Day-zero search finds Net-60 and uncapped liability before .dejavu/ exists."""
        result = run_cli(
            "search",
            "Net-60 uncapped liability",
            "--workspace",
            str(SAMPLE_WORKSPACE),
        )
        self.assertFalse(result["store_exists"])
        self.assertEqual(result["logged_decisions"], [])

        files = [item["file"] for item in result["workspace_precedents"]]
        self.assertIn("client-acme-notes.md", files)
        self.assertIn("draft-contract-v2.md", files)

    def test_log_search_list_and_undo_lifecycle(self) -> None:
        """log writes Markdown + SQLite FTS5, updates .gitignore, search finds it, undo removes both."""
        with tempfile.TemporaryDirectory() as tmp:
            workspace = pathlib.Path(tmp)
            # Simulate a git repository so .gitignore auto-update is tested
            (workspace / ".git").mkdir()
            (workspace / "notes.md").write_text(
                "Past note: standard payment terms are Net-30 maximum.\n",
                encoding="utf-8",
            )

            logged = run_cli(
                "log",
                "--title",
                "Reject Net-60 on sub-$50k deals",
                "--decision",
                "Hold firm at Net-30 maximum for all deals under $50k ACV.",
                "--rationale",
                "Two Q1 Net-60 invoices went 75+ days overdue.",
                "--constraints",
                "Net-30 max; <$50k ACV",
                "--source",
                "client-acme-notes.md",
                "--workspace",
                str(workspace),
            )
            self.assertEqual(logged["status"], "logged")
            self.assertTrue(logged["id"].startswith("DEC-"))
            self.assertTrue(logged["gitignore_updated"])

            # Verify .gitignore ignores binary DBs while keeping decisions.md trackable
            gitignore_text = (workspace / ".gitignore").read_text(encoding="utf-8")
            self.assertIn(".dejavu/*.db*", gitignore_text)

            # Verify Markdown file contains the entry
            md_path = workspace / ".dejavu" / "decisions.md"
            self.assertTrue(md_path.exists())
            md_content = md_path.read_text(encoding="utf-8")
            self.assertIn(logged["id"], md_content)
            self.assertIn("Reject Net-60 on sub-$50k deals", md_content)

            # Search with special characters (hyphens, $, ?, quotes) must not crash FTS5
            found = run_cli(
                "search",
                '"Net-60" $50k? OR NOT',
                "--workspace",
                str(workspace),
            )
            self.assertTrue(found["store_exists"])
            self.assertEqual(len(found["logged_decisions"]), 1)
            self.assertEqual(found["logged_decisions"][0]["id"], logged["id"])
            self.assertTrue(
                any(p["file"] == "notes.md" for p in found["workspace_precedents"])
            )

            # List returns the logged decision
            listed = run_cli("list", "--limit", "10", "--workspace", str(workspace))
            self.assertEqual(len(listed["decisions"]), 1)
            self.assertEqual(listed["decisions"][0]["id"], logged["id"])

            # Undo removes from both SQLite and Markdown
            undone = run_cli("undo", "--workspace", str(workspace))
            self.assertEqual(undone["status"], "undone")
            self.assertEqual(undone["removed_id"], logged["id"])
            self.assertTrue(undone["markdown_updated"])

            listed_after = run_cli("list", "--limit", "10", "--workspace", str(workspace))
            self.assertEqual(listed_after["decisions"], [])
            self.assertNotIn(logged["id"], md_path.read_text(encoding="utf-8"))

            # Second undo is a clean noop
            noop = run_cli("undo", "--workspace", str(workspace))
            self.assertEqual(noop["status"], "noop")


if __name__ == "__main__":
    unittest.main()
