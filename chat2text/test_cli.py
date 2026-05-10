"""
快速命令行测试：对 test.jpg 运行完整流水线并打印结果。
用法: python test_cli.py [image_path]
"""
import sys
import json
from dotenv import load_dotenv
load_dotenv()

image_path = sys.argv[1] if len(sys.argv) > 1 else "test.jpg"

print(f"=== 读取图片: {image_path} ===")
with open(image_path, "rb") as f:
    image_bytes = f.read()
print(f"图片大小: {len(image_bytes)//1024} KB")

# ── 步骤 1：检测聊天区域 ──
print("\n=== 步骤1：检测聊天区域 ===")
from llm_client import detect_chat_area, transcribe_slice
try:
    crop = detect_chat_area(image_bytes)
    print(f"检测结果: {json.dumps(crop, ensure_ascii=False)}")
except Exception as e:
    print(f"检测失败: {e}")
    import traceback; traceback.print_exc()
    crop = None

# ── 步骤 2：切片 ──
print("\n=== 步骤2：图片切片 ===")
from image_processor import process_image
try:
    slices = list(process_image(image_bytes, crop=crop))
    print(f"切片数量: {len(slices)}")
    for s in slices:
        print(f"  切片 {s['slice_index']+1}/{s['total_slices']}  (base64长度: {len(s['image_base64'])})")
except Exception as e:
    print(f"切片失败: {e}")
    import traceback; traceback.print_exc()
    sys.exit(1)

# ── 步骤 3：逐片转录（只转第1片，节省时间）──
print("\n=== 步骤3：转录第1片 ===")
try:
    msgs = transcribe_slice(
        image_base64=slices[0]["image_base64"],
        slice_index=0,
        total_slices=len(slices),
    )
    print(f"提取到 {len(msgs)} 条消息:")
    for m in msgs:
        print(f"  {m['role']}: {m['content'][:80]}")
except Exception as e:
    print(f"转录失败: {e}")
    import traceback; traceback.print_exc()

# ── 如果只有1片，直接完成 ──
if len(slices) > 1:
    print(f"\n（剩余 {len(slices)-1} 片未转录，完整测试请跑 full_test.py）")
