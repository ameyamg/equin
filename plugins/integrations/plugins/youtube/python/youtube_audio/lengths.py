"""Read how long YouTube videos are, without downloading or playing them.

The runPython contract: ONE JSON document on stdin, ONE on stdout, anything
else (progress, warnings) on stderr.

    stdin   {"videoIds": ["…"], "bunPath": "…"}
    stdout  {"lengths": [{"videoId", "kind": "length", "sec"}
                        | {"videoId", "kind": "none", "reason"}
                        | {"videoId", "kind": "retry", "reason"}…],
             "ytDlpVersion"}

Every id asked gets exactly one answer, in the order asked.

- First a flat search for the id itself (`ytsearch3:"<id>"`): one results
  page, no video page opened — the cheap request YouTube's search already
  serves for Find a new video. The results page lists the video with its
  length in ~9 cases out of 10.
- An id the search did not list (or listed with no length) is read from its
  own page (yt-dlp's extraction, nothing downloaded). Watch pages are what
  YouTube rate-limits, so they are only the fallback.
- `none`: YouTube itself says the video has no length to give — it is
  unavailable (removed, private, blocked: an error yt-dlp expects, worded by
  YouTube's page) or a live stream. `reason` says which.
- `retry`: no length now, but one may come — a premiere not started yet, a
  page with no length and no reason, an error yt-dlp did not expect for this
  one video. Asked again later; one odd video never stops the others.
- Anything that is about YouTube rather than the video fails the whole run
  (exit 1): a network error, a bot check ("Sign in to confirm you're not a
  bot"), a session YouTube asks to "try again later" (it says so per video
  while it rate-limits). Recording those as answers would mark videos that
  have a length as having none.
"""

import contextlib
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor

import yt_dlp

from youtube_audio._common import StderrLogger, log

VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
MAX_IDS = 50
# Requests in flight: each thread has its own YoutubeDL (it is not thread-safe).
IN_FLIGHT = 4
# What YouTube says when it refuses this session rather than the video — a bot
# check, a rate limit. yt-dlp raises them as "expected" errors like a removed
# video's, so they are told apart by their words.
REFUSED_SESSION = re.compile(
    r"not a bot|confirm you.re not|captcha|try again later|rate.limit",
    re.IGNORECASE,
)


NETWORK_ERRORS = (
    yt_dlp.networking.exceptions.TransportError,
    yt_dlp.networking.exceptions.HTTPError,
)


class YouTubeRefused(Exception):
    """YouTube answered for the whole run, not for one video (a bot check)."""


def options(bun_path: str, flat: bool) -> dict:
    opts = {
        "skip_download": True,
        "js_runtimes": {"bun": {"path": bun_path}},
        # No ~/.cache/yt-dlp: the machine's data dirs are declared, and this is not one.
        "cachedir": False,
        "logger": StderrLogger(),
        "noprogress": True,
    }
    if flat:
        opts["extract_flat"] = "in_playlist"
    return opts


def searched_length(ydl: yt_dlp.YoutubeDL, video_id: str) -> float | None:
    """The id's length as a results page lists it; None when it is not listed with one."""
    info = ydl.extract_info(f'ytsearch3:"{video_id}"', download=False)
    for entry in info.get("entries") or []:
        if entry.get("id") == video_id and (entry.get("duration") or 0) > 0:
            return float(entry["duration"])
    return None


def page_answer(ydl: yt_dlp.YoutubeDL, video_id: str) -> dict:
    """The id's answer from its own page."""
    try:
        info = ydl.extract_info(
            f"https://www.youtube.com/watch?v={video_id}",
            download=False,
            process=False,
        )
    except yt_dlp.utils.DownloadError as err:
        cause = err.exc_info[1] if err.exc_info else None
        message = str(err)
        reason = message.removeprefix("ERROR: ")
        if REFUSED_SESSION.search(message):
            raise YouTubeRefused(message) from err
        # A network failure is about the connection, not the video.
        if isinstance(cause, NETWORK_ERRORS) or isinstance(
            getattr(cause, "orig_msg", None), NETWORK_ERRORS
        ):
            raise
        # An extractor error YouTube's page itself explains ("Video
        # unavailable", "Private video", "This video has been removed…") is
        # about the video, for good.
        if isinstance(cause, yt_dlp.utils.ExtractorError) and cause.expected:
            return {"kind": "none", "reason": reason}
        # Anything else yt-dlp did not expect for this one video: ask again
        # later, without holding up the others.
        return {"kind": "retry", "reason": reason}
    duration = info.get("duration")
    if duration is not None and duration > 0:
        return {"kind": "length", "sec": float(duration)}
    live_status = info.get("live_status")
    if info.get("is_live") or live_status == "is_live":
        return {"kind": "none", "reason": "a live stream"}
    if live_status == "is_upcoming":
        return {"kind": "retry", "reason": "a premiere or live event not started yet"}
    return {"kind": "retry", "reason": "YouTube's page gave no length and no reason"}


def main() -> None:
    request = json.load(sys.stdin)
    video_ids: list[str] = request["videoIds"]
    bun_path: str = request["bunPath"]
    if not 1 <= len(video_ids) <= MAX_IDS:
        raise ValueError(f"between 1 and {MAX_IDS} ids, got {len(video_ids)}")
    for video_id in video_ids:
        if not VIDEO_ID.fullmatch(video_id):
            raise ValueError(f"not a YouTube video id: {video_id!r}")

    def answer(video_id: str) -> dict:
        with yt_dlp.YoutubeDL(options(bun_path, flat=True)) as ydl:
            sec = searched_length(ydl, video_id)
        if sec is not None:
            return {"videoId": video_id, "kind": "length", "sec": sec}
        log(f"{video_id}: not listed by search, reading its page")
        with yt_dlp.YoutubeDL(options(bun_path, flat=False)) as ydl:
            return {"videoId": video_id, **page_answer(ydl, video_id)}

    # Belt and braces: whatever yt-dlp prints must not reach our stdout.
    with contextlib.redirect_stdout(sys.stderr):
        with ThreadPoolExecutor(max_workers=IN_FLIGHT) as pool:
            # map re-raises the first failure: one failed id fails the run.
            lengths = list(pool.map(answer, video_ids))

    json.dump(
        {"lengths": lengths, "ytDlpVersion": yt_dlp.version.__version__},
        sys.stdout,
    )


if __name__ == "__main__":
    main()
