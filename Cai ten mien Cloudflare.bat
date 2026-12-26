@echo off
rem Cai duong ham Cloudflare CO DINH (dung ten mien rieng, vd https://gara.tenmien.com).
rem Chay tren MAY CHAY GARA. Can quyen Administrator (file se tu xin quyen).
rem Lay token: dash.cloudflare.com -> Zero Trust -> Networks -> Tunnels -> Create a tunnel (Cloudflared)
rem   -> chon Windows -> copy dong lenh "cloudflared.exe service install eyJ..." -> dan vao day.
rem Sau khi cai: duong ham tu chay moi khi bat may (Windows service), khong can mo file nay nua.
chcp 65001 >nul
cd /d "%~dp0"

net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

set "CF=%~dp0cloudflared\cloudflared.exe"
if not exist "%CF%" (
  echo Thieu file %CF%
  pause
  exit /b 1
)

echo ============================================
echo   DUONG HAM CLOUDFLARE CHO PHAN MEM GARA
echo ============================================
echo  1. Cai / thay token moi
echo  2. Go bo duong ham
echo  3. Thoat
echo.
choice /c 123 /n /m "Chon (1/2/3): "
if errorlevel 3 exit /b
if errorlevel 2 goto go_bo

echo.
echo Dan dong lenh hoac token Cloudflare (chuot phai de dan), roi Enter:
set "TOKEN="
set /p "TOKEN=> "
if not defined TOKEN (
  echo Chua nhap token.
  pause
  exit /b 1
)
rem Lay tu cuoi cung (token) neu nguoi dung dan ca dong lenh
for %%a in (%TOKEN%) do set "T=%%a"

"%CF%" service uninstall >nul 2>&1
"%CF%" service install %T%
if errorlevel 1 (
  echo.
  echo LOI: khong cai duoc. Kiem tra lai token.
  pause
  exit /b 1
)
rem Cho phan mem Gara tu chay ngam moi khi dang nhap Windows (neu khong, link ten mien se loi khi may vua bat)
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('CommonStartup')+'\Gara O to (chay ngam).lnk'); $s.TargetPath='wscript.exe'; $s.Arguments='\"%~dp0Mo Gara.vbs\" /an'; $s.WorkingDirectory='%~dp0'; $s.Save()"
echo Da cai: phan mem Gara tu chay ngam khi bat may.
echo.
echo XONG. Doi khoang 1 phut, tren trang Cloudflare tunnel se bao HEALTHY.
echo Nho dat Public Hostname tro ve: HTTP  localhost:3001
echo QUAN TRONG: doi mat khau cac tai khoan (khong dung 123456) truoc khi gui link cho nguoi khac.
pause
exit /b

:go_bo
"%CF%" service uninstall
del "%ProgramData%\Microsoft\Windows\Start Menu\Programs\StartUp\Gara O to (chay ngam).lnk" >nul 2>&1
echo Da go duong ham Cloudflare va tu chay Gara khi bat may.
pause
