"""Validate the scene run's BMP output and write a portable local index."""
import argparse
from html import escape
from pathlib import Path
import re
import struct


def check_image(path):
    data = path.read_bytes()
    offset, = struct.unpack_from("<I", data, 10)
    w, h, planes, bits = struct.unpack_from("<iiHH", data, 18)
    pitch = ((w * bits + 31) // 32) * 4
    if (data[:2] != b"BM" or planes != 1 or bits not in (24, 32) or
            (w, abs(h)) != (800, 500) or len(data) < offset + pitch * abs(h)):
        raise ValueError(f"Bad screenshot: {path}")
    pixels = {data[i:i+3] for i in range(offset, offset + pitch * abs(h), 53 * (bits // 8))}
    if len(pixels) < 2:
        raise ValueError(f"Blank screenshot: {path}")


def write_index(folder, rows):
    cards = []
    for i, name, frames, active in rows:
        check_image(folder / f"{i}.bmp")
        cards.append(f"""<a href="{i}.bmp">
<img src="{i}.bmp" alt="{escape(name)}" loading="lazy" width="800" height="500">
<b><em>{i:02}</em> {escape(name)}</b><span>第 {frames} 帧 · {active:,} 个活动粒子</span></a>""")
    if not cards:
        raise ValueError("No completed scenes")
    page = """<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>FleX · 场景截图</title>
<style>
*{box-sizing:border-box}body{background:#111418;color:#eef3f4;font:15px system-ui,"Microsoft YaHei",sans-serif;margin:4vw auto;width:92%;max-width:1540px}
h1{font-size:clamp(24px,3vw,42px);letter-spacing:-.04em;margin:.4em 0}
p,span{color:#a8b1bb}p{margin-bottom:2em}main{display:grid;gap:26px 18px;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))}
a{color:inherit;text-decoration:none}a:hover,em{color:#8ce6c1}em{font:14px monospace;margin-right:.5em}
img{display:block;width:100%;height:auto;background:#22272e;border-radius:5px}b,span{display:block;margin-top:.65em}span{font-size:13px;margin-top:.25em}
</style>
<h1>FleX · OpenGL Compute</h1>
<p>共 COUNT 个场景。编号对应启动参数 <code>-scene=</code>，点击截图可查看原图。</p><main>"""
    dest = folder / "index.html"
    dest.write_text(page.replace("COUNT", str(len(cards))) + "\n".join(cards) + "</main></html>", encoding="utf8")
    print(f"Verified {len(cards)} screenshots. Index: {dest}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("screenshots", type=Path)
    parser.add_argument("log", type=Path)
    opts = parser.parse_args()
    log = opts.log.read_text(encoding="utf8", errors="replace")
    matches = re.findall(r"^(\d+)  *(.+?) \['frames=(\d+) active=(\d+) ", log, re.M)
    write_index(opts.screenshots, [(int(i), name, int(f), int(n)) for i, name, f, n in matches])
