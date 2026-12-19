"""Chart bytes are read only for authorized detail, scoring and tutor requests."""
import asyncio
import base64
import binascii
from io import BytesIO
from urllib.parse import urlsplit

from fastapi import HTTPException
from PIL import Image, ImageOps
from sqlalchemy import select
from .models.entities import WritingVisual, ExamSession
from .engines.llm_base import MediaPart

KINDS = {"auto", "bar", "line", "pie", "table", "map", "process", "mixed"}
MAX_BYTES = 5 * 1024 * 1024
PREFIX = "data:image/jpeg;base64,"


def normalize(source: str) -> str:
    try:
        prefix, data = source.split(",", 1)
        if prefix not in {"data:image/"+fmt+";base64" for fmt in ("jpeg","png","webp")}:
            raise ValueError()
        if len(data) > (MAX_BYTES + 2) // 3 * 4:
            raise ValueError()
        raw = base64.b64decode(data, validate=True)
        if len(raw) > MAX_BYTES:
            raise ValueError()
        with Image.open(BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as original:
            if original.width * original.height > 16000000 or getattr(original, "is_animated", False):
                raise ValueError()
            original.load()
            img = ImageOps.exif_transpose(original)
            img.thumbnail((2400, 2400), Image.Resampling.LANCZOS)
            white = Image.new("RGB", img.size, "white")
            rgba = img.convert("RGBA")
            white.paste(rgba, mask=rgba.getchannel("A"))
            buf = BytesIO()
            white.save(buf, "JPEG", quality=94, subsampling=0)
            if buf.tell() > MAX_BYTES:
                raise ValueError()
            return PREFIX + base64.b64encode(buf.getvalue()).decode("ascii")
    except (ValueError, OSError, SyntaxError, OverflowError, Image.DecompressionBombError, binascii.Error) as exc:
        raise HTTPException(422, "Ảnh không hợp lệ. Chọn ảnh tĩnh PNG, JPEG hoặc WebP tối đa 5 MB và 16 triệu điểm ảnh.") from exc


async def save_visual(db, test, sources, kind, url):
    if url:
        try:
            parsed = urlsplit(url)
            if len(url) > 512 or parsed.scheme not in ("https","http") or not parsed.hostname:
                raise ValueError()
        except ValueError:
            raise HTTPException(422, "Cần một đường dẫn ảnh HTTP hoặc HTTPS hợp lệ.")
    if sources is not None and (len(sources) > 3 or (sources and url)):
        raise HTTPException(422, "Dùng tối đa ba ảnh hoặc một URL riêng.")
    if kind is not None and kind not in KINDS:
        raise HTTPException(422, "Dạng biểu đồ chưa được hỗ trợ.")
    old = await db.get(WritingVisual, test.visual_id) if test.visual_id else None
    previous = old.images if old else []
    if sources is None:
        sources = [] if url else previous
    kind = kind or (old.kind if old else "auto")
    if sources and test.skill != "writing":
        raise HTTPException(422, "Chỉ đề Writing mới dùng ảnh Task 1.")
    test.task1_chart_url = url or None
    if old and old.kind == kind and old.images == sources:
        return
    # Keep already-normalized bytes unchanged through edits and reordering.
    images = [s if s in previous else await asyncio.to_thread(normalize, s) for s in sources]
    test.visual_id = None
    if images or kind != "auto":
        row = WritingVisual(test_id=test.id, kind=kind, images=images)
        db.add(row)
        await db.flush()
        test.visual_id = row.id
    if old:
        snapshots = await db.scalars(select(ExamSession.writing_snapshot).where(ExamSession.test_id == test.id))
        if not any(not snap or snap.get("visual_id") == old.id for snap in snapshots):
            await db.delete(old)


def snapshot(test):
    return dict(visual_id=test.visual_id, task1_chart_url=test.task1_chart_url,
                task1_prompt=test.task1_prompt, task2_prompt=test.task2_prompt)


async def visual_fields(db, test, session=None):
    saved = (session.writing_snapshot if session else None) or snapshot(test)
    key = saved.get("visual_id")
    row = await db.get(WritingVisual, key) if key else None
    if key and (not row or row.test_id != test.id):
        raise HTTPException(409, "Không tìm thấy bộ ảnh của phiên thi.")
    return dict(task1_charts=row.images if row else [], task1_chart_type=row.kind if row else "auto",
                **{k:v for k,v in saved.items() if k != "visual_id"})


def attachments(fields):
    return [MediaPart(base64.b64decode(src[len(PREFIX):]), "image/jpeg", f"Figure {i}")
            for i,src in enumerate(fields["task1_charts"], 1)]
