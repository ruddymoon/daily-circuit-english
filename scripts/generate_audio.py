#!/usr/bin/env python3
"""Generate studio-quality 20s male (Andrew) & female (Ava) MP3 audio for all episodes in episodes.json."""

import asyncio
import hashlib
import json
import pathlib
import sys
import edge_tts

ROOT = pathlib.Path(__file__).resolve().parent.parent
EPISODES_FILE = ROOT / "episodes.json"
AUDIO_DIR = ROOT / "audio"

VOICE_CONFIG = {
    "Alex": {
        "primary": "en-US-AndrewMultilingualNeural",
        "fallback": "en-US-BrianNeural",
        "rate": "+2%",
        "pitch": "+0Hz",
    },
    "Jamie": {
        "primary": "en-US-AvaMultilingualNeural",
        "fallback": "en-US-EmmaNeural",
        "rate": "+3%",
        "pitch": "+1Hz",
    },
}


def text_hash(voice: str, rate: str, pitch: str, text: str) -> str:
    payload = f"{voice}|{rate}|{pitch}|{text}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()[:16]


async def synth_to_file(text: str, speaker: str, out_path: pathlib.Path, cache_meta: dict, cache_key: str) -> None:
    cfg = VOICE_CONFIG.get(speaker, VOICE_CONFIG["Alex"])
    expected_hash = text_hash(cfg["primary"], cfg["rate"], cfg["pitch"], text)

    if out_path.exists() and out_path.stat().st_size > 1024 and cache_meta.get(cache_key) == expected_hash:
        return

    out_path.parent.mkdir(parents=True, exist_ok=True)
    last_err = None
    voices_to_try = [cfg["primary"], cfg["fallback"]]

    for voice in voices_to_try:
        for attempt in range(3):
            try:
                communicate = edge_tts.Communicate(
                    text=text,
                    voice=voice,
                    rate=cfg["rate"],
                    pitch=cfg["pitch"],
                )
                await communicate.save(str(out_path))
                if out_path.exists() and out_path.stat().st_size > 512:
                    cache_meta[cache_key] = text_hash(voice, cfg["rate"], cfg["pitch"], text)
                    return
            except Exception as exc:
                last_err = exc
                await asyncio.sleep(1.5 * (attempt + 1))

    raise RuntimeError(f"Failed to synthesize {out_path.name}: {last_err}")


async def process_episode(ep: dict, sem: asyncio.Semaphore) -> None:
    ep_id = ep["id"]
    ep_dir = AUDIO_DIR / ep_id
    ep_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = ep_dir / "manifest.json"

    old_hashes = {}
    if manifest_path.exists():
        try:
            old_hashes = json.loads(manifest_path.read_text(encoding="utf-8")).get("hashes", {})
        except Exception:
            old_hashes = {}

    new_hashes = dict(old_hashes)

    async def bounded(text: str, speaker: str, path: pathlib.Path, key: str):
        async with sem:
            await synth_to_file(text, speaker, path, new_hashes, key)

    tasks = []
    line_paths = []
    for idx, line in enumerate(ep.get("script", [])):
        fname = f"line_{idx:02d}.mp3"
        rel = f"audio/{ep_id}/{fname}"
        line_paths.append(rel)
        tasks.append(bounded(line["en"], line.get("speaker", "Alex"), ep_dir / fname, fname))

    vocab_map = {}
    for idx, v in enumerate(ep.get("vocab", [])):
        fname = f"vocab_{idx:02d}.mp3"
        rel = f"audio/{ep_id}/{fname}"
        vocab_map[v["term"].lower()] = rel
        tasks.append(bounded(v["term"], "Jamie", ep_dir / fname, fname))

    drill_path = ""
    sample_answer = ep.get("writingDrill", {}).get("sampleAnswer", "").strip()
    if sample_answer:
        fname = "drill_answer.mp3"
        drill_path = f"audio/{ep_id}/{fname}"
        tasks.append(bounded(sample_answer, "Alex", ep_dir / fname, fname))

    await asyncio.gather(*tasks)

    manifest = {
        "episodeId": ep_id,
        "engine": "edge-tts",
        "voices": {
            "Alex": VOICE_CONFIG["Alex"]["primary"],
            "Jamie": VOICE_CONFIG["Jamie"]["primary"],
        },
        "lines": line_paths,
        "vocab": vocab_map,
        "drillAnswer": drill_path,
        "hashes": new_hashes,
    }
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[OK] {ep_id}: {len(line_paths)} lines, {len(vocab_map)} vocab clips ready.")


async def main() -> None:
    data = json.loads(EPISODES_FILE.read_text(encoding="utf-8"))
    episodes = data.get("episodes", [])
    if not episodes:
        print("No episodes found.")
        return

    sem = asyncio.Semaphore(4)
    for ep in episodes:
        await process_episode(ep, sem)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)
