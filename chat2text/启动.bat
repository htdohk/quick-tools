@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo 正在启动聊天截图转文字工具...

python app.py

pause
