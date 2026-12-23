@echo off
setlocal
cd /d "%~dp0"
echo [1/4] Checking Node.js and preparing the project Python environment...
node -e "if (Number(process.versions.node.split('.')[0]) < 24) throw Error('Install Node.js 24 or later')" || goto fail
if not exist ".venv\Scripts\python.exe" (
    py -3.14 -m venv .venv || goto fail
)
".venv\Scripts\python.exe" -c "import sys; assert sys.version_info[:2]==(3,14), 'Use Python 3.14 x64'" || goto fail
echo [2/4] Installing Python dependencies...
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check --only-binary=:all: -r requirements.txt || goto fail
echo [3/4] Installing locked JavaScript dependencies...
call npm.cmd --prefix "03_Web\Source" ci --no-fund --no-audit || goto fail
echo [4/4] Building the two browser applications...
node "03_Web\Source\build.mjs" || goto fail
node "07_Engineering\web\build.mjs" || goto fail
if not exist "ev.local.toml" copy /Y "ev.example.toml" "ev.local.toml" >nul || goto fail
echo Ready. Edit ev.local.toml to set the path to Blender before using the live bridge.
exit /b 0
:fail
echo Setup failed. See the first error above.
if /i not "%~1"=="--batch" pause
exit /b 1
