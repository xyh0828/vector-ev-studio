@echo off
setlocal
cd /d "%~dp0.."
if not exist "ev.local.toml" goto missing
if not exist ".venv\Scripts\pythonw.exe" goto missing
if not exist "07_Engineering\app\index.html" goto missing
start "" ".venv\Scripts\pythonw.exe" -B "07_Engineering\app\server.py" %*
exit /b %errorlevel%
:missing
echo Please run setup.cmd in the project folder first.
pause
exit /b 1
