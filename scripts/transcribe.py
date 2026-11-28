import argparse
import json
import subprocess
import sys
import numpy as np
from faster_whisper import WhisperModel


def decode_audio_ffmpeg(audio_path: str, start: float | None, end: float | None) -> np.ndarray:
    cmd = ["ffmpeg", "-nostdin", "-threads", "0"]
    if start is not None and start > 0:
        cmd.extend(["-ss", str(start)])
    if end is not None and end > 0 and (start is None or end > start):
        cmd.extend(["-to", str(end)])
    cmd.extend(
        [
            "-i",
            audio_path,
            "-f",
            "f32le",
            "-ac",
            "1",
            "-acodec",
            "pcm_f32le",
            "-ar",
            "16000",
            "-",
        ]
    )
    pcm_bytes = subprocess.check_output(cmd, stderr=subprocess.PIPE)
    return np.frombuffer(pcm_bytes, dtype=np.float32)


def main() -> None:
    parser = argparse.ArgumentParser(description="Local Whisper ASR for Clipper Machine")
    parser.add_argument("audio_path", help="Path to audio/video file")
    parser.add_argument("--model", default="base", help="Whisper model size (tiny, base, small, medium)")
    parser.add_argument("--language", default="", help="Optional ISO language code (e.g. ru, en)")
    parser.add_argument("--start", type=float, default=None, help="Clip start time in seconds")
    parser.add_argument("--end", type=float, default=None, help="Clip end time in seconds")
    args = parser.parse_args()

    offset = float(args.start) if args.start and args.start > 0 else 0.0
    audio = decode_audio_ffmpeg(args.audio_path, args.start, args.end)
    model = WhisperModel(args.model, device="auto", compute_type="int8")
    lang = args.language.strip() or None

    segments_iter, info = model.transcribe(
        audio,
        language=lang,
        word_timestamps=True,
        vad_filter=True,
    )

    segments = []
    for seg in segments_iter:
        words = []
        if seg.words:
            for w in seg.words:
                words.append(
                    {
                        "word": w.word.strip(),
                        "start": round(float(w.start) + offset, 3),
                        "end": round(float(w.end) + offset, 3),
                    }
                )
        text = seg.text.strip()
        if not text:
            continue
        segments.append(
            {
                "start": round(float(seg.start) + offset, 3),
                "end": round(float(seg.end) + offset, 3),
                "text": text,
                "words": words,
            }
        )

    print(
        json.dumps(
            {
                "language": info.language,
                "duration": round(float(info.duration), 3),
                "segments": segments,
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
