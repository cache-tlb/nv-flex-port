"""Assemble the standalone static site. Only the Python standard library is needed."""
from pathlib import Path
import json
import shutil
import uuid

source = Path(__file__).resolve().parent
root = source.parent
destination = source / "dist"


def build():
    manifest = json.loads((source / "scenes/index.json").read_text(encoding="utf-8"))
    if [item["id"] for item in manifest] != list(range(67)):
        raise ValueError("Invalid scene index")
    stage = source / (".staging-" + uuid.uuid4().hex)
    stage.mkdir()
    try:
        for pattern in ("*.html", "*.css", "*.js", "*.svg"):
            for item in source.glob(pattern):
                shutil.copy2(item, stage)
        for directory in ("shaders", "init"):
            shutil.copytree(source / directory, stage / directory)
        for directory in ("data", "licenses"):
            shutil.copytree(root / directory, stage / directory)
        (stage / ".nojekyll").touch()
        (stage / "scenes").mkdir()
        shutil.copy2(source / "scenes/index.json", stage / "scenes")
        if destination.is_symlink() or destination.resolve() != destination:
            raise ValueError("Expected a local flex_web/dist directory")
        if destination.exists():
            shutil.rmtree(destination)
        stage.rename(destination)
    finally:
        if stage.exists():
            shutil.rmtree(stage)
    print(f"WebGPU: {len(manifest)} scenes -> {destination}")


if __name__ == "__main__":
    build()
