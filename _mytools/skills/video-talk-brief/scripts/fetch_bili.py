#!/usr/bin/env python3
"""Fetch Bilibili video metadata and its best audio stream.

The audio stream is what an ASR model needs; the metadata becomes the header of
the brief (title, speaker, event, duration, description). Bilibili serves the
audio as a separate DASH track, so this never downloads video.

Usage:
    python fetch_bili.py "https://www.bilibili.com/video/BV1xx411c7xx" --out DIR
    python fetch_bili.py BV1xx411c7xx --out DIR --page 2

The result JSON is written to --result (stdout stays free for humans);
progress lines go to stderr.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time

import requests

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
HEADERS = {"User-Agent": UA, "Referer": "https://www.bilibili.com/"}
API = "https://api.bilibili.com"
PAGE_RE = re.compile(r"BV[0-9A-Za-z]{10}")
AV_RE = re.compile(r"av(\d+)", re.IGNORECASE)


def log(message: str) -> None:
    print(message, file=sys.stderr, flush=True)


def get_json(url: str, params: dict | None = None) -> dict:
    response = requests.get(url, headers=HEADERS, params=params, timeout=30)
    response.raise_for_status()
    payload = response.json()
    if payload.get("code") != 0:
        raise SystemExit(
            f"bilibili api error {payload.get('code')}: {payload.get('message')}"
        )
    return payload["data"]


def resolve_id(target: str) -> dict:
    """Return {"bvid": ...} or {"aid": ...} for a URL, BV id, or av id."""
    found = PAGE_RE.search(target)
    if found:
        return {"bvid": found.group(0)}
    found = AV_RE.search(target)
    if found:
        return {"aid": int(found.group(1))}
    if target.startswith("http"):
        response = requests.get(target, headers=HEADERS, timeout=20, allow_redirects=True)
        found = PAGE_RE.search(response.url)
        if found:
            return {"bvid": found.group(0)}
        raise SystemExit(f"no BV id after redirect: {response.url}")
    raise SystemExit(f"not a Bilibili URL, BV id, or av id: {target}")


def pick_audio(dash: dict) -> dict:
    tracks = dash.get("audio") or []
    if not tracks:
        raise SystemExit("playurl returned no DASH audio track")
    return max(tracks, key=lambda track: track.get("bandwidth", 0))


def download(url: str, dest: str) -> int:
    """Download with range resume; returns the final byte size."""
    headers = {"User-Agent": UA, "Referer": "https://www.bilibili.com/"}
    part = dest + ".part"
    offset = os.path.getsize(part) if os.path.exists(part) else 0
    if offset:
        headers["Range"] = f"bytes={offset}-"
    with requests.get(url, headers=headers, stream=True, timeout=60) as response:
        if response.status_code == 416:
            os.replace(part, dest)
            return os.path.getsize(dest)
        response.raise_for_status()
        if offset and response.status_code != 206:
            offset = 0
        mode = "ab" if offset else "wb"
        total = offset + int(response.headers.get("Content-Length") or 0)
        done = offset
        last = 0.0
        with open(part, mode) as handle:
            for chunk in response.iter_content(chunk_size=1 << 20):
                if not chunk:
                    continue
                handle.write(chunk)
                done += len(chunk)
                now = time.time()
                if now - last > 2.0:
                    last = now
                    if total:
                        log(f"  audio {done / 1048576:.1f}/{total / 1048576:.1f} MB")
                    else:
                        log(f"  audio {done / 1048576:.1f} MB")
    os.replace(part, dest)
    return os.path.getsize(dest)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("target", help="video URL, BV id, or av id")
    parser.add_argument("--out", required=True, help="directory for audio + meta")
    parser.add_argument("--page", type=int, default=1, help="1-based page number")
    parser.add_argument("--result", required=True, help="path for the result JSON")
    args = parser.parse_args()

    os.makedirs(args.out, exist_ok=True)
    identifier = resolve_id(args.target)
    view = get_json(f"{API}/x/web-interface/view", identifier)

    pages = view.get("pages") or []
    if args.page < 1 or args.page > max(len(pages), 1):
        raise SystemExit(f"page {args.page} out of range (video has {len(pages)} pages)")
    page = pages[args.page - 1] if pages else {}
    cid = page.get("cid") or view.get("cid")

    log(f"title: {view.get('title')}")
    log(f"owner: {(view.get('owner') or {}).get('name')}  duration: {view.get('duration')}s")

    play = get_json(
        f"{API}/x/player/playurl",
        {
            "bvid": view.get("bvid"),
            "cid": cid,
            "fnval": 16,
            "fnver": 0,
            "fourk": 1,
        },
    )
    track = pick_audio(play.get("dash") or {})
    url = track.get("baseUrl") or track.get("base_url")
    if not url:
        raise SystemExit("audio track has no baseUrl")

    # Bilibili DASH audio is AAC in an MP4 container; PyAV decodes it either way.
    audio_path = os.path.join(args.out, "audio.m4a")
    size = download(url, audio_path)
    log(f"audio saved: {audio_path} ({size / 1048576:.1f} MB)")

    pubdate = view.get("pubdate")
    result = {
        "source": "bilibili",
        "bvid": view.get("bvid"),
        "aid": view.get("aid"),
        "cid": cid,
        "page": args.page,
        "title": view.get("title"),
        "owner": (view.get("owner") or {}).get("name"),
        "duration": view.get("duration"),
        "desc": view.get("desc") or "",
        "pubdate": (
            time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(pubdate)) if pubdate else ""
        ),
        "parts": [
            {"page": item.get("page"), "part": item.get("part"), "duration": item.get("duration")}
            for item in pages
        ],
        "audio": os.path.abspath(audio_path),
        "audio_bytes": size,
        "audio_codec": track.get("codecs"),
    }
    with open(args.result, "w", encoding="utf-8") as handle:
        json.dump(result, handle, ensure_ascii=False, indent=2)
    log("meta written: " + args.result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
