import os
import io
import json
import re
import base64
from openai import OpenAI
from PIL import Image


# ──────────────────────────────────────────────────────────────────────────────
# 公共工具
# ──────────────────────────────────────────────────────────────────────────────

def get_client() -> OpenAI:
    return OpenAI(
        api_key=os.environ.get("API_KEY", ""),
        base_url=os.environ.get("BASE_URL", "https://api.openai.com/v1"),
    )


def _extract_json_array(raw: str) -> list[dict]:
    """从 LLM 返回文本中提取 JSON 数组，兼容 markdown 代码块。"""
    text = raw.strip()
    code_block = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text)
    if code_block:
        text = code_block.group(1).strip()
    try:
        result = json.loads(text)
        if isinstance(result, list):
            return result
    except json.JSONDecodeError:
        pass
    bracket = re.search(r"\[[\s\S]*\]", text)
    if bracket:
        try:
            result = json.loads(bracket.group(0))
            if isinstance(result, list):
                return result
        except json.JSONDecodeError:
            pass
    return []


def _extract_json_object(raw: str) -> dict | None:
    """从 LLM 返回文本中提取第一个 JSON 对象。"""
    text = raw.strip()
    code_block = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text)
    if code_block:
        text = code_block.group(1).strip()
    bracket = re.search(r"\{[\s\S]*?\}", text)
    if bracket:
        try:
            return json.loads(bracket.group(0))
        except json.JSONDecodeError:
            pass
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return None


# ──────────────────────────────────────────────────────────────────────────────
# 第一步：检测聊天区域坐标
# ──────────────────────────────────────────────────────────────────────────────

_DETECT_SYSTEM = """你是一个界面分析助手，专门识别聊天截图中的对话消息区域。

你会收到一张截图，可能来自手机聊天应用（微信、QQ、WhatsApp 等）或桌面聊天软件（微信 PC 版、企业微信、飞书等）。

请定位"聊天消息列表"的精确边界，即仅包含对话气泡的主要内容区域。

必须排除以下部分：
- 手机状态栏（顶部的时间、电量、网络信号图标）
- 聊天窗口标题栏（联系人名字、返回按钮、更多按钮等导航元素）
- 底部输入框区域（文字输入框、表情按钮、发送按钮等）
- 底部手势导航条 / Home 指示器
- 桌面端侧边联系人列表或会话列表
- 桌面任务栏、系统菜单栏、窗口标题栏
- 任何系统悬浮窗或应用内悬浮气泡

以图片尺寸的比例（0.0 ~ 1.0）输出 JSON，left/top 为左上角，right/bottom 为右下角：
{"top": 0.12, "left": 0.0, "bottom": 0.88, "right": 1.0}

只输出 JSON，不要任何其他文字。"""


def detect_chat_area(image_bytes: bytes) -> dict | None:
    """
    向 LLM 发送缩略图，识别聊天消息列表的坐标范围。

    返回 {"top": float, "left": float, "bottom": float, "right": float}（比例值），
    或 None（检测失败，调用方应使用完整图片）。
    """
    client = get_client()
    model  = os.environ.get("MODEL_NAME", "gpt-4o")

    # 构建 512px 缩略图（detail=low 只消耗 85 tokens）
    img = Image.open(io.BytesIO(image_bytes))
    if img.mode != "RGB":
        img = img.convert("RGB")
    w, h   = img.size
    scale  = min(512 / w, 512 / h, 1.0)
    if scale < 1.0:
        img = img.resize((int(w * scale), int(h * scale)), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=80)
    thumb_b64 = base64.b64encode(buf.getvalue()).decode("utf-8")

    resp = client.chat.completions.create(
        model=model,
        messages=[
            {"role": "system", "content": _DETECT_SYSTEM},
            {"role": "user", "content": [
                {"type": "text", "text": "请分析并输出这张截图中聊天消息区域的坐标。"},
                {"type": "image_url", "image_url": {
                    "url": f"data:image/jpeg;base64,{thumb_b64}",
                    "detail": "low",
                }},
            ]},
        ],
        max_tokens=150,
        temperature=0,
    )

    raw  = (resp.choices[0].message.content or "").strip()
    crop = _extract_json_object(raw)
    if crop is None:
        return None

    keys = {"top", "left", "bottom", "right"}
    if not keys.issubset(crop):
        return None

    try:
        crop = {k: float(crop[k]) for k in keys}
    except (TypeError, ValueError):
        return None

    # 有效性校验
    if not all(0.0 <= crop[k] <= 1.0 for k in keys):
        return None
    if crop["right"] <= crop["left"] or crop["bottom"] <= crop["top"]:
        return None
    # 面积下限：至少占图片 15%，否则视为检测异常
    area = (crop["right"] - crop["left"]) * (crop["bottom"] - crop["top"])
    if area < 0.15:
        return None

    return crop


# ──────────────────────────────────────────────────────────────────────────────
# 第二步：逐片转录聊天内容
# ──────────────────────────────────────────────────────────────────────────────

_TRANSCRIBE_SYSTEM = """你是一个聊天记录转录助手，专门从聊天截图切片中提取对话内容。

【发言人识别】
- 右侧气泡 → "我"（截图持有者）
- 左侧气泡 → "对方"

【内容处理】
- 文字消息：原样提取（保留文字中的 emoji）
- 图片消息        → [图片]
- 表情包 / 贴图   → [表情包]
- 红包            → [红包]
- 语音消息        → [语音]
- 视频消息        → [视频]
- 文件 / 链接卡片 → [文件]
- 名片 / 小程序   → [卡片]

【忽略以下内容】
- 所有时间戳（"下午 3:45"、"昨天"、"2024/1/1" 等）
- 昵称 / 头像
- 系统通知（"以下为新消息"、"对方正在输入…" 等）
- 任何界面 UI 元素

【输出格式】
仅输出纯 JSON 数组，禁止输出任何其他文字：
[{"role": "我", "content": "消息内容"}, {"role": "对方", "content": "消息内容"}]

若切片中无有效消息，输出 []。"""


def transcribe_slice(
    image_base64: str,
    slice_index: int,
    total_slices: int,
    last_messages: list[dict] | None = None,
) -> list[dict]:
    """
    调用 LLM 转录单个图片切片。

    last_messages: 上一切片（或上一张图末尾）的消息，用于去重提示。
    返回: [{"role": "我"|"对方", "content": str}, ...]
    """
    client = get_client()
    model  = os.environ.get("MODEL_NAME", "gpt-4o")

    position = f"第 {slice_index + 1} / {total_slices} 张切片"
    if slice_index == 0:
        position += "（顶部）"
    elif slice_index == total_slices - 1:
        position += "（底部）"

    user_text = f"请转录这张聊天截图切片（{position}）。"

    if last_messages:
        ctx = "\n".join(f'{m["role"]}: {m["content"]}' for m in last_messages[-3:])
        user_text += (
            f"\n\n【前序内容末尾（仅供去重参考）】\n{ctx}"
            "\n\n若本切片开头出现与上述相同的消息，请跳过。"
        )

    resp = get_client().chat.completions.create(
        model=model,
        messages=[
            {"role": "system", "content": _TRANSCRIBE_SYSTEM},
            {"role": "user", "content": [
                {"type": "text", "text": user_text},
                {"type": "image_url", "image_url": {
                    "url": f"data:image/jpeg;base64,{image_base64}",
                    "detail": "high",
                }},
            ]},
        ],
        max_tokens=4096,
        temperature=0,
    )

    raw      = resp.choices[0].message.content or ""
    messages = _extract_json_array(raw)

    return [
        m for m in messages
        if isinstance(m, dict)
        and m.get("role") in ("我", "对方")
        and isinstance(m.get("content"), str)
        and m["content"].strip()
    ]
