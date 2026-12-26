@echo off
rem Tat server Gara (tien trinh dang nghe cong 3001). Dung khi can khoi dong lai sau khi cap nhat phan mem.
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:":3001 .*LISTENING"') do (
  taskkill /PID %%p /F >nul 2>&1 && echo Da tat server Gara ^(PID %%p^).
)
rem Tat luon link Internet tam (Mo link Internet.vbs). Khong dung toi duong ham ten mien (service).
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='cloudflared.exe'\" | Where-Object { $_.CommandLine -like '*--url*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; 'Da tat link Internet tam.' }"
timeout /t 2 >nul
