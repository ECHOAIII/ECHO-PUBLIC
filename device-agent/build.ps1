# Run in Windows PowerShell from this folder
$ErrorActionPreference = "Stop"
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\pyinstaller.exe --noconfirm --clean --onefile --windowed --name ECHO-Device-Agent agent.py
Write-Host "Build complete: dist\ECHO-Device-Agent.exe" -ForegroundColor Green
