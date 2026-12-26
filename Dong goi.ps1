# Dong goi phan mem thanh 1 file zip chay duoc tren may KHONG cai Node.js / npm:
#   - kem node.exe (thu muc node\), thu vien server (node_modules), giao dien da build (client\dist)
#   - kem du lieu hien tai (ban sao gara.db + logo/QR) tru khi chay voi -KhongDuLieu
# Cach chay:  chuot phai file nay -> Run with PowerShell
#   hoac:     powershell -ExecutionPolicy Bypass -File "Dong goi.ps1" [-KhongDuLieu] [-Out "D:\GaraOto.zip"]
param(
  [switch]$KhongDuLieu,
  [string]$Out = (Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads\GaraOto.zip')
)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

$nodeExe = (Get-Command node -ErrorAction Stop).Source
if (-not (Test-Path "$root\client\dist\index.html")) { throw 'Chua build giao dien: chay "npm run build" truoc.' }
if (-not (Test-Path "$root\server\node_modules")) { throw 'Chua cai thu vien server: chay "npm --prefix server install" truoc.' }

$stage = Join-Path ([IO.Path]::GetTempPath()) ('gara-pack-' + [guid]::NewGuid().ToString('N'))
$app = Join-Path $stage 'GaraOto'
New-Item -ItemType Directory -Force "$app\node", "$app\server\data", "$app\client" | Out-Null
try {
  Write-Host 'Copy chuong trinh...'
  Copy-Item $nodeExe "$app\node\node.exe"
  foreach ($d in 'src', 'templates', 'node_modules') {
    if (Test-Path "$root\server\$d") {
      robocopy "$root\server\$d" "$app\server\$d" /E /NFL /NDL /NJH /NJS /NP /XF *.log | Out-Null
      if ($LASTEXITCODE -ge 8) { throw "Loi copy server\$d" }
    }
  }
  Copy-Item "$root\server\package.json" "$app\server\"
  robocopy "$root\client\dist" "$app\client\dist" /E /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw 'Loi copy client\dist' }
  foreach ($f in 'Mo Gara.vbs', 'gara.ico', 'Tat Gara.bat', 'HUONG DAN.txt', 'Mo link Internet.vbs', 'Cai ten mien Cloudflare.bat') { Copy-Item -LiteralPath "$root\$f" "$app\" }
  if (Test-Path "$root\cloudflared\cloudflared.exe") {
    New-Item -ItemType Directory -Force "$app\cloudflared" | Out-Null
    Copy-Item "$root\cloudflared\cloudflared.exe" "$app\cloudflared\"
  }

  if (-not $KhongDuLieu) {
    Write-Host 'Sao du lieu (ban chup gara.db, chay duoc ca khi phan mem dang mo)...'
    $src = "$root\server\data\gara.db"
    $dst = "$app\server\data\gara.db"
    & $nodeExe -e "const{DatabaseSync}=require('node:sqlite');const q=String.fromCharCode(39);new DatabaseSync(process.argv[1]).exec('VACUUM INTO '+q+process.argv[2].split(q).join(q+q)+q)" $src $dst
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $dst)) { throw 'Khong sao duoc du lieu gara.db' }
    Get-ChildItem "$root\server\data" -Filter 'invoice-*' | Copy-Item -Destination "$app\server\data\"
    if (Test-Path "$root\server\data\anh-phieu") { Copy-Item -Recurse "$root\server\data\anh-phieu" "$app\server\data\" }
  }

  Write-Host "Nen zip -> $Out"
  if (Test-Path -LiteralPath $Out) { Remove-Item -LiteralPath $Out -Force }
  & "$env:SystemRoot\System32\tar.exe" -a -c -f $Out -C $stage GaraOto
  if ($LASTEXITCODE -ne 0) { throw 'Loi nen zip' }
  $mb = [math]::Round((Get-Item -LiteralPath $Out).Length / 1MB, 1)
  Write-Host "XONG: $Out ($mb MB)" -ForegroundColor Green
}
finally {
  Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
}
