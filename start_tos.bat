@echo off
setlocal
cd /d "%~dp0"
python migrate.py --database data/tos.sqlite
if errorlevel 1 (
  echo Database migration failed. Check that Python 3 is installed.
  pause
  exit /b 1
)
python app.py
if errorlevel 1 pause
