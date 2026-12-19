@echo off
where py >nul 2>nul
if errorlevel 1 goto python
py -3 "%~dp0start-demo.py"
if not errorlevel 1 exit /b 0
:python
where python >nul 2>nul
if errorlevel 1 goto missing
python "%~dp0start-demo.py"
if not errorlevel 1 exit /b 0
:missing
echo The ScrollRill demo needs Python 3 and the full extracted folder.
pause
exit /b 1
