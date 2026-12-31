import io
import subprocess
from decimal import Decimal
from threading import Timer

from PIL import Image


WIDTH, HEIGHT = 160, 90
COLUMNS, ROWS = 10, 10
INTERVAL = 2


def timestamp(milliseconds: int) -> str:
    seconds, millis = divmod(milliseconds, 1000)
    minutes, seconds = divmod(seconds, 60)
    hours, minutes = divmod(minutes, 60)
    return f"{hours:02}:{minutes:02}:{seconds:02}.{millis:03}"


def write_sprites(frames, duration_ms: int, upload) -> int:
    cues = ["WEBVTT\n\n"]
    frame_bytes = WIDTH * HEIGHT * 3
    count = 0
    while True:
        pixels = frames.read(frame_bytes)
        if not pixels:
            break
        if len(pixels) != frame_bytes:
            raise ValueError("Incomplete preview frame")
        sheet, cell = divmod(count, COLUMNS * ROWS)
        if not cell:
            image = Image.new("RGB", (WIDTH * COLUMNS, HEIGHT * ROWS))
            filename = f"sprite_{sheet:04}.webp"
        row, column = divmod(cell, COLUMNS)
        left, top = column * WIDTH, row * HEIGHT
        image.paste(Image.frombytes("RGB", (WIDTH, HEIGHT), pixels), (left, top))
        start = count * INTERVAL * 1000
        end = min(duration_ms, start + INTERVAL * 1000)
        if end > start:
            cues.append(f"{timestamp(start)} --> {timestamp(end)}\n{filename}#xywh={left},{top},{WIDTH},{HEIGHT}\n\n")
        count += 1
        if cell == COLUMNS * ROWS - 1 or not frames.peek(1):
            output = io.BytesIO()
            image.save(output, format="WEBP", quality=72)
            upload(filename, output.getvalue(), "image/webp")
    if not count or count * INTERVAL * 1000 < duration_ms - 1000:
        raise ValueError("Incomplete preview timeline")
    upload("thumbnails.vtt", "".join(cues).encode(), "text/vtt")
    return count


def generate_sprites(source: str, upload, *, playlist=False) -> int:
    options = ["-protocol_whitelist", "file,https,tls,tcp", "-allowed_extensions", "ts,m4s,mp4"] if playlist else ["-protocol_whitelist", "https,tls,tcp"]
    duration = subprocess.check_output([
        "ffprobe", "-v", "error", *options, "-show_entries", "format=duration", "-of", "csv=p=0", source,
    ], stderr=subprocess.DEVNULL, timeout=120)
    duration_ms = int(Decimal(duration.decode().strip()) * 1000)
    filters = (f"fps=1/{INTERVAL}:round=up,scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=decrease,"
               f"pad={WIDTH}:{HEIGHT}:(ow-iw)/2:(oh-ih)/2")
    with subprocess.Popen([
        "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-threads", "2", *options, "-i", source,
        "-map", "0:v:0", "-vf", filters, "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1",
    ], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as process:
        deadline = Timer(7200, process.kill)
        deadline.start()
        try:
            count = write_sprites(process.stdout, duration_ms, upload)
            if process.wait(timeout=30):
                raise ValueError("Preview decoding failed")
            return count
        finally:
            deadline.cancel()
            if process.poll() is None:
                process.kill()