"""Shrink one image from stdin to a JPEG on stdout. Arguments are fixed integers."""
import sys
from io import BytesIO

from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 24_000_000


def fail():
    sys.exit(2)


def main():
    if len(sys.argv) != 3:
        fail()
    edge = int(sys.argv[1])
    max_bytes = int(sys.argv[2])
    if edge < 1 or edge > 4096 or max_bytes < 1024 or max_bytes > 2_000_000:
        fail()
    raw = sys.stdin.buffer.read()
    if not raw or len(raw) > 12 * 1024 * 1024:
        fail()
    try:
        image = ImageOps.exif_transpose(Image.open(BytesIO(raw)))
        image.load()
        if image.width * image.height > Image.MAX_IMAGE_PIXELS:
            fail()
        image = image.convert("RGB")
    except Exception:
        fail()
    image.thumbnail((edge, edge), Image.Resampling.LANCZOS)
    blob = b""
    for _ in range(5):
        quality = 80
        while quality >= 40:
            buf = BytesIO()
            image.save(buf, format="JPEG", quality=quality, optimize=True)
            blob = buf.getvalue()
            if len(blob) <= max_bytes:
                sys.stdout.buffer.write(blob)
                return
            quality -= 10
        image = image.resize(
            (max(1, int(image.width * 0.7)), max(1, int(image.height * 0.7))),
            Image.Resampling.LANCZOS,
        )
    fail()


if __name__ == "__main__":
    main()
