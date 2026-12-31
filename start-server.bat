@echo off
title twenty2 Salt Bread Bake Planner - Wi-Fi Server
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1" -Port 8765
pause
