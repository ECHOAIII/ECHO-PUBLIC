import json
import secrets
import threading
import tkinter as tk
from tkinter import messagebox
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

import pyautogui

HOST, PORT = "127.0.0.1", 8765
ALLOWED_ORIGIN = "https://echoaiii.github.io"
PAIR_CODE = f"{secrets.randbelow(1_000_000):06d}"
SESSION_TOKEN = None
ROOT = STATUS = None

pyautogui.FAILSAFE = True
pyautogui.PAUSE = 0.08

def ui_confirm(action):
    event, result = threading.Event(), {"ok": False}
    def ask():
        try:
            result["ok"] = messagebox.askyesno(
                "ECHO Device Agent",
                "هل تسمح بتنفيذ هذا الأمر على جهازك؟\n\n" +
                json.dumps(action, ensure_ascii=False) +
                "\n\nلن يتم التنفيذ دون موافقتك."
            )
        finally:
            event.set()
    ROOT.after(0, ask)
    event.wait(55)
    return result["ok"]

def execute_action(action):
    kind = action.get("type")
    if kind == "move":
        size = pyautogui.size()
        x = max(0, min(int(action.get("x", 0)), size.width - 1))
        y = max(0, min(int(action.get("y", 0)), size.height - 1))
        pyautogui.moveTo(x, y, duration=0.2)
        return "تم تحريك المؤشر."
    if kind == "click_here":
        pyautogui.click(button="left")
        return "تم النقر في موضع المؤشر الحالي."
    if kind == "type":
        pyautogui.write(str(action.get("text", ""))[:500], interval=0.015)
        return "تمت كتابة النص."
    if kind == "scroll":
        pyautogui.scroll(max(-10, min(10, int(action.get("amount", 0)))))
        return "تم تمرير الصفحة."
    raise ValueError("الأمر غير مدعوم.")

class Handler(BaseHTTPRequestHandler):
    def send_json(self, data, status=200):
        origin = self.headers.get("Origin", "")
        self.send_response(status)
        if origin == ALLOWED_ORIGIN:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode("utf-8"))

    def do_OPTIONS(self):
        origin = self.headers.get("Origin", "")
        if origin != ALLOWED_ORIGIN:
            self.send_response(403); self.end_headers(); return
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self):
        if urlparse(self.path).path != "/health":
            return self.send_json({"ok": False, "error": "Not found"}, 404)
        self.send_json({"ok": True, "paired": SESSION_TOKEN is not None, "agent": "ECHO Device Agent"})

    def do_POST(self):
        global SESSION_TOKEN
        path = urlparse(self.path).path
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length < 1 or length > 65536:
                return self.send_json({"ok": False, "error": "Invalid request size"}, 413)
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return self.send_json({"ok": False, "error": "Invalid JSON"}, 400)

        if path == "/pair":
            if not secrets.compare_digest(str(body.get("code", "")), PAIR_CODE):
                return self.send_json({"ok": False, "error": "رمز الربط غير صحيح."}, 403)
            SESSION_TOKEN = secrets.token_urlsafe(32)
            if STATUS: STATUS.config(text="الحالة: الجهاز مربوط بـ ECHO")
            return self.send_json({"ok": True, "token": SESSION_TOKEN})

        if path == "/command":
            auth = self.headers.get("Authorization", "")
            if not SESSION_TOKEN or not secrets.compare_digest(auth, "Bearer " + SESSION_TOKEN):
                return self.send_json({"ok": False, "error": "الجهاز غير مربوط أو انتهت الجلسة."}, 401)
            action = body.get("action")
            if not isinstance(action, dict):
                return self.send_json({"ok": False, "error": "أمر غير صالح."}, 400)
            if not ui_confirm(action):
                return self.send_json({"ok": False, "error": "تم رفض الأمر من المستخدم."}, 403)
            try:
                return self.send_json({"ok": True, "message": execute_action(action)})
            except Exception as exc:
                return self.send_json({"ok": False, "error": str(exc)[:240]}, 400)

        self.send_json({"ok": False, "error": "Not found"}, 404)

    def log_message(self, *_): pass

def serve():
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()

def main():
    global ROOT, STATUS
    ROOT = tk.Tk()
    ROOT.title("ECHO Device Agent")
    ROOT.geometry("390x230")
    ROOT.resizable(False, False)
    tk.Label(ROOT, text="ECHO Device Agent", font=("Segoe UI", 16, "bold")).pack(pady=(18, 6))
    tk.Label(ROOT, text="رمز ربط جهازك بالموقع:").pack()
    tk.Label(ROOT, text=PAIR_CODE, font=("Consolas", 28, "bold"), fg="#0b8f70").pack(pady=4)
    STATUS = tk.Label(ROOT, text="الحالة: في انتظار الربط")
    STATUS.pack(pady=5)
    tk.Label(ROOT, text="كل أمر يحتاج موافقتك قبل التحكم في الماوس أو الكتابة.", wraplength=340).pack(pady=5)
    threading.Thread(target=serve, daemon=True).start()
    ROOT.mainloop()

if __name__ == "__main__":
    main()
