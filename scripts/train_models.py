"""Train both TRACE models from the repo root: python scripts/train_models.py"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "server"))

from ai.train import main  # noqa: E402

if __name__ == "__main__":
    main()
