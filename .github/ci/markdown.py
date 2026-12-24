"""Classify Git changes for Actions. Callers own job selection and status checks."""

import os
import subprocess
from pathlib import PurePosixPath


def documentation(path):
    """Recognize repository docs while preserving CI for runtime Markdown assets."""
    file = PurePosixPath(os.fsdecode(path))
    return file.suffix == ".md" and (
        len(file.parts) == 1
        or file.parts[0] in {"docs", "specs"}
        or file.name in {"README.md", "AGENTS.md", "AGENTS.override.md"}
        or path == b"apps/cosmo-web/TASK-VIEWS.md"
    )


def docs_only(event, base, head):
    """Check immutable Actions endpoints, falling back to builds on unknown history."""
    if event not in {"pull_request", "push"} or not base or not head or base == "0" * 40:
        return False
    revisions = [f"{base}...{head}"] if event == "pull_request" else [base, head]
    result = subprocess.run(
        ["git", "diff", "--no-renames", "--name-only", "-z", *revisions, "--"],
        stdout=subprocess.PIPE,
    )
    paths = result.stdout.rstrip(b"\0").split(b"\0")
    return result.returncode == 0 and all(map(documentation, paths))


if __name__ == "__main__":
    print(str(docs_only(os.getenv("GITHUB_EVENT_NAME"), os.getenv("BASE"), os.getenv("HEAD_SHA"))).lower())
