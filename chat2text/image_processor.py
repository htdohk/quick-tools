import io
import base64
import os
from PIL import Image
from typing import Iterator


def process_image(
    image_bytes: bytes,
    crop: dict | None = None,
    target_width: int | None = None,
    slice_height: int | None = None,
    overlap: int | None = None,
) -> Iterator[dict]:
    """
    将聊天截图缩放、可选裁剪后切分为若干切片。

    crop: {"top": float, "left": float, "bottom": float, "right": float}
          值为相对于原图尺寸的比例 [0, 1]，由 detect_chat_area() 提供。

    每次 yield:
      slice_index   : int
      total_slices  : int
      image_base64  : str  (JPEG base64)
      is_last       : bool
    """
    target_width = target_width or int(os.environ.get("TARGET_WIDTH", 768))
    slice_height = slice_height or int(os.environ.get("SLICE_HEIGHT", 1000))
    overlap      = overlap      or int(os.environ.get("OVERLAP", 100))

    img = Image.open(io.BytesIO(image_bytes))
    if img.mode != "RGB":
        img = img.convert("RGB")

    orig_w, orig_h = img.size
    scale = target_width / orig_w
    new_h = int(orig_h * scale)
    img = img.resize((target_width, new_h), Image.LANCZOS)

    # 按比例裁剪聊天区域（坐标基于缩放后的尺寸）
    if crop:
        left   = max(0,            int(crop["left"]   * target_width))
        right  = min(target_width, int(crop["right"]  * target_width))
        top    = max(0,     int(crop["top"]    * new_h))
        bottom = min(new_h, int(crop["bottom"] * new_h))
        if right > left and bottom > top:
            img = img.crop((left, top, right, bottom))

    img_w, img_h = img.size

    # 构建切片区间（含重叠）
    slices: list[tuple[int, int]] = []
    start = 0
    while start < img_h:
        end = min(start + slice_height, img_h)
        slices.append((start, end))
        if end >= img_h:
            break
        start = end - overlap

    total = len(slices)
    for idx, (y0, y1) in enumerate(slices):
        s = img.crop((0, y0, img_w, y1))
        buf = io.BytesIO()
        s.save(buf, format="JPEG", quality=85)
        yield {
            "slice_index":  idx,
            "total_slices": total,
            "image_base64": base64.b64encode(buf.getvalue()).decode("utf-8"),
            "is_last":      idx == total - 1,
        }
