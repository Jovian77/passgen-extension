"""生成扩展所需的盾牌图标（16/32/48/128 PNG）。"""
from PIL import Image, ImageDraw
import os

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")
os.makedirs(OUT, exist_ok=True)


def draw_icon(size: int) -> Image.Image:
    S = size * 8  # 超采样后缩小，边缘更平滑
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # 圆角方形底 + 蓝色渐变
    margin = int(S * 0.04)
    radius = int(S * 0.22)
    d.rounded_rectangle([margin, margin, S - margin, S - margin], radius=radius, fill=(37, 99, 235, 255))
    # 顶部高光渐变条
    for y in range(margin, S - margin):
        t = (y - margin) / max(1, (S - 2 * margin))
        alpha = int(70 * (1 - t))
        if alpha > 0:
            d.line([(margin + 4, y), (S - margin - 4, y)], fill=(147, 197, 253, alpha))

    # 盾牌（白色）
    cx = S / 2
    top = S * 0.20
    bottom = S * 0.82
    half = S * 0.24
    pts = [
        (cx, top),
        (cx + half, top + S * 0.07),
        (cx + half, top + S * 0.26),
        (cx + half * 0.86, top + S * 0.42),
        (cx + half * 0.45, bottom - S * 0.06),
        (cx, bottom),
        (cx - half * 0.45, bottom - S * 0.06),
        (cx - half * 0.86, top + S * 0.42),
        (cx - half, top + S * 0.26),
        (cx - half, top + S * 0.07),
    ]
    d.polygon(pts, fill=(255, 255, 255, 255))

    # 盾牌内部：绿色对勾
    lw = max(2, int(S * 0.055))
    check = [(cx - S * 0.10, S * 0.50), (cx - S * 0.02, S * 0.58), (cx + S * 0.12, S * 0.42)]
    d.line(check, fill=(22, 163, 74, 255), width=lw, joint="curve")
    for x, y in check:
        r = lw // 2
        d.ellipse([x - r, y - r, x + r, y + r], fill=(22, 163, 74, 255))

    return img.resize((size, size), Image.LANCZOS)


for s in (16, 32, 48, 128):
    p = os.path.join(OUT, f"icon{s}.png")
    draw_icon(s).save(p)
    print("wrote", p)
