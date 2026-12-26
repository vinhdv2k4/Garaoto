# Mo hop thoai "Chon file" cua Windows tren chinh may nay, in ra duong dan file da chon (JSON)
param([string]$StartPath, [string]$Title)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object Windows.Forms.OpenFileDialog
$dlg.Title = if ($Title) { $Title } else { 'Chọn file Excel tồn kho để viết tiếp' }
$dlg.Filter = 'File Excel (*.xlsx)|*.xlsx'
$dir = if ($StartPath) { Split-Path -Parent $StartPath } else { '' }
if (-not $dir -or -not (Test-Path -LiteralPath $dir)) {
  try { $dir = (New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path } catch { $dir = [Environment]::GetFolderPath('Desktop') }
}
$dlg.InitialDirectory = $dir
# Cua so chu an, luon nam tren cung -> hop thoai khong bi khuat sau phan mem
$owner = New-Object Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; FormBorderStyle = 'None'; StartPosition = 'CenterScreen'; Width = 10; Height = 10 }
$owner.Show(); $owner.Show(); $owner.Activate()
$ok = $dlg.ShowDialog($owner) -eq 'OK'
$owner.Close()
@{ path = $(if ($ok) { $dlg.FileName } else { '' }) } | ConvertTo-Json -Compress
