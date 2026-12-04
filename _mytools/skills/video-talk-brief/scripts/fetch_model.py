#!/usr/bin/env python3
"""Download a Whisper repository from Hugging Face for local transcription.

huggingface_hub's own downloader stalls behind some networks (the Xet transfer
path leaves zero-byte .incomplete files); streaming the plain
`/resolve/main/<file>` URLs with requests and resuming by byte range works.

Only the files Whisper needs to load and run are fetched: the tokenizer and
preprocessor JSONs plus one weight file (safetensors preferred).

Usage:
    python fetch_model.py --repo openai/whisper-small --dir DIR --result out.json
    python fetch_model.py --repo openai/whisper-small --dir DIR --mirror https://hf-mirror.com
"""
from __future__ import annotations

import argparse
import json
import os
import struct
import sys
import time

import requests

SMALL_FILES = [
    "config.json",
    "generation_config.json",
    "preprocessor_config.json",
    "tokenizer.json",
    "tokenizer_config.json",
    "vocab.json",
    "merges.txt",
    "normalizer.json",
    "added_tokens.json",
    "special_tokens_map.json",
]
WEIGHTS = ["model.safetensors", "pytorch_model.bin"]


def log(message: str) -> None:
    print(message, file=sys.stderr, flush=True)


def download(url: str, dest: str, retries: int = 3) -> int:
    part = dest + ".part"
    for attempt in range(1, retries + 1):
        offset = os.path.getsize(part) if os.path.exists(part) else 0
        headers = {"User-Agent": "video-talk-brief/1.0"}
        if offset:
            headers["Range"] = f"bytes={offset}-"
        try:
            with requests.get(url, headers=headers, stream=True, timeout=60) as response:
                if response.status_code == 416:
                    os.replace(part, dest)
                    return os.path.getsize(dest)
                response.raise_for_status()
                if offset and response.status_code != 206:
                    offset = 0
                total = offset + int(response.headers.get("Content-Length") or 0)
                mode = "ab" if offset else "wb"
                done = offset
                with open(part, mode) as handle:
                    for chunk in response.iter_content(chunk_size=1 << 20):
                        if not chunk:
                            continue
                        handle.write(chunk)
                        done += len(chunk)
                        if total and done % (8 << 20) < (1 << 20):
                            log(f"  {os.path.basename(dest)} {done / 1048576:.0f}/{total / 1048576:.0f} MB")
            os.replace(part, dest)
            return os.path.getsize(dest)
        except Exception as error:  # noqa: BLE001 - retry any transport failure
            log(f"  attempt {attempt}/{retries} failed: {error}")
            if attempt == retries:
                raise
            time.sleep(2 * attempt)
    raise SystemExit(f"download failed: {url}")


def verify_safetensors(path: str) -> str:
    with open(path, "rb") as handle:
        header_size = struct.unpack("<Q", handle.read(8))[0]
        if not 0 < header_size < 100_000_000:
            return f"suspicious header length {header_size}"
        try:
            json.loads(handle.read(header_size))
        except json.JSONDecodeError as error:
            return f"header is not JSON: {error}"
    return "ok"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", required=True)
    parser.add_argument("--dir", required=True)
    parser.add_argument("--result", required=True)
    parser.add_argument("--mirror", default="", help="e.g. https://hf-mirror.com")
    args = parser.parse_args()

    endpoint = (args.mirror or "https://huggingface.co").rstrip("/")
    os.makedirs(args.dir, exist_ok=True)
    log(f"repo {args.repo} -> {args.dir} (endpoint {endpoint})")

    import huggingface_hub

    if args.mirror:
        os.environ["HF_ENDPOINT"] = endpoint
    try:
        remote = set(huggingface_hub.list_repo_files(args.repo))
    except Exception as error:  # noqa: BLE001 - fall back to the known file list
        log(f"cannot list repo files ({error}); using the known Whisper file list")
        remote = set(SMALL_FILES + WEIGHTS)

    wanted = [name for name in SMALL_FILES if name in remote]
    weight = next((name for name in WEIGHTS if name in remote), "")
    if not weight:
        raise SystemExit(f"no weight file in {args.repo}")
    wanted.append(weight)

    files = []
    total = 0
    for name in wanted:
        dest = os.path.join(args.dir, name)
        url = f"{endpoint}/{args.repo}/resolve/main/{name}"
        if os.path.exists(dest) and os.path.getsize(dest) > 0:
            if name != weight or verify_safetensors(dest) == "ok" or not name.endswith(".safetensors"):
                log(f"cached {name}")
                files.append({"file": name, "bytes": os.path.getsize(dest), "state": "cached"})
                total += os.path.getsize(dest)
                continue
            log(f"{name} is incomplete, re-downloading")
            os.remove(dest)
        log(f"downloading {name}")
        size = download(url, dest)
        if name.endswith(".safetensors"):
            state = verify_safetensors(dest)
            if state != "ok":
                raise SystemExit(f"{dest} failed verification: {state}")
        else:
            state = "ok"
        files.append({"file": name, "bytes": size, "state": state})
        total += size

    payload = {
        "repo": args.repo,
        "dir": os.path.abspath(args.dir),
        "weight": weight,
        "files": files,
        "total_bytes": total,
    }
    with open(args.result, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
    log(f"model ready: {args.dir} ({total / 1048576:.0f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
