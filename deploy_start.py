"""Initialize the persistent database on first deployment, then start TOS."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parent
SEED_DATABASE = ROOT / "data" / "tos.sqlite"
RUNTIME_DATABASE = Path(
    os.environ.get("TOS_DB_PATH", "/var/data/tos.sqlite")
).resolve()


def main() -> None:
    if not SEED_DATABASE.is_file():
        raise SystemExit(f"Seed database not found: {SEED_DATABASE}")
    RUNTIME_DATABASE.parent.mkdir(parents=True, exist_ok=True)
    if RUNTIME_DATABASE != SEED_DATABASE.resolve() and not RUNTIME_DATABASE.exists():
        shutil.copy2(SEED_DATABASE, RUNTIME_DATABASE)

    os.environ["TOS_DB_PATH"] = str(RUNTIME_DATABASE)
    subprocess.run(
        [sys.executable, str(ROOT / "migrate.py"), "--database", str(RUNTIME_DATABASE)],
        check=True,
        cwd=ROOT,
    )
    os.execv(sys.executable, [sys.executable, str(ROOT / "app.py")])


if __name__ == "__main__":
    main()
