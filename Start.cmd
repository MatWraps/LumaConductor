@echo off
cd /d "%~dp0"
if /i "%~1"=="debug" goto debug
for %%P in (python py) do (
  %%P -c "import sys,subprocess,pathlib; w=pathlib.Path(sys.executable).with_name('pythonw.exe'); sys.exit(1) if sys.version_info < (3,10) or not w.exists() else subprocess.Popen([str(w),'prism.py','--background'],creationflags=subprocess.DETACHED_PROCESS)" >nul 2>&1
  if not errorlevel 1 exit /b 0
)
:debug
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
