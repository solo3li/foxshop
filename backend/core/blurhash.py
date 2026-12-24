"""
Pure-Python BlurHash encoder using Pillow (zero extra dependencies).
Produces standard BlurHash strings natively decoded by expo-image, blurhash.js, and CSS DC previews.
"""
import math
import logging
from PIL import Image

logger = logging.getLogger(__name__)

_ALPHABET = (
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~"
)


def _encode83(value: int, length: int) -> str:
    chars = []
    for i in range(1, length + 1):
        digit = (value // (83 ** (length - i))) % 83
        chars.append(_ALPHABET[digit])
    return "".join(chars)


def _srgb_to_linear(value: int) -> float:
    v = value / 255.0
    if v <= 0.04045:
        return v / 12.92
    return ((v + 0.055) / 1.055) ** 2.4


def _linear_to_srgb(value: float) -> int:
    v = max(0.0, min(1.0, value))
    if v <= 0.0031308:
        return int(round(v * 12.92 * 255.0 + 0.5))
    return int(round((1.055 * (v ** (1.0 / 2.4)) - 0.055) * 255.0 + 0.5))


def _sign_pow(val: float, exp: float) -> float:
    return math.copysign(abs(val) ** exp, val)


def _encode_dc(r: float, g: float, b: float) -> int:
    return (_linear_to_srgb(r) << 16) + (_linear_to_srgb(g) << 8) + _linear_to_srgb(b)


def _encode_ac(r: float, g: float, b: float, max_val: float) -> int:
    quant_r = max(0, min(18, int(math.floor(_sign_pow(r / max_val, 0.5) * 9.0 + 9.5))))
    quant_g = max(0, min(18, int(math.floor(_sign_pow(g / max_val, 0.5) * 9.0 + 9.5))))
    quant_b = max(0, min(18, int(math.floor(_sign_pow(b / max_val, 0.5) * 9.0 + 9.5))))
    return quant_r * 361 + quant_g * 19 + quant_b


def encode_blurhash_from_image(img: Image.Image, components_x: int = 4, components_y: int = 3) -> str:
    """Encode a Pillow Image into a standard BlurHash string (4x3 components ~ 28 chars)."""
    thumb = img.convert("RGB")
    thumb.thumbnail((32, 32), Image.Resampling.BILINEAR)
    w, h = thumb.size
    if w == 0 or h == 0:
        return ""
    pixels = list(thumb.getdata())
    # Precompute linear RGB flat array for speed
    lin = [(_srgb_to_linear(r), _srgb_to_linear(g), _srgb_to_linear(b)) for r, g, b in pixels]

    # Precompute cosine tables
    cos_x = [[math.cos(math.pi * i * x / w) for x in range(w)] for i in range(components_x)]
    cos_y = [[math.cos(math.pi * j * y / h) for y in range(h)] for i_dummy, j in enumerate(range(components_y))]

    factors = []
    inv_wh = 1.0 / (w * h)
    for j in range(components_y):
        cy = cos_y[j]
        for i in range(components_x):
            cx = cos_x[i]
            norm = 1.0 if (i == 0 and j == 0) else 2.0
            sr = sg = sb = 0.0
            for y in range(h):
                row_off = y * w
                cy_val = cy[y]
                for x in range(w):
                    basis = norm * cx[x] * cy_val
                    lr, lg, lb = lin[row_off + x]
                    sr += basis * lr
                    sg += basis * lg
                    sb += basis * lb
            factors.append((sr * inv_wh, sg * inv_wh, sb * inv_wh))

    dc = factors[0]
    ac = factors[1:]

    out = [_encode83((components_x - 1) + (components_y - 1) * 9, 1)]
    if ac:
        actual_max = max(max(abs(c) for c in f) for f in ac)
        quant_max = max(0, min(82, int(math.floor(actual_max * 166.0 - 0.5))))
        max_val = (quant_max + 1) / 166.0
        out.append(_encode83(quant_max, 1))
    else:
        max_val = 1.0
        out.append(_encode83(0, 1))

    out.append(_encode83(_encode_dc(*dc), 4))
    for f in ac:
        out.append(_encode83(_encode_ac(f[0], f[1], f[2], max_val), 2))
    return "".join(out)


def encode_blurhash_from_field(field_file) -> str:
    """Safely open a Django ImageField/FileField and compute its BlurHash string."""
    if not field_file:
        return ""
    try:
        field_file.open("rb")
        if hasattr(field_file, "seek"):
            field_file.seek(0)
        with Image.open(field_file) as img:
            bh = encode_blurhash_from_image(img)
        if hasattr(field_file, "seek"):
            field_file.seek(0)
        return bh
    except Exception as exc:
        logger.debug("BlurHash encoding skipped: %s", exc)
        return ""
