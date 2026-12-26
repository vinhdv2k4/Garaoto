# Cap nhat truc tiep vao 1 file Excel co san bang chinh Excel (COM):
#  - file DANG MO trong Excel: ghi vao cua so dang mo roi Save (khong can dong file)
#  - file DANG DONG: mo ngam (an), ghi, Save, dong
# Giu nguyen dinh dang / anh / cac sheet khac cua file.
#
# Payload (JSON, UTF-8):
#  { action: "invoice", path, tempFile, sheetNames: [...] }  -> them/thay cac sheet phieu sua chua (copy lan luot tu tempFile)
#  { action: "summary", path, templateFile, orders: [...] }  -> them dong vao sheet bien so trong file tong hop
#     order: { code, plateKey, plateSheet, replace, rows: [[dateISO, plate, unit, desc, qty, price, note], ...] }
#  { action: "stock", path, number, date, payment, rows: [[ten, dvt, sl, gia, ghiCaKhiTrung], ...] } -> viet tiep vao file tong hop ton kho
#  { action: "stock-check", ...nhu tren }                     -> chi xem mon nao da co trong file, khong ghi
#  { action: "stock-out", path, backup, sheet, col: {code,name,close}, cells: [{ row, code, name, before, after }] } -> ghi cot "Tồn cuối" (so sach)
param([string]$PayloadPath)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$p = Get-Content -Raw -Encoding UTF8 -LiteralPath $PayloadPath | ConvertFrom-Json
$result = @{ ok = $true; wasOpen = $false; created = $false; added = @(); skipped = @() }

$xl = $null          # Excel dang chua workbook dich
$ownXl = $false      # Excel do script tu mo (an) -> phai Quit
$wb = $null
$oldAlerts = $true
$oldScreen = $true
$isCheck = $p.action -eq 'stock-check'   # chi xem, khong ghi / khong luu

function Norm([string]$s) { ($s + '').ToUpper() -replace '[^0-9A-Z]', '' }
function NameKey([string]$s) { ($s + '').Normalize([Text.NormalizationForm]::FormC).ToUpperInvariant() -replace '[\s\p{P}]', '' }
function Release($o) { if ($o) { try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($o) } catch {} } }

function SafeText($v) {
  $s = [string]$v
  if ($s -match '^[=+\-@]') { return "'" + $s }  # tranh Excel hieu la cong thuc
  return $s
}

function FindSheetByKey($book, [string]$key) {
  foreach ($s in $book.Worksheets) { if ((Norm $s.Name) -eq $key) { return $s } }
  return $null
}

function FindSheetByName($book, [string]$name) {
  foreach ($s in $book.Worksheets) { if ($s.Name.Trim() -ieq $name.Trim()) { return $s } }
  return $null
}

try {
  $full = [IO.Path]::GetFullPath($p.path)
  $exists = Test-Path -LiteralPath $full

  # 1) File dang mo trong Excel?
  try { $running = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application') } catch { $running = $null }
  if ($running) {
    foreach ($w in $running.Workbooks) { if ($w.FullName -ieq $full) { $wb = $w; $xl = $running; break } }
  }
  if ($wb) {
    $result.wasOpen = $true
    if ($wb.ReadOnly -and -not $isCheck) { throw 'READONLY' }
  } else {
    Release $running
    # 2) File dang dong: kiem tra khong bi khoa boi chuong trinh/cua so Excel khac
    if ($exists -and -not $isCheck) {
      try { $fs = [IO.File]::Open($full, 'Open', 'ReadWrite', 'None'); $fs.Close() } catch { throw 'LOCKED' }
    }
    $xl = New-Object -ComObject Excel.Application
    $ownXl = $true
    $xl.Visible = $false
    $xl.DisplayAlerts = $false
    $xl.AskToUpdateLinks = $false
    if ($exists) {
      $wb = $xl.Workbooks.Open($full, 0, $isCheck)
      if ($wb.ReadOnly -and -not $isCheck) { throw 'LOCKED' }
    } else {
      $wb = $xl.Workbooks.Add()
      $result.created = $true
    }
  }

  $oldAlerts = $xl.DisplayAlerts
  $oldScreen = $xl.ScreenUpdating
  $xl.DisplayAlerts = $false
  $xl.ScreenUpdating = $false
  # COM dung dinh dang so theo ngon ngu cua Excel (tieng Viet: dau nghin la ".") -> lay dau nghin cua chinh Excel
  $moneyFmt = "#" + $xl.International(4) + "##0"
  $blank = if ($result.created) { $wb.Worksheets.Item(1) } else { $null }

  if ($p.action -eq 'invoice') {
    # ---- Them (hoac thay) sheet phieu sua chua ----
    $src = $xl.Workbooks.Open([IO.Path]::GetFullPath($p.tempFile), 0, $true)
    $i = 0
    foreach ($name in $p.sheetNames) {
      $i++
      $old = FindSheetByName $wb $name
      $last = $wb.Worksheets.Item($wb.Worksheets.Count)
      $src.Worksheets.Item($i).Copy([Type]::Missing, $last)
      $new = $wb.Worksheets.Item($last.Index + 1)
      if ($old) { $old.Delete(); $result.skipped += "Đã thay sheet cũ '$name'" }
      $new.Name = $name
      $result.added += $name
    }
    $src.Close($false); Release $src
    if ($blank) { $blank.Delete(); $blank = $null }
    if ($result.wasOpen) { $new.Activate() }
  }
  elseif ($p.action -eq 'summary') {
    # ---- Them dong vao sheet bien so cua file tong hop ----
    $tpl = $null
    foreach ($o in $p.orders) {
      $ws = FindSheetByKey $wb $o.plateKey
      if (-not $ws) {
        # Chua co sheet cho xe nay: copy sheet trong (tieu de + dong TONG CONG) tu file mau
        if (-not $tpl) { $tpl = $xl.Workbooks.Open([IO.Path]::GetFullPath($p.templateFile), 0, $true) }
        $tsheet = FindSheetByKey $tpl $o.plateKey
        $last = $wb.Worksheets.Item($wb.Worksheets.Count)
        $tsheet.Copy([Type]::Missing, $last)
        $ws = $wb.Worksheets.Item($last.Index + 1)
        try { $ws.Name = $o.plateSheet } catch {}
        $result.skipped += "Tạo sheet mới cho xe $($o.plateSheet)"
      }

      # Phieu da co trong sheet? (ma phieu nam o cot GHI CHU dong dau)
      $hit = $ws.Columns.Item(8).Find($o.code, [Type]::Missing, -4163, 2)  # xlValues, xlPart
      if ($hit) {
        if (-not $o.replace) { $result.skipped += "$($o.code) đã có trong sheet $($ws.Name)"; continue }
        $start = $hit.Row
        $end = $start
        while ($true) {
          $r = $end + 1
          $a = ($ws.Cells.Item($r, 1).Text + '').Trim()
          $d = ($ws.Cells.Item($r, 4).Text + '').Trim()
          if ($a -ne '' -or $d -eq '') { break }
          $end = $r
        }
        [void]$ws.Range("A$($start):A$($end)").EntireRow.Delete()
      }

      # Dong cuoi co du lieu (xet cot A, D, G)
      $last = 1
      foreach ($c in 1, 4, 7) {
        $r = $ws.Cells.Item($ws.Rows.Count, $c).End(-4162).Row  # xlUp
        if ($r -gt $last) { $last = $r }
      }
      $n = @($o.rows).Count
      $totalRow = $null
      if ((($ws.Cells.Item($last, 1).Text + '').Trim()) -match '^TỔNG CỘNG$') {
        $totalRow = $last
        [void]$ws.Range("A$($last):A$($last + $n - 1)").EntireRow.Insert()
        $first = $last
        $totalRow = $last + $n
      } else {
        $first = $last + 1
      }

      $i = 0
      foreach ($row in $o.rows) {
        $r = $first + $i
        $rng = $ws.Range("A$($r):H$($r)")
        [void]$rng.ClearContents()
        $rng.Font.Name = 'Times New Roman'
        $rng.Font.Size = 14
        $rng.Font.Bold = $false
        $rng.Borders.LineStyle = 1
        $rng.Borders.Weight = 2
        $rng.VerticalAlignment = -4108
        if ($row[0]) {
          $ws.Cells.Item($r, 1).Value2 = ([datetime]::ParseExact($row[0], 'yyyy-MM-dd', $null)).ToOADate()
          $ws.Cells.Item($r, 1).NumberFormat = 'dd/mm/yyyy'
          $ws.Cells.Item($r, 1).HorizontalAlignment = -4108
        }
        if ($row[1]) { $ws.Cells.Item($r, 2).Value2 = [string](SafeText $row[1]) }
        if ($row[2]) { $ws.Cells.Item($r, 3).Value2 = [string](SafeText $row[2]) }
        $ws.Range("B$($r):C$($r)").Font.Bold = $true
        $ws.Range("B$($r):C$($r)").HorizontalAlignment = -4108
        $ws.Cells.Item($r, 4).Value2 = [string](SafeText $row[3])
        $ws.Cells.Item($r, 4).WrapText = $true
        if ($null -ne $row[4]) { $ws.Cells.Item($r, 5).Value2 = [double]$row[4] }
        if ($null -ne $row[5]) { $ws.Cells.Item($r, 6).Value2 = [double]$row[5] }
        $ws.Cells.Item($r, 7).Formula = "=E$($r)*F$($r)"
        $ws.Range("E$($r):G$($r)").NumberFormat = $moneyFmt
        $ws.Range("E$($r):G$($r)").HorizontalAlignment = -4152
        if ($row[6]) { $ws.Cells.Item($r, 8).Value2 = [string](SafeText $row[6]) }
        $i++
      }
      if ($totalRow) { $ws.Cells.Item($totalRow, 7).Formula = "=SUM(G7:G$($totalRow - 1))" }
      $result.added += "$($o.code) → sheet $($ws.Name) (dòng $first)"
      if ($result.wasOpen) { $ws.Activate(); [void]$ws.Cells.Item($first, 1).Select() }
    }
    if ($tpl) { $tpl.Close($false); Release $tpl }
    if ($blank) { $blank.Delete(); $blank = $null }
  }
  elseif ($isCheck -or $p.action -eq 'stock') {
    # ---- Tong hop ton kho: viet tiep vat tu cua 1 hoa don mua ngay duoi dong hang cuoi cung ----
    # Cot lay theo tieu de cua chinh file: [so HD / ma hang] [ngay]? [Ten hang] [ĐVT] [so luong] [don gia] ... [Xuat kho]? [Cuoi ky]? [So HD]? [Thanh toan]?
    # File co cot ma hang VT26745, VT26746... (khong co cot ngay) -> danh ma tiep theo, so HD ghi vao cot "Số HĐ" ben phai
    $ws = $null
    foreach ($s in $wb.Worksheets) {
      $h = $s.Range('A1:AN10').Value2
      $cName = 0; $cCode = 0; $cOut = 0; $cEnd = 0; $cPay = 0; $cInv = 0; $hRow = 0
      for ($i = 1; $i -le 10; $i++) {
        for ($j = 1; $j -le 40; $j++) {
          $t = NameKey ([string]$h[$i, $j])
          if (-not $cName -and $t -match '^TÊN(HÀNG|VẬTTƯ|VT|PHỤTÙNG)') { $cName = $j; $hRow = $i }
          elseif (-not $cCode -and $t -match '^(MÃHÀNG|MÃVẬTTƯ|MÃVT|SỐHÓAĐƠN|SỐHĐ)$') { $cCode = $j }
          elseif (-not $cOut -and $t -match '^XUẤTKHO$') { $cOut = $j }
          elseif (-not $cEnd -and $t -match '^CUỐIKỲ$') { $cEnd = $j }
          elseif (-not $cInv -and $cCode -and $t -match '^(SỐHÓAĐƠN|SỐHĐ)$') { $cInv = $j }
          elseif (-not $cPay -and $t -match '^(HÌNHTHỨC)?THANHTOÁN$') { $cPay = $j }
        }
      }
      if ($cName -and (NameKey ([string]$h[$hRow, ($cName + 1)])) -match '^(ĐVT|ĐƠNVỊTÍNH|ĐƠNVỊ)$') { $ws = $s; break }
    }
    if (-not $ws) { throw 'NOHEADER' }
    $cQty = $cName + 2
    $cPrice = $cName + 3
    if (-not $cCode -or $cCode -ge $cName) { $cCode = if ($cName -gt 1) { $cName - 1 } else { 0 } }
    $cDate = if ($cCode -and $cName - $cCode -eq 2) { $cCode + 1 } else { 0 }
    if ($cOut -le $cPrice) { $cOut = 0 }
    if ($cEnd -le $cPrice) { $cEnd = 0 }
    if ($cInv -le $cPrice) { $cInv = 0 }
    $cLast = [Math]::Max([Math]::Max($cPrice + 1, $cOut + 1), $cEnd)

    # Doc ca bang 1 lan (dung ca khi dang loc / an dong); dong cuoi = dong cuoi cung co ten hang
    $used = $ws.UsedRange
    $bottom = [Math]::Max($used.Row + $used.Rows.Count - 1, $hRow + 1)
    $v = $ws.Range($ws.Cells.Item(1, 1), $ws.Cells.Item($bottom, [Math]::Max($cLast, $cInv))).Value2
    $last = $hRow
    $byName = @{}
    $codes = @{}
    $lastCode = ''
    for ($i = $hRow + 1; $i -le $bottom; $i++) {
      $k = NameKey ([string]$v[$i, $cName])
      if ($k) { $last = $i; if (-not $byName[$k]) { $byName[$k] = New-Object Collections.ArrayList }; [void]$byName[$k].Add($i) }
      if ($k -and $cCode -and -not $cDate) {
        $t = ([string]$v[$i, $cCode]).Trim().ToUpperInvariant()
        if ($t -match '^\p{L}+\d+$') { $codes[$t] = $true; $lastCode = $t }
      }
    }
    # Ma hang tiep theo: ma cua dong cuoi + 1, bo qua ma da dung o dong khac
    function NextCode {
      $m = [regex]::Match($script:lastCode, '^(\p{L}+)(\d+)$')
      $num = [long]$m.Groups[2].Value
      do { $num++; $c = $m.Groups[1].Value + $num.ToString('D' + $m.Groups[2].Length) } while ($script:codes[$c])
      $script:codes[$c] = $true
      $script:lastCode = $c
      return $c
    }
    # Them 1 cot moi ngay sau cot cuoi cung dang co chu (tieu de giong cot "Tên hàng")
    function AddColumn([string]$title) {
      $hit = $ws.Cells.Find('*', $ws.Cells.Item(1, 1), -4163, 2, 2, 2)  # xlValues, xlPart, xlByColumns, xlPrevious
      $c = [Math]::Max($hit.Column, $cLast) + 1
      [void]$ws.Cells.Item($hRow, $cName).MergeArea.Copy($ws.Cells.Item($hRow, $c))
      $ws.Cells.Item($hRow, $c).Value2 = $title
      if ($ws.Columns.Item($c).ColumnWidth -lt 16) { $ws.Columns.Item($c).ColumnWidth = 16 }
      return $c
    }
    $useCode = [bool]$lastCode
    $noKey = ([string]$p.number).Trim() -replace '^0+', ''
    $taken = @{}

    # Mon da ghi roi = cung so HD + ten hang (de bam 2 lan khong bi trung). 1 hoa don co the co 2 dong cung ten
    # -> luot 1 ghep dong cung gia, luot 2 ghep phan con lai
    $rows = @($p.rows)
    $found = New-Object 'object[]' $rows.Count
    foreach ($pass in 1, 2) {
      for ($x = 0; $x -lt $rows.Count; $x++) {
        if ($found[$x] -or -not $cCode -or -not $noKey) { continue }
        $row = $rows[$x]
        foreach ($i in $byName[(NameKey ([string]$row[0]))]) {
          if (-not $i -or $taken[$i]) { continue }
          $code = ([string]$v[$i, $cCode]).Trim()
          $g = [double]($v[$i, $cPrice] -as [double])
          $samePrice = [Math]::Abs($g - [double]$row[3]) -le 0.02 * $g
          $inv = if ($cInv) { ([string]$v[$i, $cInv]).Trim() } else { '' }
          if (((($code -replace '^0+', '') -eq $noKey) -or (($inv -replace '^0+', '') -eq $noKey)) -and ($pass -eq 2 -or $samePrice)) { $taken[$i] = $true; $found[$x] = @{ row = $i }; break }
        }
      }
    }

    if ($isCheck) {
      $result.found = @($found | ForEach-Object { if ($_) { $_ } else { @{ row = 0 } } })
      $result.sheet = $ws.Name
      $result.nextRow = $last + 1
      $result.hasDate = [bool]$cDate
      $result.nextCode = if ($useCode) { NextCode } else { '' }
    } else {
      if ($ws.FilterMode) { throw 'FILTER' }
      $todo = @()
      for ($x = 0; $x -lt $rows.Count; $x++) {
        $row = $rows[$x]
        $f = $found[$x]
        if ($f -and -not $row[4]) { $result.skipped += "$($row[0]) (đã có của HĐ $($p.number))"; continue }
        $todo += , $row
      }
      $n = $todo.Count
      $first = $last + 1
      if ($n) {
        # Duoi dong hang cuoi con dong tong ("Số dòng = ...") -> chen them dong, day dong tong xuong
        $below = $false
        if ($first -le $bottom) { for ($j = 1; $j -le $cLast; $j++) { if (([string]$v[$first, $j]).Trim()) { $below = $true } } }
        if ($below) { [void]$ws.Range("A$($first):A$($first + $n - 1)").EntireRow.Insert() }
        $fmtRow = if ($last -gt $hRow + 1) { $last } else { 0 }
        if ($useCode -and $noKey -and -not $cInv) { $cInv = AddColumn 'Số HĐ' }
        $cNo = if ($useCode) { $cInv } else { $cCode }
        $pay = ([string]$p.payment).Trim()
        if ($pay -and -not $cPay) {
          # File chua co cot "Thanh toán" -> them vao ngay sau cot cuoi cung dang co chu
          $cPay = AddColumn 'Thanh toán'
        }
        $r = $first - 1
        foreach ($row in $todo) {
          $r++
          $rng = $ws.Range($ws.Cells.Item($r, 1), $ws.Cells.Item($r, $cLast))
          if ($fmtRow) {
            # Lay dinh dang (vien, font, kieu so) cua dong hang cuoi hien co
            [void]$ws.Range($ws.Cells.Item($fmtRow, 1), $ws.Cells.Item($fmtRow, $cLast)).Copy($rng)
            $ws.Rows.Item($r).RowHeight = $ws.Rows.Item($fmtRow).RowHeight
            [void]$rng.ClearContents()
            $rng.Interior.ColorIndex = -4142
          } else {
            $rng.Font.Name = 'Times New Roman'
            $rng.Font.Size = 12
            $ws.Range($ws.Cells.Item($r, [Math]::Max($cCode, 1)), $ws.Cells.Item($r, $cLast)).Borders.LineStyle = 1
          }
          if ($useCode) {
            $ws.Cells.Item($r, $cCode).Value2 = [string](NextCode)
            if ($cNo) { [void]$ws.Cells.Item($r, $cName + 1).Copy($ws.Cells.Item($r, $cNo)); [void]$ws.Cells.Item($r, $cNo).ClearContents() }
          }
          if ($cNo) {
            if ($noKey -match '^\d{1,15}$') { $ws.Cells.Item($r, $cNo).Value2 = [double]$noKey }
            elseif ($p.number) { $ws.Cells.Item($r, $cNo).Value2 = [string](SafeText $p.number) }
          }
          if ($cDate -and $p.date) {
            # Ghi dang chu "30/11/2026" giong cac dong nhap tay trong file
            $ws.Cells.Item($r, $cDate).NumberFormat = '@'
            $ws.Cells.Item($r, $cDate).Value2 = [string](([datetime]::ParseExact($p.date, 'yyyy-MM-dd', $null)).ToString('dd/MM/yyyy', [Globalization.CultureInfo]::InvariantCulture))
          }
          $ws.Cells.Item($r, $cName).Value2 = [string](SafeText $row[0])
          if ($row[1]) { $ws.Cells.Item($r, $cName + 1).Value2 = [string](SafeText $row[1]) }
          if ($null -ne $row[2]) {
            $ws.Cells.Item($r, $cQty).Value2 = [double]$row[2]
            if ([double]$row[2] % 1 -ne 0) { $ws.Cells.Item($r, $cQty).NumberFormat = 'General' }
            # Hang moi nhap: chua xuat, cuoi ky = so luong nhap (giong cac dong tren)
            if ($cOut) { $ws.Cells.Item($r, $cOut).Value2 = 0; $ws.Cells.Item($r, $cOut + 1).Value2 = 0 }
            if ($cEnd) { $ws.Cells.Item($r, $cEnd).Value2 = [double]$row[2] }
          }
          if ($null -ne $row[3]) { $ws.Cells.Item($r, $cPrice).Value2 = [double]$row[3] }
          if ($pay) {
            [void]$ws.Cells.Item($r, $cName + 1).Copy($ws.Cells.Item($r, $cPay))
            $ws.Cells.Item($r, $cPay).Value2 = [string](SafeText $pay)
          }
        }
        $result.added += "$n dòng (dòng $first–$r, sheet $($ws.Name))"
        if ($result.wasOpen) { $ws.Activate(); [void]$ws.Range($ws.Cells.Item($first, [Math]::Max($cCode, 1)), $ws.Cells.Item($r, $cPrice)).Select() }
      }
    }
    if ($blank) { $blank = $null }
  }
  elseif ($p.action -eq 'stock-out') {
    # ---- So sach: ghi so con lai vao cot "Tồn cuối". Kiem tra het roi moi ghi, lech 1 o la khong ghi gi ----
    $ws = FindSheetByName $wb $p.sheet
    if (-not $ws) { throw 'CHANGED' }
    foreach ($c in $p.cells) {
      if ((NameKey ([string]$ws.Cells.Item($c.row, $p.col.name).Value2)) -ne (NameKey $c.name)) { throw 'CHANGED' }
      if ($p.col.code -and ([string]$ws.Cells.Item($c.row, $p.col.code).Value2).Trim() -ne $c.code) { throw 'CHANGED' }
      $now = ([string]$ws.Cells.Item($c.row, $p.col.close).Value2).Trim()
      if ($null -eq $c.before) { if ($now) { throw 'CHANGED' } }
      else {
        $n = $ws.Cells.Item($c.row, $p.col.close).Value2
        if ($n -is [double]) { if ([Math]::Abs($n - [double]$c.before) -gt 0.001) { throw 'CHANGED' } } elseif (-not $now) { throw 'CHANGED' }
      }
    }
    $wb.SaveCopyAs($p.backup)
    foreach ($c in $p.cells) {
      $cell = $ws.Cells.Item($c.row, $p.col.close)
      $cell.Value2 = [double]$c.after
      # Boi vang dong vua tru (tu ma hang den ton cuoi) de de kiem tra lai
      $ws.Range($ws.Cells.Item($c.row, [Math]::Max($p.col.code, 1)), $cell).Interior.Color = 65535
      if ([double]$c.after % 1 -ne 0) { $cell.NumberFormat = 'General' }
    }
    $result.added += "$(@($p.cells).Count) dòng"
  }
  else { throw "Unknown action $($p.action)" }

  $xl.ScreenUpdating = $oldScreen
  $xl.DisplayAlerts = $oldAlerts
  if ($isCheck) { } elseif ($result.created) { $wb.SaveAs($full, 51) } else { $wb.Save() }
}
catch {
  $result.ok = $false
  $m = $_.Exception.Message
  $code = if ($_.Exception.HResult) { '0x{0:X8}' -f $_.Exception.HResult } else { '' }
  if ($m -eq 'LOCKED') { $result.error = 'File đang bị khóa (mở ở cửa sổ Excel khác hoặc chương trình khác). Hãy đóng file đó rồi thử lại.' }
  elseif ($m -eq 'READONLY') { $result.error = 'File đang mở ở chế độ chỉ đọc (Read-Only) trong Excel. Hãy mở lại bình thường rồi thử lại.' }
  elseif ($m -eq 'NOHEADER') { $result.error = 'File này không có bảng tồn kho (không thấy cột "Tên hàng" và "ĐVT" cạnh nhau ở đầu trang). Hãy chọn file khác.' }
  elseif ($m -eq 'CHANGED') { $result.error = 'File tồn kho trong Excel đang khác với lúc đọc (có thể vừa sửa mà chưa lưu). Hãy bấm Lưu trong Excel, rồi bấm "Đọc lại" ở đây. Chưa ghi gì vào file.' }
  elseif ($m -eq 'FILTER') { $result.error = 'File đang bật lọc (Filter). Hãy bỏ lọc trong Excel rồi ghi lại.' }
  elseif ($code -in '0x800AC472', '0x80010001', '0x8001010A') { $result.error = 'Excel đang bận (có thể đang gõ dở trong một ô hoặc đang mở hộp thoại). Bấm Enter/Esc trong Excel rồi thử lại.' }
  elseif ($code -eq '0x80040154') { $result.error = 'Máy chưa cài Microsoft Excel.' }
  else { $result.error = "Lỗi Excel: $m $code (dòng $($_.InvocationInfo.ScriptLineNumber))" }
  try { if ($xl) { $xl.ScreenUpdating = $oldScreen; $xl.DisplayAlerts = $oldAlerts } } catch {}
}
finally {
  if ($ownXl -and $xl) {
    try { if ($wb) { $wb.Close($false) } } catch {}
    try { $xl.Quit() } catch {}
  }
  Release $wb
  Release $xl
  [GC]::Collect()
}

$result | ConvertTo-Json -Compress -Depth 5
