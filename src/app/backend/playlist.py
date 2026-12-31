"""Lists the tracks of a Spotify or YouTube playlist, without downloading them."""
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor


def spotify_tracks(playlist_id: str, limit: int) -> tuple:
    from spotapi import PublicPlaylist

    data = PublicPlaylist(playlist_id).get_playlist_info(limit=limit)
    playlist = data["data"]["playlistV2"]
    tracks = []
    for item in playlist["content"]["items"]:
        track = item["itemV2"]["data"]
        uri = track.get("uri", "")
        if not uri.startswith("spotify:track:"):
            continue
        artists = ", ".join(a["profile"]["name"] for a in track["artists"]["items"])
        covers = (track["albumOfTrack"].get("coverArt") or {}).get("sources") or [{}]
        tracks.append({
            "title": f"{track['name']} - {artists}",
            "thumbnail": covers[0].get("url", ""),
            "source": "https://open.spotify.com/track/" + uri.split(":")[2],
        })
    return playlist.get("name") or "Spotify playlist", tracks


def youtube_tracks(url: str, limit: int) -> tuple:
    from pytubefix import Playlist

    def describe(video):
        try:
            return {"title": video.title, "thumbnail": video.thumbnail_url, "source": video.watch_url}
        except Exception:
            return None  # private or deleted video

    playlist = Playlist(url)
    videos = list(playlist.videos[:limit])
    with ThreadPoolExecutor(max_workers=8) as pool:
        tracks = [track for track in pool.map(describe, videos) if track]
    try:
        name = playlist.title
    except Exception:
        name = "YouTube playlist"  # some playlists expose no title
    return name, tracks


def playlist_tracks(url: str, limit: int) -> tuple:
    spotify = re.match(r"^(?:https://open\.spotify\.com/(?:intl-\w+/)?playlist/|spotify:playlist:)(\w+)", url)
    if spotify:
        return spotify_tracks(spotify.group(1), limit)
    if re.match(r"^https://(www\.|music\.)?youtube\.com/.*[?&]list=[\w-]+", url):
        return youtube_tracks(url, limit)
    raise ValueError("Not a Spotify or YouTube playlist link")


if __name__ == "__main__":
    try:
        name, found = playlist_tracks(sys.argv[1].strip(), int(sys.argv[2]))
        print(json.dumps({"status": "success", "name": name, "tracks": found}))
    except Exception as exc:
        print(json.dumps({"status": "error", "message": str(exc)}))
