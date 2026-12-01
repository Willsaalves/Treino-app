@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0restaurar-backup.ps1" %*
pause
