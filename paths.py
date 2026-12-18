from pathlib import Path
import os

SOURCE = Path(__file__).resolve().parent
DATA = Path(os.environ.get("BRC_DATA_DIR", Path(os.environ["LOCALAPPDATA"]) / "BRC-Rail-Radar")).resolve()
if DATA.is_relative_to(SOURCE) or DATA == SOURCE.parent:
    raise ValueError("Choose a separate private data directory")

