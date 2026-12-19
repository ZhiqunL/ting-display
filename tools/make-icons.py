"""產生本機眼睛圖示。輸入為尺寸，輸出為 PNG；無第三方套件。"""
import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)


def make_icon(size):
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            nx, ny = (x + .5) / size - .5, (y + .5) / size - .5
            # 眼形位於中央安全區，圖示背景保持實色。
            eye = abs(nx) < .34 and abs(ny) < .19 * (1 - (nx / .34) ** 2)
            pupil = math.hypot(nx, ny) < .095
            color = (23, 60, 56)
            if eye:
                color = (201, 245, 218)
            if pupil:
                color = (23, 108, 94)
            rows.extend(color)
    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b"")
    (ROOT / f"icon-{size}.png").write_bytes(png)


for dimension in (192, 512):
    make_icon(dimension)
