"""Prints what YouTube channels are streaming right now, and whether it is about New Year."""
import html
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor

import requests

# No bare "2027": news titles also use it for elections.
NEW_YEAR = re.compile(
    r"new year|\bnye\b|nouvel an|nouvelle ann[ée]e|r[ée]veillon|saint.sylvestre|firework|feux? d.artifice"
    r"|silvester|neujahr|feuerwerk|a[ñn]o nuevo|nochevieja|ano novo|virada|capodanno"
    r"|y[ıi]lba[şs][ıi]|yeni y[ıi]l|tahun baru|新年|跨年|年越し|カウントダウン|새해|제야",
    re.IGNORECASE,
)


def live_video(handle: str):
    try:
        page = requests.get(
     f"https://www.youtube.com/@{handle}/live",
     timeout=15,
     headers={"Accept-Language": "en"},
     cookies={"CONSENT": "YES+1", "SOCS": "CAI"},
        ).text
    except requests.RequestException:
        return None
    video = re.search(r'<link rel="canonical" href="https://www\.youtube\.com/watch\?v=([\w-]{11})"', page)
    if not (video and '"isLiveNow":true' in page and '"playableInEmbed":true' in page):
        return None
    found = re.search(r"<title>(.*?)</title>", page, re.DOTALL)
    title = html.unescape(found.group(1)).removesuffix(" - YouTube") if found else ""
    return {"channel": handle, "video": video.group(1), "title": title, "newYear": bool(NEW_YEAR.search(title))}


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=16) as pool:
        lives = [live for live in pool.map(live_video, sys.argv[1:]) if live]
    print(json.dumps({"lives": lives}))
