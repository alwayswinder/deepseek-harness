#!/usr/bin/env python3
"""Transcribe a local media file with a local Whisper model.

Decoding is done with PyAV, so any container/audio codec the bundled ffmpeg
libraries know works: m4a (Bilibili DASH), webm/opus (YouTube), mp4, mp3, wav.

Outputs, next to --out:
    <prefix>.txt           one line per segment, "[mm:ss] text"
    <prefix>.srt           standard subtitles
    <prefix>.segments.json raw segments plus the repeated-run report

Whisper occasionally loops on silence, music, or a slide change and emits the
same line dozens of times. find_repeat_runs() flags those stretches so the
summary can ignore them instead of treating them as content.

Usage:
    python transcribe.py audio.m4a --model-dir DIR --out DIR/transcript \
        --result DIR/result.json [--language auto|en|zh] [--keep-wav]
"""
from __future__ import annotations

import argparse
import collections
import difflib
import json
import os
import sys
import time
import wave

import numpy as np

SAMPLE_RATE = 16000


def log(message: str) -> None:
    print(message, file=sys.stderr, flush=True)


def decode_media(path: str) -> np.ndarray:
    import av

    container = av.open(path)
    streams = [stream for stream in container.streams if stream.type == "audio"]
    if not streams:
        raise SystemExit(f"no audio stream in {path}")
    resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
    blocks = []
    for frame in container.decode(streams[0]):
        for out in resampler.resample(frame):
            blocks.append(out.to_ndarray())
    for out in resampler.resample(None):
        blocks.append(out.to_ndarray())
    if not blocks:
        raise SystemExit(f"decoded no audio samples from {path}")
    audio = np.concatenate([block.reshape(-1) for block in blocks])
    return audio.astype(np.float32) / 32768.0


def write_wav(path: str, audio: np.ndarray) -> None:
    pcm = np.clip(audio * 32767.0, -32768, 32767).astype(np.int16)
    with wave.open(path, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(SAMPLE_RATE)
        handle.writeframes(pcm.tobytes())


def format_srt_time(seconds: float) -> str:
    milliseconds = int(round(seconds * 1000))
    hours, rest = divmod(milliseconds, 3_600_000)
    minutes, rest = divmod(rest, 60_000)
    secs, ms = divmod(rest, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{ms:03d}"


def format_clock(seconds: float) -> str:
    total = int(seconds)
    return f"{total // 60:02d}:{total % 60:02d}"


def load_pipeline(model_dir: str, device: str):
    import torch
    from transformers import pipeline

    kwargs = {"model": model_dir, "device": device}
    if device != "cpu":
        kwargs["dtype"] = torch.float16
    try:
        return pipeline("automatic-speech-recognition", **kwargs)
    except TypeError:
        # transformers before 5.x spells it torch_dtype.
        if "dtype" in kwargs:
            kwargs["torch_dtype"] = kwargs.pop("dtype")
        return pipeline("automatic-speech-recognition", **kwargs)


def is_noise_text(text: str) -> bool:
    """True when one word dominates, the fingerprint of 'Thank you.' on applause."""
    words = [word.lower().strip(".,!?;:") for word in text.split()]
    if len(words) < 4:
        return False
    word, count = collections.Counter(words).most_common(1)[0]
    return count >= 3 and count / len(words) >= 0.4


def transcribe_chunked(pipe, audio, generate_kwargs, window_seconds: float = 30.0) -> list[dict]:
    """Decode fixed 30 s windows independently.

    Long-form chunking inside the pipeline merges windows whenever a window
    ends without a timestamp; one burst of applause then swallows the next
    twenty minutes into a single segment. Independent windows keep every start
    time honest at the cost of cutting a sentence at a window boundary.
    """
    window = int(window_seconds * SAMPLE_RATE)
    chunks: list[dict] = []
    for offset in range(0, len(audio), window):
        block = audio[offset : offset + window]
        if len(block) < SAMPLE_RATE:
            continue
        result = pipe(block, return_timestamps=True, generate_kwargs=generate_kwargs)
        base = offset / SAMPLE_RATE
        block_seconds = len(block) / SAMPLE_RATE
        spans = result.get("chunks") or [
            {"timestamp": (0.0, block_seconds), "text": result.get("text") or ""}
        ]
        previous_text = None
        for span in spans:
            start, end = span.get("timestamp") or (0.0, 0.0)
            text = (span.get("text") or "").strip()
            if not text:
                continue
            start = float(start or 0.0)
            end = float(end or (start + 1.0))
            # A loop inside one window keeps advancing its own timestamps past
            # the window end; clamp so the next window's content stays clean.
            start = min(max(start, 0.0), block_seconds)
            end = min(max(end, start + 0.5), block_seconds)
            if previous_text is not None and text == previous_text and len(text.split()) <= 6:
                continue
            previous_text = text
            chunks.append({"start": base + start, "end": base + max(end, start + 0.5), "text": text})
    return chunks


def find_repeat_runs(
    chunks: list[dict],
    threshold: float = 0.8,
    min_run: int = 3,
    min_chars: int = 6,
    machine_gun: bool = True,
) -> list[bool]:
    """Flag segments that belong to a Whisper loop.

    Two loop signatures: the same line repeated (identical or near-identical
    neighbouring text, common over applause and music), and the machine-gun
    pattern where the model emits one short sentence per second for a stretch
    of a slide change or silence.
    """
    texts = [chunk["text"] for chunk in chunks]
    suspect = [False] * len(chunks)
    for index in range(1, len(chunks)):
        previous, current = texts[index - 1], texts[index]
        if len(previous) < min_chars or len(current) < min_chars:
            continue
        window = min(len(previous), len(current), 200)
        ratio = difflib.SequenceMatcher(None, previous[:window], current[:window]).ratio()
        if ratio >= threshold:
            suspect[index] = True
    # Fixed 30 s windows already carry honest timestamps, so the per-second
    # burst test only applies to the pipeline's long-form chunking.
    if machine_gun:
        for index, chunk in enumerate(chunks):
            span = chunk["end"] - chunk["start"]
            if 0 < span <= 2.5 and 0 < len(chunk["text"]) < 120:
                suspect[index] = True
    return suspect


def group_runs(suspect: list[bool], min_run: int) -> list[list[int]]:
    runs = []
    index = 0
    while index < len(suspect):
        if not suspect[index]:
            index += 1
            continue
        start = index
        while index < len(suspect) and suspect[index]:
            index += 1
        if index - start >= min_run:
            runs.append([max(start - 1, 0), index - 1])
    return runs


def find_noise_runs(chunks: list[dict], max_words: int = 6, min_run: int = 3) -> list[bool]:
    """Flag stretches of very short segments: applause and off-screen chatter.

    Whisper answers a burst of clapping with a stream of two-word segments
    ("Thank you."). Three or more consecutive short segments is that pattern,
    not a talk with three short sentences in a row.
    """
    noise = [False] * len(chunks)
    index = 0
    while index < len(chunks):
        if len(chunks[index]["text"].split()) > max_words:
            index += 1
            continue
        end = index
        while end < len(chunks) and len(chunks[end]["text"].split()) <= max_words:
            end += 1
        if end - index >= min_run:
            for offset in range(index, end):
                noise[offset] = True
        index = end
    return noise


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("media", help="audio or video file")
    parser.add_argument("--model-dir", required=True)
    parser.add_argument("--out", required=True, help="output prefix (no extension)")
    parser.add_argument("--result", required=True)
    parser.add_argument("--language", default="auto", help="auto, en, zh, ja, ...")
    parser.add_argument("--keep-wav", action="store_true")
    parser.add_argument(
        "--mode",
        choices=["chunked", "pipeline"],
        default="chunked",
        help="chunked decodes fixed 30 s windows (reliable timestamps); "
        "pipeline uses transformers long-form chunking (faster, merges windows)",
    )
    args = parser.parse_args()

    import torch

    device = "cuda:0" if torch.cuda.is_available() else "cpu"
    log(f"device: {device}")
    started = time.time()

    audio = decode_media(args.media)
    duration = len(audio) / SAMPLE_RATE
    log(f"decoded {duration:.1f}s of audio")

    out_dir = os.path.dirname(os.path.abspath(args.out))
    os.makedirs(out_dir, exist_ok=True)
    if args.keep_wav:
        wav_path = args.out + ".wav"
        write_wav(wav_path, audio)
        log(f"wav written: {wav_path}")

    log(f"loading model from {args.model_dir}")
    pipe = load_pipeline(args.model_dir, device)

    generate_kwargs: dict = {
        "condition_on_prev_tokens": False,
        "no_repeat_ngram_size": 4,
    }
    if args.language and args.language != "auto":
        generate_kwargs["language"] = args.language

    log("transcribing (this scales with audio length)")
    inference_started = time.time()
    if args.mode == "chunked":
        chunks = transcribe_chunked(pipe, audio, generate_kwargs)
    else:
        result = pipe(
            audio,
            chunk_length_s=30,
            stride_length_s=5,
            generate_kwargs=generate_kwargs,
            return_timestamps=True,
        )
        chunks = [
            {
                "start": float(chunk["timestamp"][0] or 0.0),
                "end": float(chunk["timestamp"][1] or 0.0),
                "text": (chunk.get("text") or "").strip(),
            }
            for chunk in (result.get("chunks") or [])
        ]
    inference_elapsed = time.time() - inference_started
    log(f"transcription done in {inference_elapsed:.1f}s")

    texts = [chunk["text"] for chunk in chunks]
    suspect = find_repeat_runs(chunks, machine_gun=(args.mode == "pipeline"))
    runs = group_runs(suspect, min_run=3)
    noise = [flag or is_noise_text(text) for flag, text in zip(find_noise_runs(chunks), texts)]
    long_chunks = [
        {
            "index": index,
            "start": format_clock(chunk["start"]),
            "end": format_clock(chunk["end"]),
            "seconds": round(chunk["end"] - chunk["start"], 1),
            "characters": len(chunk["text"]),
        }
        for index, chunk in enumerate(chunks)
        if chunk["end"] - chunk["start"] > 120
    ]

    with open(args.out + ".srt", "w", encoding="utf-8") as handle:
        for number, chunk in enumerate(chunks, 1):
            handle.write(
                f"{number}\n{format_srt_time(chunk['start'])} --> "
                f"{format_srt_time(chunk['end'])}\n{chunk['text']}\n\n"
            )

    with open(args.out + ".txt", "w", encoding="utf-8") as handle:
        index = 0
        while index < len(chunks):
            if not noise[index]:
                chunk = chunks[index]
                handle.write(f"[{format_clock(chunk['start'])}] {chunk['text']}\n")
                index += 1
                continue
            start = index
            while index < len(chunks) and noise[index]:
                index += 1
            handle.write(
                f"[{format_clock(chunks[start]['start'])}-{format_clock(chunks[index - 1]['end'])}] "
                f"（{index - start} 段掌声/静音，转写已跳过）\n"
            )

    segments_payload = {
        "duration": round(duration, 2),
        "mode": args.mode,
        "chunks": chunks,
        "suspect": suspect,
        "noise": noise,
        "long_chunks": long_chunks,
        "repeat_runs": [
            {
                "chunks": run,
                "start": format_clock(chunks[run[0]]["start"]),
                "end": format_clock(chunks[run[1]]["end"]),
                "sample": chunks[run[0]]["text"][:120],
            }
            for run in runs
        ],
    }
    with open(args.out + ".segments.json", "w", encoding="utf-8") as handle:
        json.dump(segments_payload, handle, ensure_ascii=False, indent=2)

    characters = sum(len(text) for text in texts)
    payload = {
        "media": os.path.abspath(args.media),
        "duration": round(duration, 2),
        "device": device,
        "language": args.language,
        "model_dir": args.model_dir,
        "elapsed": round(time.time() - started, 1),
        "inference_elapsed": round(inference_elapsed, 1),
        "segments": len(chunks),
        "characters": characters,
        "mode": args.mode,
        "txt": os.path.abspath(args.out + ".txt"),
        "srt": os.path.abspath(args.out + ".srt"),
        "segments_json": os.path.abspath(args.out + ".segments.json"),
        "noise_segments": sum(1 for flag in noise if flag),
        "long_chunks": long_chunks,
        "repeat_runs": segments_payload["repeat_runs"],
    }
    with open(args.result, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
    log(f"transcript written: {args.out}.txt")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
