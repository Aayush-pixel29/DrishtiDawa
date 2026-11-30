import asyncio
import base64
import gc
import hashlib
import mimetypes
import re
import threading
import time
from collections import OrderedDict
from pathlib import Path
from typing import Any, Dict, List

import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from rapidocr_onnxruntime import RapidOCR

try:
    import edge_tts
except Exception:
    edge_tts = None

TTS_VOICES = {
    "en-IN": "en-IN-NeerjaExpressiveNeural",
    "hi-IN": "hi-IN-SwaraNeural",
    "mr-IN": "mr-IN-AarohiNeural",
}
TTS_FALLBACK_VOICES = {
    "en-IN": "en-IN-NeerjaNeural",
    "hi-IN": "hi-IN-SwaraNeural",
    "mr-IN": "mr-IN-AarohiNeural",
}
TTS_CACHE: "OrderedDict[str, bytes]" = OrderedDict()
TTS_CACHE_MAX = 160

PREWARM_TTS_PROMPTS: List[tuple[str, str]] = [
    ("en-IN", "Namaste! Welcome to DrishtiDawa. Tell me your name, and who you are setting this up for?"),
    ("hi-IN", "नमस्ते! दृष्टि-दवा में स्वागत है। आपका नाम क्या है और आप यह दवा किसके लिए सेट कर रहे हैं?"),
    ("mr-IN", "नमस्कार! दृष्टी-दवा मध्ये स्वागत आहे. तुमचं नाव काय आणि हे औषध कोणासाठी सेट करत आहात?"),
    ("en-IN", "Camera is open. Hold the printed back of the strip steady about 20 centimeters from the camera, it will read the tiny print automatically."),
    ("hi-IN", "कैमरा खुल गया है। दवा के पत्ते का लिखा हुआ हिस्सा बॉक्स में सीधा रखें, मैं खुद छोटे अक्षर पढ़कर बताऊँगी।"),
    ("mr-IN", "कॅमेरा चालू आहे. औषधाच्या पाकिटाची अक्षरे बॉक्समध्ये सरळ धरा, मी स्वतः वाचून सांगते."),
    ("en-IN", "How many days did the doctor prescribe this pill, 3 days, 1 week, 10 days, or 1 month?"),
    ("hi-IN", "डॉक्टर ने यह दवा कितने दिन खाने को बोली है, 3 दिन, 1 हफ्ता, 10 दिन, या 1 महीना?"),
    ("mr-IN", "डॉक्टरांनी हे औषध किती दिवस घ्यायला सांगितलं आहे, ३ दिवस, १ आठवडा, १० दिवस, की १ महिना?"),
]

app = FastAPI(title="DrishtiDawa PP-OCRv4 Vision Server (Zero-Key)")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Zero-Key PP-OCRv4 ONNX engine:
# det_limit_type="max", det_limit_side_len=920 prevents RapidOCR's default 736-min upscaling to 1312x736
# while preserving crisp tiny composition print (e.g. Ketorolac Tromethamine & vertical Zerodol-MR).
# rec_batch_num=3 + intra_op_num_threads=2 prevents ONNX CPU Arena bad_allocation OOM!
ocr_engine = RapidOCR(
    use_angle_cls=True,
    cls_thresh=0.80,
    cls_model_path=None,
    det_limit_type="max",
    det_limit_side_len=920,
    det_model_path=None,
    rec_batch_num=3,
    rec_model_path=None,
    intra_op_num_threads=2,
    inter_op_num_threads=1,
)
ocr_lock = threading.Lock()

# In-memory enrolled strips (ZERO preloaded medicine data)
enrolled_strips: List[Dict[str, Any]] = []

DOSAGE_SPLIT_RE = re.compile(r"([A-Z]{3,})(\d+(?:\.\d+)?(?:MG|MCG|ML|IU|G)\b)")


def decode_image(raw_bytes: bytes) -> np.ndarray:
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Empty image upload")
    arr = np.frombuffer(raw_bytes, np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=400, detail="Could not decode image")
    return img


def extract_clean_tokens(text: str) -> List[str]:
    upper = DOSAGE_SPLIT_RE.sub(r"\1 \2", text.upper())
    tokens: List[str] = []
    for raw_tok in re.split(r"[^A-Z0-9\-]+", upper):
        clean_tok = raw_tok.strip("-")
        if len(clean_tok) >= 3:
            tokens.append(clean_tok)
    return tokens


PHARMA_SIGNAL_RE = re.compile(
    r"(\d+\s*(?:MG|MCG|ML|IU)\b|\b(?:TABLET|TABLETS|CAPSULE|CAPSULES|DISPERSIBLE|HYDROCHLORIDE|TROMETHAMINE)\b|[A-Z]{3,}[\s\-](?:MR|DT|ESO|DSR|SP|SR|ER|XL|CR|PLUS|FORTE|\d{2,4})\b)",
    re.IGNORECASE,
)


def run_fast_multiorientation_ppocr(
    img: np.ndarray, fast_mode: bool = False, include_annotated: bool = False
) -> Dict[str, Any]:
    """
    Ultra-fast, high-accuracy PP-OCRv4 reader:
    - Downscales longest edge to 640px (fast peek) or 840px (full scan) + RapidOCR det_limit_type="max"
      so ONNX never hidden-upscales to 1312x736 (cuts inference latency from 12.6s down to ~2.7-3.5s!).
    - Primary passes: 0° + 90° CW (with use_angle_cls=True so 180°-inverted text from 270° strips is auto-flipped).
    - Conditional 270° CCW pass runs ONLY if 0° + 90° CW did not yield strong pharmaceutical evidence.
    """
    t0 = time.perf_counter()
    h, w = img.shape[:2]
    max_dim = 640 if fast_mode else 920
    max_side = max(h, w)
    if max_side > max_dim:
        scale = max_dim / max_side
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    elif not fast_mode and max_side < 840:
        scale = min(1.5, max_dim / max_side)
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)

    # Mild CLAHE on L-channel to flatten metallic foil glare without losing color contrast
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    l_ch, a_ch, b_ch = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
    l_eq = clahe.apply(l_ch)
    enhanced = cv2.cvtColor(cv2.merge([l_eq, a_ch, b_ch]), cv2.COLOR_LAB2BGR)

    rot_images: Dict[int, np.ndarray] = {0: enhanced}
    rotations = (
        [(0, enhanced)]
        if fast_mode
        else [
            (0, enhanced),
            (90, cv2.rotate(enhanced, cv2.ROTATE_90_CLOCKWISE)),
            (270, cv2.rotate(enhanced, cv2.ROTATE_90_COUNTERCLOCKWISE)),
        ]
    )

    best_boxes: List[Any] = []
    best_rot = 0
    best_score = -1.0
    all_tokens_set = set()
    all_lines: List[Dict[str, Any]] = []
    per_rot_lines: Dict[int, List[Dict[str, Any]]] = {}
    total_pharma_hits = 0
    total_high_conf = 0

    def _run_pass(deg: int, r_img: np.ndarray) -> bool:
        nonlocal best_score, best_rot, best_boxes, total_pharma_hits, total_high_conf
        rot_images[deg] = r_img
        with ocr_lock:
            try:
                res, _ = ocr_engine(r_img)
            except Exception:
                gc.collect()
                # Safe half-scale fallback if ONNX arena hits memory pressure
                fh, fw = r_img.shape[:2]
                small = cv2.resize(r_img, (max(320, fw // 2), max(240, fh // 2)), interpolation=cv2.INTER_AREA)
                res, _ = ocr_engine(small)
                rot_images[deg] = small
        if not res:
            return False

        img_h = max(1, r_img.shape[0])
        rot_items: List[Dict[str, Any]] = []
        high_conf_boxes = 0
        pharma_hits = 0
        score = 0.0

        for box, raw_txt, raw_conf in res:
            txt = str(raw_txt).strip()
            conf = float(raw_conf)
            if conf >= 0.45 and len(txt) >= 2:
                ys = [float(pt[1]) for pt in box]
                xs = [float(pt[0]) for pt in box]
                y0, y1 = min(ys), max(ys)
                x0 = min(xs)
                rel_h = round((y1 - y0) / img_h, 4)

                score += conf * min(len(txt), 32)
                if conf >= 0.78 and len(txt) >= 5:
                    high_conf_boxes += 1
                if conf >= 0.72 and PHARMA_SIGNAL_RE.search(txt):
                    pharma_hits += 1

                line_obj = {
                    "text": txt,
                    "confidence": round(conf, 3),
                    "rot": deg,
                    "relHeight": rel_h,
                    "_y": y0,
                    "_x": x0,
                }
                rot_items.append(line_obj)
                all_lines.append({"text": txt, "conf": round(conf, 3), "rot": deg, "relHeight": rel_h})
                for tok in extract_clean_tokens(txt):
                    all_tokens_set.add(tok)

        rot_items.sort(key=lambda it: (round(it["_y"] / 18), it["_x"]))
        per_rot_lines[deg] = rot_items
        total_pharma_hits += pharma_hits
        total_high_conf += high_conf_boxes

        if score > best_score:
            best_score = score
            best_rot = deg
            best_boxes = res

        # Smart pharma-aware early exit: only exit after 0° if BOTH a hyphenated/suffixed brand AND composition lines are already read
        has_brand_suffix = any(re.search(r"[A-Z]{3,}[\s\-](?:MR|DT|ESO|DSR|SP|SR|ER|XL|CR|PLUS|FORTE|\d{2,4})\b", it["text"], re.I) for it in rot_items)
        return not fast_mode and has_brand_suffix and pharma_hits >= 2 and high_conf_boxes >= 3 and score >= 34.0

    for deg, r_img in rotations:
        if _run_pass(deg, r_img):
            break

    # Upside-down 180° fallback if 0°/90°/270° did not yield clear pharmaceutical evidence
    if not fast_mode and total_pharma_hits == 0:
        _run_pass(180, cv2.rotate(enhanced, cv2.ROTATE_180))

    # Build detectedLines in natural spatial order: best_rot lines first, then unique lines from other angles
    seen_keys = set()
    detected_items: List[Dict[str, Any]] = []
    ordered_rots = [best_rot] + [d for d in (0, 90, 270, 180) if d != best_rot]
    for deg in ordered_rots:
        for item in per_rot_lines.get(deg, []):
            norm_key = "".join(ch for ch in item["text"].upper() if ch.isalnum())
            if not norm_key or norm_key in seen_keys:
                continue
            seen_keys.add(norm_key)
            detected_items.append(
                {
                    "text": item["text"],
                    "confidence": item["confidence"],
                    "rot": item["rot"],
                    "relHeight": item["relHeight"],
                }
            )

    annotated_b64 = ""
    if include_annotated:
        vis_img = rot_images.get(best_rot, enhanced).copy()
        if best_boxes:
            for box, txt, conf in best_boxes:
                conf_f = float(conf)
                if conf_f < 0.45:
                    continue
                pts = np.array(box, dtype=np.int32).reshape((-1, 1, 2))
                color = (0, 230, 118) if conf_f >= 0.75 else (0, 196, 255)
                cv2.polylines(vis_img, [pts], True, color, 2)
                x0, y0 = int(box[0][0]), max(18, int(box[0][1]) - 6)
                cv2.putText(
                    vis_img,
                    f"{txt} ({int(conf_f * 100)}%)",
                    (x0, y0),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.55,
                    color,
                    2,
                    cv2.LINE_AA,
                )
        _, buf = cv2.imencode(".jpg", vis_img, [int(cv2.IMWRITE_JPEG_QUALITY), 84])
        annotated_b64 = "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")

    elapsed_ms = round((time.perf_counter() - t0) * 1000)
    joined_text = "\n".join(item["text"] for item in detected_items)

    return {
        "engine": "pp-ocrv4",
        "elapsedMs": elapsed_ms,
        "bestRotation": best_rot,
        "text": joined_text,
        "detectedLines": detected_items,
        "allOrientationLines": all_lines,
        "tokens": sorted(all_tokens_set),
        "annotatedImage": annotated_b64,
    }


def compute_orb_match_score(img1: np.ndarray, img2: np.ndarray) -> float:
    """Zero-DB local keypoint similarity (handles torn/half-used strips)."""
    orb = cv2.ORB_create(nfeatures=600)
    g1 = cv2.cvtColor(img1, cv2.COLOR_BGR2GRAY)
    g2 = cv2.cvtColor(img2, cv2.COLOR_BGR2GRAY)
    _, des1 = orb.detectAndCompute(g1, None)
    _, des2 = orb.detectAndCompute(g2, None)
    if des1 is None or des2 is None or len(des1) < 6 or len(des2) < 6:
        return 0.0
    bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
    matches = bf.match(des1, des2)
    good = [m for m in matches if m.distance < 52]
    return round(min(1.0, len(good) / 35.0), 3)


@app.api_route("/api/health", methods=["GET", "HEAD"])
def health():
    return JSONResponse(
        {
            "status": "ok",
            "engine": "pp-ocrv4-onnx",
            "tts": "edge-neural-indian" if edge_tts is not None else "browser-fallback",
            "zeroKey": True,
        }
    )


async def _synthesize_edge_tts(text: str, lang: str) -> bytes:
    if edge_tts is None:
        raise HTTPException(status_code=503, detail="edge-tts not installed")
    clean_text = text.strip()[:600]
    if not clean_text:
        raise HTTPException(status_code=400, detail="Empty text")
    norm_lang = lang if lang in TTS_VOICES else "en-IN"
    cache_key = hashlib.sha256(f"{norm_lang}:{clean_text}".encode("utf-8")).hexdigest()
    cached = TTS_CACHE.get(cache_key)
    if cached:
        TTS_CACHE.move_to_end(cache_key)
        return cached

    async def _run_voice(voice_name: str) -> bytes:
        comm = edge_tts.Communicate(clean_text, voice=voice_name, rate="-4%")
        chunks: List[bytes] = []
        async for chunk in comm.stream():
            if chunk.get("type") == "audio" and chunk.get("data"):
                chunks.append(chunk["data"])
        return b"".join(chunks)

    try:
        audio = await asyncio.wait_for(_run_voice(TTS_VOICES[norm_lang]), timeout=3.8)
    except Exception:
        try:
            audio = await asyncio.wait_for(_run_voice(TTS_FALLBACK_VOICES[norm_lang]), timeout=3.5)
        except Exception as exc:
            raise HTTPException(status_code=503, detail=f"Neural TTS unavailable: {exc}")

    if not audio:
        raise HTTPException(status_code=503, detail="Empty TTS stream")

    TTS_CACHE[cache_key] = audio
    while len(TTS_CACHE) > TTS_CACHE_MAX:
        TTS_CACHE.popitem(last=False)
    return audio


@app.get("/api/tts")
async def tts_get(text: str = Query(..., min_length=1), lang: str = Query("en-IN")):
    audio = await _synthesize_edge_tts(text, lang)
    return Response(content=audio, media_type="audio/mpeg", headers={"Cache-Control": "public, max-age=3600"})


@app.post("/api/tts")
async def tts_post(payload: Dict[str, Any]):
    text = str(payload.get("text", ""))
    lang = str(payload.get("lang", "en-IN"))
    audio = await _synthesize_edge_tts(text, lang)
    return Response(content=audio, media_type="audio/mpeg")


async def _prewarm_tts_cache():
    if edge_tts is None:
        return
    sem = asyncio.Semaphore(3)

    async def _warm_one(lang: str, text: str):
        async with sem:
            try:
                await _synthesize_edge_tts(text, lang)
            except Exception:
                pass

    await asyncio.gather(*(_warm_one(lang, txt) for lang, txt in PREWARM_TTS_PROMPTS))


@app.on_event("startup")
async def on_startup():
    asyncio.create_task(_prewarm_tts_cache())


@app.post("/api/scan")
def scan_strip(
    file: UploadFile = File(...),
    fast: bool = False,
    annotate: bool = False,
):
    raw = file.file.read()
    img = decode_image(raw)
    result = run_fast_multiorientation_ppocr(img, fast_mode=fast, include_annotated=annotate)
    return JSONResponse(result)


@app.post("/api/enroll")
def enroll_strip(file: UploadFile = File(...)):
    raw = file.file.read()
    img = decode_image(raw)
    result = run_fast_multiorientation_ppocr(img, fast_mode=False, include_annotated=True)
    top_label = (
        max(result["detectedLines"], key=lambda x: x["confidence"] * min(len(x["text"]), 28))["text"]
        if result["detectedLines"]
        else "Unknown Strip"
    )
    entry = {
        "id": f"strip-{len(enrolled_strips) + 1}",
        "label": top_label,
        "tokens": set(result["tokens"]),
        "image": img,
    }
    enrolled_strips.append(entry)
    return JSONResponse(
        {
            "enrolledId": entry["id"],
            "label": top_label,
            "tokens": result["tokens"],
            "detectedLines": result["detectedLines"],
            "elapsedMs": result["elapsedMs"],
            "annotatedImage": result["annotatedImage"],
        }
    )


@app.post("/api/verify")
def verify_strip(file: UploadFile = File(...)):
    if not enrolled_strips:
        return JSONResponse({"error": "No strip enrolled yet."}, status_code=400)
    raw = file.file.read()
    img = decode_image(raw)
    result = run_fast_multiorientation_ppocr(img, fast_mode=False, include_annotated=True)
    live_tokens = set(result["tokens"])

    best_match = None
    best_combined = 0.0
    for item in enrolled_strips:
        stored_tokens = item["tokens"]
        overlap = len(live_tokens & stored_tokens)
        union = len(live_tokens | stored_tokens)
        token_sim = overlap / max(1, union) if live_tokens and stored_tokens else 0.0
        orb_sim = compute_orb_match_score(img, item["image"])
        combined = round(token_sim * 0.65 + orb_sim * 0.35, 3)
        if combined > best_combined:
            best_combined = combined
            best_match = {
                "matchedId": item["id"],
                "matchedLabel": item["label"],
                "tokenOverlapCount": overlap,
                "tokenSim": round(token_sim, 3),
                "orbVisualSim": orb_sim,
                "combinedScore": combined,
                "isMatch": combined >= 0.32 or overlap >= 3,
            }

    return JSONResponse(
        {
            "verdict": best_match,
            "detectedLines": result["detectedLines"],
            "elapsedMs": result["elapsedMs"],
            "annotatedImage": result["annotatedImage"],
        }
    )


NO_CACHE_HEADERS = {
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    "Pragma": "no-cache",
    "Expires": "0",
}
NO_CACHE_FILES = {"", "index.html", "sw.js", "manifest.json"}


def _no_cache_file_response(path: Path) -> Response:
    media_type, _ = mimetypes.guess_type(str(path))
    return Response(
        content=path.read_bytes(),
        media_type=media_type or "application/octet-stream",
        headers=NO_CACHE_HEADERS,
    )


# Serve built React dist/ in production (Docker on port 3000)
DIST_DIR = (Path(__file__).resolve().parent.parent / "dist").resolve()
if DIST_DIR.is_dir():
    assets_dir = DIST_DIR / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.api_route("/{full_path:path}", methods=["GET", "HEAD"])
    def serve_spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API route not found")
        clean_path = full_path.lstrip("/")
        if clean_path:
            candidate = (DIST_DIR / clean_path).resolve()
            if candidate.is_relative_to(DIST_DIR) and candidate.is_file():
                if clean_path in NO_CACHE_FILES or clean_path.endswith(".html"):
                    return _no_cache_file_response(candidate)
                return FileResponse(str(candidate))
        return _no_cache_file_response(DIST_DIR / "index.html")
