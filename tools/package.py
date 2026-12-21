"""交付打包模塊。輸入為專案檔案，輸出為 ZIP、測試報告與雜湊資訊。"""
import hashlib
import json
import shutil
from datetime import datetime
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent.parent
RELEASE = ROOT / "release"
FILES = [
    "index.html", "style.css", "version.js", "app.js", "core.js", "display-tools.js", "speech.js", "sw.js", "manifest.webmanifest",
    "icon-192.png", "icon-512.png", ".gitignore", "package.json", "README.md", "CHANGELOG.md",
    "TEST-REPORT.md", "tests/core.test.js", "tests/interface.test.js",
    "tests/offline.test.js", "tests/features.test.js", "tools/serve.py", "tools/make-icons.py", "tools/package.py",
]


def package():
    RELEASE.mkdir(exist_ok=True)
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    archive = RELEASE / f"ting-display-{version}-{stamp}.zip"
    with ZipFile(archive, "w", ZIP_DEFLATED) as output:
        for name in FILES:
            output.write(ROOT / name, name)
    report = RELEASE / f"test-report-{stamp}.md"
    shutil.copyfile(ROOT / "TEST-REPORT.md", report)
    info = {
        "version": version,
        "archive": archive.name,
        "bytes": archive.stat().st_size,
        "sha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
        "report": report.name,
        "files": FILES,
    }
    (RELEASE / f"delivery-{stamp}.json").write_text(
        json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(info, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    package()
