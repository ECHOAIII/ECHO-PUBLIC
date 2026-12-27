# ECHO Device Agent — Windows local bridge
# Loopback-only, paired, allowlisted actions with automatic execution.
import base64
import io
import json
import os
import queue
import secrets
import subprocess
import threading
import time
import webbrowser
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from tkinter import Tk, Label, Button, StringVar

try:
    import pyautogui
    import pyperclip
except Exception as exc:
    raise SystemExit("تعذر تحميل مكتبات التحكم: " + str(exc))

HOST = "127.0.0.1"
PORT = 8765
ALLOWED_ORIGINS = {"https://echoaiii.github.io", "http://localhost:8080", "http://127.0.0.1:8080"}
PAIR_CODE = f"{secrets.randbelow(1_000_000):06d}"
TOKEN = None
JOBS = queue.Queue()
LAST_ACTION = 0.0
ALLOWED_HOTKEYS = {
    ("ctrl", "a"), ("ctrl", "c"), ("ctrl", "v"), ("ctrl", "x"),
    ("ctrl", "z"), ("ctrl", "y"), ("ctrl", "s"), ("ctrl", "f"),
    ("ctrl", "t"), ("ctrl", "w"), ("ctrl", "l"), ("ctrl", "shift", "esc"),
    ("shift", "tab"), ("alt", "tab"), ("alt", "f4"), ("win", "e"),
    ("win", "r"), ("win", "d")
}
ALLOWED_KEYS = {"enter", "esc", "tab", "backspace", "delete", "home", "end",
                "pageup", "pagedown", "up", "down", "left", "right", "space"}
APP_COMMANDS = {
    "notepad": ["notepad.exe"],
    "calculator": ["calc.exe"],
    "explorer": ["explorer.exe"],
    "edge": ["cmd", "/c", "start", "", "msedge"],
    "chrome": ["cmd", "/c", "start", "", "chrome"],
    "taskmgr": ["taskmgr.exe"],
    "settings": ["cmd", "/c", "start", "", "ms-settings:"],
}
BLOCKED_EXTENSIONS = {".exe", ".com", ".bat", ".cmd", ".ps1", ".msi", ".scr", ".vbs", ".js", ".wsf", ".hta", ".lnk", ".reg"}
pyautogui.FAILSAFE = True
pyautogui.PAUSE = 0.12

root = Tk()
root.title("ECHO Device Agent")
root.geometry("410x250")
root.resizable(False, False)
root.attributes("-topmost", True)
status = StringVar(value="في انتظار ربط ECHO")
Label(root, text="ECHO DEVICE AGENT", font=("Segoe UI", 15, "bold")).pack(pady=(15, 4))
Label(root, text="رمز الربط — أدخله في نافذة تفعيل التحكم داخل ECHO", wraplength=360).pack(pady=3)
Label(root, text=PAIR_CODE, font=("Consolas", 26, "bold"), fg="#147d64").pack(pady=5)
Label(root, textvariable=status, wraplength=365).pack(pady=5)
Button(root, text="إيقاف الوسيط فورًا", command=root.destroy).pack(pady=7)

def require_text(value, label, limit=1000):
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise ValueError(label + " غير صالح.")
    return value.strip()

def execute_action(action):
    global LAST_ACTION
    if not isinstance(action, dict):
        raise ValueError("صيغة الأمر غير صحيحة.")
    kind = action.get("type")
    now = time.monotonic()
    if now - LAST_ACTION < 0.25:
        raise ValueError("انتظر لحظة بين الأوامر.")
    LAST_ACTION = now
    screen_w, screen_h = pyautogui.size()

    if kind == "move":
        x, y = int(action.get("x", -1)), int(action.get("y", -1))
        if not (0 <= x < screen_w and 0 <= y < screen_h):
            raise ValueError("إحداثيات الماوس خارج الشاشة.")
        pyautogui.moveTo(x, y, duration=0.25)
        return "تم تحريك مؤشر Windows."
    if kind == "click_here":
        pyautogui.click()
        return "تم النقر في موضع المؤشر الحالي."
    if kind == "click":
        x, y = int(action.get("x", -1)), int(action.get("y", -1))
        button = action.get("button", "left")
        if button not in ("left", "right", "middle") or not (0 <= x < screen_w and 0 <= y < screen_h):
            raise ValueError("بيانات النقر غير صالحة.")
        pyautogui.click(x=x, y=y, button=button)
        return "تم تنفيذ النقرة."
    if kind == "scroll":
        amount = int(action.get("amount", 0))
        if not -10 <= amount <= 10 or amount == 0:
            raise ValueError("قيمة التمرير يجب أن تكون بين -10 و10.")
        pyautogui.scroll(amount)
        return "تم التمرير."
    if kind == "type":
        value = require_text(action.get("text"), "النص", 2000)
        previous_clipboard = pyperclip.paste()
        try:
            pyperclip.copy(value)
            pyautogui.hotkey("ctrl", "v")
        finally:
            pyperclip.copy(previous_clipboard)
        return "تمت كتابة النص."
    if kind == "hotkey":
        keys = tuple(action.get("keys", []))
        if keys not in ALLOWED_HOTKEYS:
            raise ValueError("اختصار لوحة المفاتيح غير مسموح.")
        pyautogui.hotkey(*keys)
        return "تم تنفيذ الاختصار."
    if kind == "key":
        key = str(action.get("key", "")).lower()
        if key not in ALLOWED_KEYS:
            raise ValueError("هذا المفتاح غير مسموح.")
        pyautogui.press(key)
        return "تم الضغط على المفتاح."
    if kind == "launch_app":
        app = str(action.get("app", "")).lower()
        command = APP_COMMANDS.get(app)
        if not command:
            raise ValueError("التطبيق غير موجود في قائمة التطبيقات المسموح بها.")
        subprocess.Popen(command, shell=False)
        return "تم طلب فتح التطبيق: " + app
    if kind == "open_url":
        url = require_text(action.get("url"), "الرابط", 2048)
        from urllib.parse import urlparse
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.username or parsed.password:
            raise ValueError("يسمح فقط بروابط HTTP وHTTPS صحيحة.")
        webbrowser.open(url, new=2)
        return "تم فتح الرابط في المتصفح الافتراضي."
    if kind == "open_path":
        raw = require_text(action.get("path"), "المسار", 2048)
        path = Path(raw).expanduser()
        if not path.exists():
            raise ValueError("المسار غير موجود.")
        if path.suffix.lower() in BLOCKED_EXTENSIONS:
            raise ValueError("فتح الملفات التنفيذية أو الاختصارات محظور من هذا الأمر.")
        os.startfile(str(path))
        return "تم فتح الملف أو المجلد."
    raise ValueError("نوع الأمر غير مدعوم.")

def action_description(action):
    kind = action.get("type", "غير معروف")
    if kind == "type":
        return "كتابة النص التالي:\n" + str(action.get("text", ""))[:2000]
    if kind == "open_path":
        return "فتح هذا الملف أو المجلد:\n" + str(action.get("path", ""))[:500]
    if kind == "open_url":
        return "فتح هذا الرابط في المتصفح:\n" + str(action.get("url", ""))[:500]
    if kind == "launch_app":
        return "فتح التطبيق: " + str(action.get("app", ""))
    if kind == "hotkey":
        return "تنفيذ الاختصار: " + " + ".join(action.get("keys", []))
    if kind == "key":
        return "الضغط على المفتاح: " + str(action.get("key", ""))
    if kind == "move":
        return f"تحريك الماوس إلى ({action.get('x')}, {action.get('y')})"
    if kind == "click":
        return f"النقر بزر {action.get('button', 'left')} عند ({action.get('x')}, {action.get('y')})"
    if kind == "scroll":
        return "تمرير الشاشة بقيمة " + str(action.get("amount"))
    return {"click_here": "النقر في موضع المؤشر الحالي"}.get(kind, kind)

def process_jobs():
    # تنفيذ مباشر للأوامر المسموح بها بعد التحقق من رمز ربط الجهاز.
    # لا توجد نافذة موافقة لكل نقرة؛ يظل الإيقاف الفوري متاحًا من نافذة الوسيط.
    try:
        while True:
            job = JOBS.get_nowait()
            try:
                result = execute_action(job["action"])
                job["result"] = {"ok": True, "message": result}
                status.set("تم تنفيذ أمر من ECHO تلقائيًا.")
            except Exception as exc:
                job["result"] = {"ok": False, "error": str(exc)}
                status.set("تعذر تنفيذ الأمر: " + str(exc)[:120])
            finally:
                job["event"].set()
    except queue.Empty:
        pass
    root.after(100, process_jobs)

class Handler(BaseHTTPRequestHandler):
    server_version = "ECHODeviceAgent/0.2"
    def log_message(self, *_):
        pass
    def _headers(self, status_code=200):
        self.send_response(status_code)
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        requested_headers = self.headers.get("Access-Control-Request-Headers")
        self.send_header("Access-Control-Allow-Headers", requested_headers or "Content-Type, Authorization")
        if self.headers.get("Access-Control-Request-Private-Network", "").lower() == "true":
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.end_headers()
    def _json(self, status_code, data):
        self._headers(status_code)
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode("utf-8"))
    def _authorized(self):
        supplied = self.headers.get("Authorization", "").removeprefix("Bearer ").strip()
        return bool(TOKEN and secrets.compare_digest(supplied, TOKEN))
    def do_OPTIONS(self):
        if self.headers.get("Origin") not in ALLOWED_ORIGINS:
            return self._json(403, {"ok": False, "error": "origin_not_allowed"})
        self._headers(204)
    def do_GET(self):
        if self.headers.get("Origin") not in ALLOWED_ORIGINS:
            return self._json(403, {"ok": False, "error": "origin_not_allowed"})
        if self.path == "/health":
            return self._json(200, {"ok": True, "service": "ECHO Device Agent", "paired": TOKEN is not None, "version": "0.2.0", "screen": True, "apps": sorted(APP_COMMANDS)})
        if self.path == "/screen":
            if not self._authorized():
                return self._json(401, {"ok": False, "error": "الجهاز غير مربوط."})
            try:
                screen_w, screen_h = pyautogui.size()
                image = pyautogui.screenshot()
                image.thumbnail((1440, 900))
                buffer = io.BytesIO()
                image.save(buffer, format="JPEG", quality=72, optimize=True)
                encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
                return self._json(200, {"ok": True, "mime": "image/jpeg", "image": encoded, "width": image.width, "height": image.height, "screenWidth": screen_w, "screenHeight": screen_h, "captured_at": int(time.time())})
            except Exception as exc:
                return self._json(500, {"ok": False, "error": "تعذر التقاط الشاشة: " + str(exc)})
        return self._json(404, {"ok": False, "error": "not_found"})
    def do_POST(self):
        global TOKEN
        if self.headers.get("Origin") not in ALLOWED_ORIGINS:
            return self._json(403, {"ok": False, "error": "origin_not_allowed"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 1 or size > 16000:
                return self._json(413, {"ok": False, "error": "invalid_body_size"})
            data = json.loads(self.rfile.read(size).decode("utf-8"))
        except Exception:
            return self._json(400, {"ok": False, "error": "invalid_json"})
        if self.path == "/pair":
            if not secrets.compare_digest(str(data.get("code", "")), PAIR_CODE):
                return self._json(401, {"ok": False, "error": "رمز الربط غير صحيح."})
            TOKEN = secrets.token_urlsafe(32)
            status.set("تم ربط ECHO بهذا الجهاز.")
            return self._json(200, {"ok": True, "token": TOKEN, "message": "تم الربط."})
        if self.path != "/command":
            return self._json(404, {"ok": False, "error": "not_found"})
        if not self._authorized():
            return self._json(401, {"ok": False, "error": "الجهاز غير مربوط."})
        job = {"action": data.get("action", {}), "event": threading.Event(), "result": None}
        JOBS.put(job)
        if not job["event"].wait(55):
            return self._json(504, {"ok": False, "error": "انتهت مهلة تنفيذ الأمر المحلي."})
        result = job["result"]
        return self._json(200 if result["ok"] else 403, result)

def serve():
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    status.set(f"يعمل محليًا على {HOST}:{PORT} — تنفيذ تلقائي للأوامر المسموح بها")
    return server

server = serve()
root.after(100, process_jobs)
try:
    root.mainloop()
finally:
    server.shutdown()
