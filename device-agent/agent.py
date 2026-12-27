# ECHO Device Agent — Windows local bridge
# Binds to loopback only. Every device action requires a native Windows approval dialog.
import json
import queue
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from tkinter import Tk, Label, Button, StringVar, messagebox
import tkinter as tk

try:
    import pyautogui
    import pyperclip
except Exception as exc:
    raise SystemExit("تعذر تحميل pyautogui: " + str(exc))

HOST = "127.0.0.1"
PORT = 8765
ALLOWED_ORIGINS = {"https://echoaiii.github.io", "http://localhost:8080", "http://127.0.0.1:8080"}
PAIR_CODE = f"{secrets.randbelow(1_000_000):06d}"
TOKEN = None
JOBS = queue.Queue()
LAST_ACTION = 0.0
ALLOWED_HOTKEYS = {
    ("ctrl", "a"), ("ctrl", "c"), ("ctrl", "v"), ("ctrl", "x"),
    ("ctrl", "z"), ("ctrl", "y"), ("ctrl", "s"),
    ("shift", "tab"), ("ctrl", "shift", "esc")
}
pyautogui.FAILSAFE = True
pyautogui.PAUSE = 0.12

root = Tk()
root.title("ECHO Device Agent")
root.geometry("390x235")
root.resizable(False, False)
root.attributes("-topmost", True)
status = StringVar(value="في انتظار ربط ECHO")
Label(root, text="ECHO DEVICE AGENT", font=("Segoe UI", 15, "bold")).pack(pady=(15, 4))
Label(root, text="رمز الربط — أدخله في نافذة تفعيل الماوس داخل ECHO", wraplength=340).pack(pady=3)
Label(root, text=PAIR_CODE, font=("Consolas", 26, "bold"), fg="#147d64").pack(pady=5)
Label(root, textvariable=status, wraplength=340).pack(pady=5)
Button(root, text="إيقاف الوسيط", command=root.destroy).pack(pady=7)

def execute_action(action):
    global LAST_ACTION
    kind = action.get("type")
    now = time.monotonic()
    if now - LAST_ACTION < 0.35:
        raise ValueError("انتظر لحظة بين الأوامر.")
    LAST_ACTION = now
    screen_w, screen_h = pyautogui.size()
    if kind == "move":
        x, y = int(action.get("x", -1)), int(action.get("y", -1))
        if not (0 <= x < screen_w and 0 <= y < screen_h):
            raise ValueError("إحداثيات الماوس خارج الشاشة.")
        pyautogui.moveTo(x, y, duration=0.25)
        return "تم تحريك المؤشر."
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
        if not -5 <= amount <= 5 or amount == 0:
            raise ValueError("قيمة التمرير يجب أن تكون بين -5 و5.")
        pyautogui.scroll(amount)
        return "تم التمرير."
    if kind == "type":
        value = action.get("text", "")
        if not isinstance(value, str) or not value or len(value) > 500:
            raise ValueError("النص غير صالح أو أطول من 500 حرف.")
        previous_clipboard = pyperclip.paste()
        pyperclip.copy(value)
        pyautogui.hotkey("ctrl", "v")
        pyperclip.copy(previous_clipboard)
        return "تمت كتابة النص."
    if kind == "hotkey":
        keys = tuple(action.get("keys", []))
        if keys not in ALLOWED_HOTKEYS:
            raise ValueError("اختصار لوحة المفاتيح غير مسموح.")
        pyautogui.hotkey(*keys)
        return "تم تنفيذ الاختصار."
    raise ValueError("نوع الأمر غير مدعوم.")

def ask_approval(job):
    action = job["action"]
    kind = action.get("type", "غير معروف")
    details = {
        "click_here": "النقر بزر الفأرة الأيسر في موضع المؤشر الحالي",
        "move": f"تحريك الماوس إلى ({action.get('x')}, {action.get('y')})",
        "click": f"النقر بزر {action.get('button', 'left')} عند ({action.get('x')}, {action.get('y')})",
        "scroll": f"تمرير الشاشة بقيمة {action.get('amount')}",
        "type": "كتابة النص التالي:\n" + str(action.get("text", ""))[:500],
        "hotkey": "تنفيذ الاختصار: " + " + ".join(action.get("keys", []))
    }.get(kind, kind)
    yes = messagebox.askyesno("موافقة على أمر من ECHO", details + "\n\nهل تسمح بتنفيذ هذا الأمر الآن؟", parent=root)
    try:
        job["result"] = {"ok": True, "message": execute_action(action)} if yes else {"ok": False, "error": "رفضت تنفيذ الأمر."}
    except Exception as exc:
        job["result"] = {"ok": False, "error": str(exc)}
    finally:
        job["event"].set()

def process_jobs():
    try:
        while True:
            job = JOBS.get_nowait()
            ask_approval(job)
    except queue.Empty:
        pass
    root.after(100, process_jobs)

class Handler(BaseHTTPRequestHandler):
    server_version = "ECHODeviceAgent/0.1"
    def log_message(self, *_):
        pass
    def _headers(self, status=200):
        self.send_response(status)
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        requested_headers = self.headers.get("Access-Control-Request-Headers")
        self.send_header("Access-Control-Allow-Headers", requested_headers or "Content-Type, Authorization")
        if self.headers.get("Access-Control-Request-Private-Network", "").lower() == "true":
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.end_headers()
    def _json(self, status, data):
        self._headers(status)
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode("utf-8"))
    def do_OPTIONS(self):
        if self.headers.get("Origin") not in ALLOWED_ORIGINS:
            return self._json(403, {"ok": False, "error": "origin_not_allowed"})
        self._headers(204)
    def do_GET(self):
        if self.headers.get("Origin") not in ALLOWED_ORIGINS:
            return self._json(403, {"ok": False, "error": "origin_not_allowed"})
        if self.path != "/health":
            return self._json(404, {"ok": False, "error": "not_found"})
        self._json(200, {"ok": True, "service": "ECHO Device Agent", "paired": TOKEN is not None, "version": "0.1.0"})
    def do_POST(self):
        global TOKEN
        if self.headers.get("Origin") not in ALLOWED_ORIGINS:
            return self._json(403, {"ok": False, "error": "origin_not_allowed"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 1 or size > 12000:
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
        supplied = self.headers.get("Authorization", "").removeprefix("Bearer ").strip()
        if not TOKEN or not secrets.compare_digest(supplied, TOKEN):
            return self._json(401, {"ok": False, "error": "الجهاز غير مربوط."})
        job = {"action": data.get("action", {}), "event": threading.Event(), "result": None}
        JOBS.put(job)
        if not job["event"].wait(50):
            return self._json(504, {"ok": False, "error": "انتهت مهلة الموافقة المحلية."})
        result = job["result"]
        return self._json(200 if result["ok"] else 403, result)

def serve():
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    status.set(f"يعمل محليًا على {HOST}:{PORT} — الموافقة مطلوبة لكل أمر")
    return server

server = serve()
root.after(100, process_jobs)
try:
    root.mainloop()
finally:
    server.shutdown()
