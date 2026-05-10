import json
import os
import sys
import traceback
from datetime import datetime

from dotenv import load_dotenv
from flask import Flask, Response, render_template, request, stream_with_context

load_dotenv()

from image_processor import process_image
from llm_client import detect_chat_area, transcribe_slice

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 500 * 1024 * 1024  # 500 MB


def log(msg: str) -> None:
    """打印带时间戳的调试日志到 stderr。"""
    ts = datetime.now().strftime("%H:%M:%S.%f")[:-3]
    print(f"[{ts}] {msg}", file=sys.stderr, flush=True)


def sse(data: dict) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/convert", methods=["POST"])
def convert():
    files  = request.files.getlist("images")
    images = []
    for f in files:
        if not f.filename:
            continue
        data = f.read()
        if data:
            images.append({"filename": f.filename, "data": data, "size": len(data)})

    if not images:
        return {"error": "未收到图片文件"}, 400

    def generate():
        total_images = len(images)
        log(f"批量任务开始，共 {total_images} 张图片")
        yield sse({"type": "batch_start", "total_images": total_images})

        all_messages: list[dict] = []
        cross_last: list[dict] | None = None  # 跨图去重上下文

        for img_idx, img_info in enumerate(images):
            filename    = img_info["filename"]
            image_bytes = img_info["data"]
            log(f"[{img_idx+1}/{total_images}] 开始处理: {filename}  ({img_info['size']//1024} KB)")
            yield sse({"type": "image_start", "image_index": img_idx,
                       "filename": filename, "total_images": total_images})

            # ── 检测聊天区域 ──────────────────────────────────────────
            log(f"[{img_idx+1}] 检测聊天区域…")
            yield sse({"type": "detecting", "image_index": img_idx})
            crop = None
            try:
                crop = detect_chat_area(image_bytes)
                log(f"[{img_idx+1}] 检测结果: {crop}")
            except Exception as exc:
                log(f"[{img_idx+1}] 检测失败（降级为全图）: {exc}")
                traceback.print_exc(file=sys.stderr)
            yield sse({"type": "detected", "image_index": img_idx, "crop": crop})

            # ── 切片 ──────────────────────────────────────────────────
            try:
                slices = list(process_image(image_bytes, crop=crop))
            except Exception as exc:
                log(f"[{img_idx+1}] 图片处理失败: {exc}")
                traceback.print_exc(file=sys.stderr)
                yield sse({"type": "image_error", "image_index": img_idx, "message": str(exc)})
                continue

            total_slices = len(slices)
            log(f"[{img_idx+1}] 切片完成，共 {total_slices} 片")
            yield sse({"type": "start", "image_index": img_idx, "total_slices": total_slices})

            last_messages = cross_last

            for slice_data in slices:
                idx = slice_data["slice_index"]
                log(f"[{img_idx+1}] 转录切片 {idx+1}/{total_slices}…")
                yield sse({"type": "progress", "image_index": img_idx,
                           "current": idx + 1, "total": total_slices})

                try:
                    messages = transcribe_slice(
                        image_base64=slice_data["image_base64"],
                        slice_index=idx,
                        total_slices=total_slices,
                        last_messages=last_messages,
                    )
                    log(f"[{img_idx+1}] 切片 {idx+1} 提取到 {len(messages)} 条消息")
                except Exception as exc:
                    log(f"[{img_idx+1}] 切片 {idx+1} 转录失败: {exc}")
                    traceback.print_exc(file=sys.stderr)
                    yield sse({"type": "slice_error", "image_index": img_idx,
                               "slice": idx + 1, "message": str(exc)})
                    continue

                if messages:
                    all_messages.extend(messages)
                    last_messages = messages
                    yield sse({"type": "messages", "image_index": img_idx,
                               "messages": messages})

            cross_last = last_messages
            log(f"[{img_idx+1}] 图片处理完成，累计消息: {len(all_messages)}")
            yield sse({"type": "image_done", "image_index": img_idx})

        log(f"全部完成，共 {len(all_messages)} 条消息")
        yield sse({"type": "done", "total_messages": len(all_messages)})

    return Response(
        stream_with_context(generate()),
        mimetype="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


if __name__ == "__main__":
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", 5000))
    print(f"启动服务：http://{host}:{port}")
    app.run(host=host, port=port, debug=False)
