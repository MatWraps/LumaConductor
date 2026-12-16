@echo off
cd /d "%~dp0"
python -c "import sys;sys.exit(sys.version_info < (3,10))" >nul 2>&1
if not errorlevel 1 (
  python prism.py
  if errorlevel 1 pause
  exit /b
)
py -3 -c "import sys;sys.exit(sys.version_info < (3,10))" >nul 2>&1
if not errorlevel 1 (
  py -3 prism.py
  if errorlevel 1 pause
  exit /b
)
echo Install Python 3.10 or later and enable the python or py command.
pause
