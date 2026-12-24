"""Exercise the Actions classifier against real Git history without workspace tools."""

import os
import subprocess
import tempfile
import unittest
from pathlib import Path

from markdown import docs_only


def git(*args):
    """Run fixture commands in the disposable repository, failing on Git errors."""
    return subprocess.check_output(["git", *args], text=True).strip()


def commit(path):
    """Record staged fixture edits plus a new file and return the resulting SHA."""
    Path(path).write_text("fixture")
    git("add", ".")
    git("commit", "--no-gpg-sign", "-qm", "fixture")
    return git("rev-parse", "HEAD")


class MarkdownTests(unittest.TestCase):
    """Check full event ranges and conservative handling of uncertain paths."""

    def test_history(self):
        """Cover divergent PRs, multi-commit pushes, renames and missing history."""
        with tempfile.TemporaryDirectory() as directory:
            original = os.getcwd()
            try:
                os.chdir(directory)
                git("init", "-q")
                git("config", "user.name", "Fixture")
                git("config", "user.email", "fixture@example.org")
                base = commit("README.md")
                main = commit("source.ts")
                git("checkout", "-q", "--detach", base)
                Path("docs").mkdir()
                docs = commit("docs/a b.md" if os.name == "nt" else "docs/a\nb.md")
                self.assertTrue(docs_only("pull_request", main, docs))
                self.assertTrue(docs_only("push", base, docs))
                self.assertFalse(docs_only("push", main, docs))
                self.assertFalse(docs_only("push", docs, docs))
                self.assertFalse(docs_only("workflow_dispatch", base, docs))
                self.assertFalse(docs_only("push", "0" * 40, docs))
                git("rm", "-q", "README.md")
                deleted = commit("AGENTS.md")
                self.assertTrue(docs_only("push", docs, deleted))
                code = commit("code.ts")
                mixed = commit("extra.md")
                self.assertFalse(docs_only("pull_request", base, mixed))
                self.assertFalse(docs_only("push", deleted, mixed))
                git("mv", "code.ts", "code.md")
                renamed = commit("another.md")
                self.assertFalse(docs_only("push", code, renamed))
                Path("assets").mkdir()
                asset = commit("assets/prompt.md")
                self.assertFalse(docs_only("push", renamed, asset))
            finally:
                os.chdir(original)


if __name__ == "__main__":
    unittest.main()
