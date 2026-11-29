import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import html
import json
import math
import os
import re
import subprocess
import sys
import urllib.request
import numpy as np


SENSITIVITY_CONFIG = {
    "low": {"z_thresh": 2.6, "heat_thresh": 0.72, "min_score": 60, "max_results": 8},
    "medium": {"z_thresh": 1.8, "heat_thresh": 0.52, "min_score": 42, "max_results": 12},
    "high": {"z_thresh": 1.2, "heat_thresh": 0.35, "min_score": 28, "max_results": 18},
}

HYPE_PATTERNS = re.compile(
    r"(kekw|lulw?|omegalul|pog(?:gers)?|monka[sw]?|ez|wtf|omg|clip\s*(?:it|that)|"
    r"хаха+|ахах+|ору+|жесть|пиздец|ого|вау|шок|угар|лол|imba|gg|!{2,}|\?{2,})",
    re.IGNORECASE,
)


def emit_progress(pct: int, stage: str) -> None:
    print(f"PROGRESS:{pct}:{stage}", file=sys.stderr, flush=True)


def extract_twitch_vod_id(url: str) -> str | None:
    m = re.search(r"twitch\.tv/videos/(\d+)", url, re.IGNORECASE)
    return m.group(1) if m else None


def is_youtube_url(url: str) -> bool:
    return bool(re.search(r"(youtube\.com|youtu\.be)", url, re.IGNORECASE))


TWITCH_GQL_URL = "https://gql.twitch.tv/gql"
TWITCH_HEADERS = {
    "Client-ID": "kimne78kx3ncx6brgo4mv6wki5h1ko",
    "Content-Type": "application/json",
}
TWITCH_CHAT_HASH = "b70a3591ff0f4e0313d126c6a1502d79a1c02baebb288227c582044aa76adf6a"


def fetch_twitch_vod_duration(vod_id: str) -> float:
    """Fast GQL query for VOD lengthSeconds (<0.3s even for 10h streams)."""
    payload = json.dumps(
        {"query": f'query {{ video(id: "{vod_id}") {{ lengthSeconds }} }}'}
    ).encode("utf-8")
    req = urllib.request.Request(
        TWITCH_GQL_URL, data=payload, headers=TWITCH_HEADERS, method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        length_sec = (((data or {}).get("data") or {}).get("video") or {}).get("lengthSeconds")
        return float(length_sec or 0.0)
    except Exception:
        return 0.0


def _fetch_chat_batch(vod_id: str, offsets: list[int], max_window_sec: float) -> list[dict]:
    batch_payload = [
        {
            "operationName": "VideoCommentsByOffsetOrCursor",
            "variables": {"videoID": vod_id, "contentOffsetSeconds": int(off)},
            "extensions": {
                "persistedQuery": {"version": 1, "sha256Hash": TWITCH_CHAT_HASH}
            },
        }
        for off in offsets
    ]
    req = urllib.request.Request(
        TWITCH_GQL_URL,
        data=json.dumps(batch_payload).encode("utf-8"),
        headers=TWITCH_HEADERS,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            raw_list = json.loads(resp.read().decode("utf-8"))
    except Exception:
        return []

    if not isinstance(raw_list, list):
        return []

    samples: list[dict] = []
    for req_off, item in zip(offsets, raw_list):
        video_obj = (((item or {}).get("data") or {}).get("video")) or {}
        comments = video_obj.get("comments") or {}
        edges = comments.get("edges") or []
        if not edges:
            continue

        valid_offsets: list[float] = []
        texts: list[str] = []
        hype_hits = 0
        funny_hits = 0

        for edge in edges:
            if not edge:
                continue
            node = edge.get("node") or {}
            off_val = node.get("contentOffsetSeconds")
            if off_val is None:
                continue
            f_off = float(off_val)
            if f_off < req_off - 5 or f_off > req_off + max_window_sec:
                continue
            frags = (node.get("message") or {}).get("fragments") or []
            txt = "".join((f or {}).get("text", "") for f in frags).strip()
            if not txt:
                continue
            valid_offsets.append(f_off)
            if len(texts) < 4:
                texts.append(txt)
            if HYPE_PATTERNS.search(txt) or (len(txt) >= 4 and txt.isupper()):
                hype_hits += 1
            if re.search(r"kekw|lul|omegalul|хаха|ахах|ору|лол|угар|😂|🤣", txt, re.I):
                funny_hits += 1

        if len(valid_offsets) >= 4:
            span = max(1.5, max(valid_offsets) - min(valid_offsets))
            rate = len(valid_offsets) / span
            samples.append(
                {
                    "center": float(np.median(valid_offsets)),
                    "count": len(valid_offsets),
                    "span": span,
                    "rate": rate,
                    "hype": hype_hits,
                    "funny": funny_hits,
                    "texts": texts,
                }
            )
    return samples


def analyze_twitch_vod_batched(vod_id: str, duration: float, cfg: dict) -> list[dict]:
    """Sample chat velocity across the ENTIRE VOD (works on 10m to 12h streams in ~4s)."""
    eff_dur = duration if duration > 60 else 3600.0
    target_points = 420
    step = max(8.0, eff_dur / target_points)
    all_offsets = [int(round(i * step)) for i in range(int(eff_dur // step) + 1) if i * step < eff_dur]
    if not all_offsets:
        all_offsets = [0]

    batch_size = 35
    batches = [all_offsets[i : i + batch_size] for i in range(0, len(all_offsets), batch_size)]
    max_window = max(30.0, step * 1.5)

    samples: list[dict] = []
    done_batches = 0
    total_batches = max(1, len(batches))

    with ThreadPoolExecutor(max_workers=4) as pool:
        futs = [pool.submit(_fetch_chat_batch, vod_id, b, max_window) for b in batches]
        for fut in as_completed(futs):
            done_batches += 1
            samples.extend(fut.result())
            pct = 25 + int((done_batches / total_batches) * 40)
            emit_progress(min(65, pct), "chat")

    if len(samples) < 4:
        return []

    samples.sort(key=lambda s: s["center"])
    rates = np.array([s["rate"] for s in samples], dtype=np.float64)
    med_rate = float(np.median(rates))
    mad = float(np.median(np.abs(rates - med_rate))) * 1.4826
    std_rate = float(np.std(rates)) or 1.0
    scale = max(0.35, mad if mad > 0.15 else std_rate)

    # Fine-grained refinement pass around top rough peaks on long VODs
    if step > 20.0:
        scored_idx = sorted(
            range(len(samples)),
            key=lambda i: (samples[i]["rate"] - med_rate) / scale
            + (samples[i]["hype"] / max(1, samples[i]["count"])) * 1.3,
            reverse=True,
        )[:20]
        refine_offsets: list[int] = []
        half = max(8, int(step * 0.35))
        for idx in scored_idx:
            c = int(samples[idx]["center"])
            for delta in (-half * 2, -half, half, half * 2):
                cand_off = c + delta
                if 0 <= cand_off < eff_dur:
                    refine_offsets.append(cand_off)
        refine_offsets = sorted(set(refine_offsets))
        if refine_offsets:
            emit_progress(72, "chat")
            ref_batches = [
                refine_offsets[i : i + batch_size]
                for i in range(0, len(refine_offsets), batch_size)
            ]
            with ThreadPoolExecutor(max_workers=4) as pool:
                for res in pool.map(lambda b: _fetch_chat_batch(vod_id, b, 35.0), ref_batches):
                    samples.extend(res)
            samples.sort(key=lambda s: s["center"])

    candidates: list[dict] = []
    for s in samples:
        z = (s["rate"] - med_rate) / scale
        hype_ratio = s["hype"] / max(1.0, float(s["count"]))
        combined_z = z + hype_ratio * 1.3
        if combined_z >= cfg["z_thresh"] and s["count"] >= 6:
            t_center = s["center"]
            score = min(100, max(30, int(round(45 + combined_z * 11))))
            mult = round(s["rate"] / max(0.25, med_rate), 1)
            cat = "funny" if s["funny"] >= max(2, int(s["count"] * 0.15)) else "hype"
            reason = f"Активность чата {s['rate']:.1f} сообщ./с (x{mult} к среднему)"
            if s["hype"] > 0:
                reason += f", хайп-реакций: {s['hype']}"
            # Subtract 15s before chat spike so clip captures the action that triggered chat
            candidates.append(
                {
                    "startTime": max(0.0, t_center - 15.0),
                    "endTime": min(eff_dur, t_center + 15.0),
                    "score": score,
                    "category": cat,
                    "title": "Смешной момент (Чат)" if cat == "funny" else "Хайп-момент (Чат)",
                    "reason": reason,
                    "sourceSignal": "chat",
                }
            )
    return candidates


def parse_vtt_time(ts: str) -> float:
    parts = ts.strip().replace(",", ".").split(":")
    if len(parts) == 3:
        return float(parts[0]) * 3600 + float(parts[1]) * 60 + float(parts[2])
    if len(parts) == 2:
        return float(parts[0]) * 60 + float(parts[1])
    return 0.0


def run_cmd_safe(cmd: list[str], timeout_sec: int) -> tuple[int, str, str]:
    """Run external CLI without inherited stdin; kill full Windows process tree on timeout."""
    proc = subprocess.Popen(
        cmd,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    try:
        out, err = proc.communicate(timeout=timeout_sec)
        return proc.returncode or 0, out or "", err or ""
    except subprocess.TimeoutExpired:
        if os.name == "nt" and proc.pid:
            subprocess.run(
                ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        else:
            proc.kill()
        try:
            proc.communicate(timeout=3)
        except Exception:
            pass
        return -1, "", "timeout"


def parse_vtt_text(vtt_content: str) -> list[dict]:
    cues: list[dict] = []
    lines = vtt_content.splitlines()

    i = 0
    while i < len(lines):
        line = lines[i].strip()
        if "-->" in line:
            times = line.split("-->")
            start = parse_vtt_time(times[0])
            end = parse_vtt_time(times[1].split()[0])
            i += 1
            text_lines = []
            while i < len(lines) and lines[i].strip():
                clean = html.unescape(re.sub(r"<[^>]+>", "", lines[i].strip()))
                clean = re.sub(r"(?:>>|\[\s*__\s*\])", "", clean).strip()
                if clean:
                    text_lines.append(clean)
                i += 1
            text = " ".join(text_lines).strip()
            if text and (not cues or cues[-1]["text"] != text):
                cues.append({"start": start, "end": end, "text": text})
        else:
            i += 1
    return cues


def _pick_youtube_vtt_url(meta: dict) -> str | None:
    orig_lang = str(meta.get("language") or "").split("-")[0].lower()
    pref_langs = [l for l in [orig_lang, "ru", "en", "uk"] if l]

    for field in ("subtitles", "automatic_captions"):
        tracks_map = meta.get(field) or {}
        if not isinstance(tracks_map, dict):
            continue
        # Match exact or prefix (e.g. en-orig, en-US, ru)
        ordered_keys: list[str] = []
        for pl in pref_langs:
            for k in tracks_map.keys():
                kl = k.lower()
                if (kl == pl or kl.startswith(f"{pl}-")) and k not in ordered_keys:
                    ordered_keys.append(k)
        for k in ordered_keys:
            fmts = tracks_map.get(k) or []
            if not isinstance(fmts, list):
                continue
            for f in fmts:
                if isinstance(f, dict) and f.get("ext") == "vtt" and f.get("url"):
                    return str(f["url"])
    return None


def analyze_youtube(url: str, _workdir: str, cfg: dict) -> tuple[float, list[dict]]:
    emit_progress(15, "metadata")
    # Strip &t=... / &list=... query noise so single video metadata resolves cleanly
    rc, stdout, _ = run_cmd_safe(
        [
            "yt-dlp",
            "--skip-download",
            "--dump-json",
            "--no-playlist",
            "--no-warnings",
            "--socket-timeout",
            "10",
            "--extractor-args",
            "youtube:skip=dash,hls",
            url,
        ],
        timeout_sec=25,
    )
    duration = 0.0
    heatmap: list[dict] = []
    meta: dict = {}
    if rc == 0 and stdout.strip():
        try:
            meta = json.loads(stdout.splitlines()[0])
            duration = float(meta.get("duration") or 0.0)
            heatmap = meta.get("heatmap") or []
        except Exception:
            pass

    emit_progress(40, "heatmap_subs")
    candidates: list[dict] = []

    # Fetch VTT directly from URL inside dump-json (0.3s instead of a 2nd 45s yt-dlp call!)
    cues: list[dict] = []
    vtt_url = _pick_youtube_vtt_url(meta)
    if vtt_url:
        try:
            req = urllib.request.Request(
                vtt_url,
                headers={"User-Agent": "Mozilla/5.0"},
            )
            with urllib.request.urlopen(req, timeout=8) as resp:
                vtt_body = resp.read().decode("utf-8", errors="ignore")
            cues = parse_vtt_text(vtt_body)
        except Exception:
            cues = []

    emit_progress(65, "heatmap_subs")

    if heatmap:
        for h in heatmap:
            val = float(h.get("value") or 0.0)
            if val >= cfg["heat_thresh"]:
                st = float(h.get("start_time") or 0.0)
                en = float(h.get("end_time") or st + 15.0)
                # On long streams (2h-32h), 1 heatmap bin can be 2-20 min wide; clamp to ~35s around midpoint
                if en - st > 45.0:
                    mid = (st + en) / 2.0
                    clip_st = max(0.0, mid - 15.0)
                    clip_en = min(duration or mid + 20.0, mid + 20.0)
                else:
                    clip_st = max(0.0, st - 4.0)
                    clip_en = min(duration or en + 12.0, en + 10.0)
                score = min(100, max(35, int(round(val * 100))))
                candidates.append(
                    {
                        "startTime": clip_st,
                        "endTime": clip_en,
                        "score": score,
                        "category": "peak",
                        "title": "Пик пересмотров YouTube",
                        "reason": f"Most Replayed ({int(round(val * 100))}%)",
                        "sourceSignal": "heatmap",
                    }
                )

    if cues:
        for c in cues:
            txt = c["text"]
            if HYPE_PATTERNS.search(txt) or re.search(
                r"\[laughter\]|\[applause\]|\[music\]|!", txt, re.I
            ):
                st = c["start"]
                en = c["end"]
                candidates.append(
                    {
                        "startTime": max(0.0, st - 5.0),
                        "endTime": min(duration or en + 15.0, en + 15.0),
                        "score": 68,
                        "category": "reaction",
                        "title": txt[:42] + ("..." if len(txt) > 42 else ""),
                        "reason": f"Эмоция в речи: «{txt[:55]}»",
                        "sourceSignal": "transcript",
                    }
                )

    return duration, candidates


def analyze_audio_rms(audio_path: str, cfg: dict) -> tuple[float, list[dict]]:
    emit_progress(65, "audio_peaks")
    cmd = [
        "ffmpeg",
        "-nostdin",
        "-threads",
        "0",
        "-i",
        audio_path,
        "-f",
        "f32le",
        "-ac",
        "1",
        "-acodec",
        "pcm_f32le",
        "-ar",
        "8000",
        "-",
    ]
    pcm = subprocess.check_output(cmd, stderr=subprocess.DEVNULL)
    samples = np.frombuffer(pcm, dtype=np.float32)
    if len(samples) == 0:
        return 0.0, []

    sr = 8000
    duration = len(samples) / sr
    win_sec = 2.0
    win_samples = int(win_sec * sr)
    num_wins = max(1, len(samples) // win_samples)

    rms = np.zeros(num_wins, dtype=np.float64)
    for i in range(num_wins):
        chunk = samples[i * win_samples : (i + 1) * win_samples]
        rms[i] = float(np.sqrt(np.mean(chunk * chunk)))

    mean_r = float(np.mean(rms))
    std_r = float(np.std(rms)) or 1e-6
    z_scores = (rms - mean_r) / std_r

    candidates: list[dict] = []
    for i in range(num_wins):
        z = float(z_scores[i])
        if z >= cfg["z_thresh"]:
            t = i * win_sec
            score = min(100, max(35, int(round(45 + z * 15))))
            candidates.append(
                {
                    "startTime": max(0.0, t - 6.0),
                    "endTime": min(duration, t + 14.0),
                    "score": score,
                    "category": "peak",
                    "title": "Пик громкости / реакции",
                    "reason": f"Аудио-всплеск (+{z:.1f}σ от среднего уровня)",
                    "sourceSignal": "audio",
                }
            )
    return duration, candidates


def merge_nearby_moments(
    candidates: list[dict], duration: float, cfg: dict, gap_sec: float = 10.0, max_len: float = 60.0
) -> list[dict]:
    if not candidates:
        return []

    sorted_c = sorted(candidates, key=lambda x: x["startTime"])
    merged: list[dict] = [dict(sorted_c[0])]

    eff_gap = 25.0 if duration > 7200 else gap_sec
    for cur in sorted_c[1:]:
        prev = merged[-1]
        if cur["startTime"] <= prev["endTime"] + eff_gap and (cur["endTime"] - prev["startTime"]) <= max_len:
            prev["endTime"] = max(prev["endTime"], cur["endTime"])
            prev["score"] = min(100, max(prev["score"], cur["score"]) + 5)
            if cur["reason"] not in prev["reason"]:
                prev["reason"] = f"{prev['reason']} + {cur['reason']}"
            if cur["score"] > prev["score"]:
                prev["category"] = cur["category"]
        else:
            merged.append(dict(cur))

    # Enforce minimum 12s clip length and filter by sensitivity min_score
    filtered: list[dict] = []
    for m in merged:
        if m["score"] < cfg["min_score"]:
            continue
        if m["endTime"] - m["startTime"] < 12.0:
            m["endTime"] = min(duration or m["startTime"] + 15.0, m["startTime"] + 15.0)
        m["startTime"] = round(float(m["startTime"]), 2)
        m["endTime"] = round(float(m["endTime"]), 2)
        filtered.append(m)

    bonus_slots = min(28, int(duration // 2400) * 3) if duration > 3600 else 0
    max_res = cfg["max_results"] + bonus_slots
    filtered.sort(key=lambda x: (-x["score"], x["startTime"]))
    top = filtered[:max_res]
    return top


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Find highlight moments from YouTube/Twitch/file")
    parser.add_argument("--url", default="", help="YouTube or Twitch VOD URL")
    parser.add_argument("--file", default="", help="Optional local media file path")
    parser.add_argument("--sensitivity", default="medium", choices=["low", "medium", "high"])
    parser.add_argument("--workdir", default=".", help="Temp working directory")
    args = parser.parse_args()

    os.makedirs(args.workdir, exist_ok=True)
    cfg = SENSITIVITY_CONFIG[args.sensitivity]

    duration = 0.0
    candidates: list[dict] = []

    if args.file and os.path.exists(args.file):
        emit_progress(20, "audio_peaks")
        duration, candidates = analyze_audio_rms(args.file, cfg)
    elif args.url:
        vod_id = extract_twitch_vod_id(args.url)
        if vod_id:
            emit_progress(15, "metadata")
            duration = fetch_twitch_vod_duration(vod_id)
            if duration <= 0:
                rc, meta_out, _ = run_cmd_safe(
                    [
                        "yt-dlp",
                        "--skip-download",
                        "--dump-json",
                        "--no-playlist",
                        "--socket-timeout",
                        "10",
                        args.url,
                    ],
                    timeout_sec=25,
                )
                if rc == 0 and meta_out.strip():
                    try:
                        duration = float(json.loads(meta_out.splitlines()[0]).get("duration") or 0.0)
                    except Exception:
                        pass
            emit_progress(25, "chat")
            candidates = analyze_twitch_vod_batched(vod_id, duration, cfg)
        elif is_youtube_url(args.url):
            duration, candidates = analyze_youtube(args.url, args.workdir, cfg)

        # Tier 2 fallback: audio-only download if text/chat gave no strong moments (only for <= 90m videos)
        if not candidates and (duration <= 0 or duration <= 5400):
            emit_progress(50, "audio_fallback")
            audio_out = os.path.join(args.workdir, "fallback_audio.mp3")
            dl_rc, _, _ = run_cmd_safe(
                [
                    "yt-dlp",
                    "--no-playlist",
                    "-f",
                    "ba[ext=m4a]/ba/b",
                    "-x",
                    "--audio-format",
                    "mp3",
                    "-o",
                    audio_out,
                    args.url,
                ],
                timeout_sec=120,
            )
            if dl_rc == 0 and os.path.exists(audio_out):
                duration, candidates = analyze_audio_rms(audio_out, cfg)

    emit_progress(85, "scoring")
    moments = merge_nearby_moments(candidates, duration, cfg)
    emit_progress(100, "done")

    print(
        json.dumps(
            {
                "duration": round(duration, 2),
                "sensitivity": args.sensitivity,
                "highlights": moments,
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
