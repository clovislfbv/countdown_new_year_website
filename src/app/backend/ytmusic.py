import json
import sys

from ytmusicapi import YTMusic

results = YTMusic().search(sys.argv[1], filter="songs", limit=7)
print(json.dumps([
    {
        "name": track["title"],
 "artist": ", ".join(artist["name"] for artist in track.get("artists") or []),
        "url": "https://www.youtube.com/watch?v=" + track["videoId"],
        "album_image": track["thumbnails"][-1]["url"] if track.get("thumbnails") else None,
 "id": track["videoId"],
        "source": "YouTube Music",
    }
    for track in results if track.get("videoId")
][:7]))
