@echo off
chcp 65001 > nul
echo SleepSense 로컬 서버를 시작합니다 (http://127.0.0.1:4173)...
start "" http://127.0.0.1:4173/
node "%~dp0server.js"
