' Mo phan mem Gara: bam dup file nay (hoac loi tat "Gara O to" tren Desktop).
'  - Neu server chua chay: chay ngam (khong hien cua so den), ghi log vao server\data\server.log
'  - Doi server san sang roi mo http://localhost:3001 dang cua so app rieng (Edge/Chrome --app)
'  - Tu tao bieu tuong "Gara O to" tren Desktop (icon gara.ico)
' Khong can go lenh npm. Ban nen zip (co thu muc node\) chay duoc ca tren may chua cai Node.js.
Option Explicit
Dim sh, fso, root, url, i
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(WScript.ScriptFullName)
url = "http://localhost:3001"

Function ServerUp()
  Dim http
  ServerUp = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 1000, 1000, 1000, 1000
  http.Open "GET", url & "/", False
  http.Send
  If Err.Number = 0 Then If http.Status = 200 Then ServerUp = True
  On Error GoTo 0
End Function

' Bam dup file .vbs ngay trong file zip: Windows chi chep rieng file nay ra thu muc tam -> thieu het chuong trinh
If Not fso.FolderExists(root & "\server") Then
  MsgBox "Ban dang mo phan mem ngay trong file zip." & vbCrLf & vbCrLf & _
    "Hay chuot phai file GaraOto.zip -> Extract All (Giai nen tat ca) ra o D: hoac C:," & vbCrLf & _
    "roi mo thu muc GaraOto vua giai nen va bam dup 'Mo Gara.vbs'.", vbExclamation, "Gara"
  WScript.Quit 1
End If

' Tao/cap nhat bieu tuong "Gara O to" tren Desktop (tro dung thu muc hien tai, co icon rieng)
Sub TaoLoiTat()
  Dim lnkPath, lnk
  On Error Resume Next
  lnkPath = sh.SpecialFolders("Desktop") & "\Gara O to.lnk"
  If fso.FileExists(lnkPath) Then
    Set lnk = sh.CreateShortcut(lnkPath)
    If InStr(1, lnk.Arguments, WScript.ScriptFullName, 1) > 0 Then Exit Sub
  End If
  Set lnk = sh.CreateShortcut(lnkPath)
  lnk.TargetPath = "wscript.exe"
  lnk.Arguments = """" & WScript.ScriptFullName & """"
  lnk.WorkingDirectory = root
  lnk.Description = "Phan mem quan ly Gara O to"
  If fso.FileExists(root & "\gara.ico") Then lnk.IconLocation = root & "\gara.ico,0"
  lnk.Save
  On Error GoTo 0
End Sub

' Tim Edge (co san tren Windows 10/11), khong co thi tim Chrome
Function TimTrinhDuyet()
  Dim cands, c
  cands = Array( _
    sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe", _
    sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe", _
    sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Microsoft\Edge\Application\msedge.exe", _
    sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Google\Chrome\Application\chrome.exe", _
    sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Google\Chrome\Application\chrome.exe", _
    sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Google\Chrome\Application\chrome.exe")
  TimTrinhDuyet = ""
  For Each c In cands
    If fso.FileExists(c) Then
      TimTrinhDuyet = c
      Exit Function
    End If
  Next
End Function

If Not ServerUp() Then
  If Not fso.FileExists(root & "\client\dist\index.html") Then
    MsgBox "Chua co giao dien (client\dist). Hay chay 'npm run build' 1 lan tren may nay.", vbExclamation, "Gara"
    WScript.Quit 1
  End If
  ' Ban dong goi co san node\node.exe (khong can cai Node.js); neu khong co thi dung Node da cai tren may
  Dim node
  node = "node"
  If fso.FileExists(root & "\node\node.exe") Then node = """" & root & "\node\node.exe"""
  If Not fso.FolderExists(root & "\server\data") Then fso.CreateFolder root & "\server\data"
  sh.CurrentDirectory = root & "\server"
  ' 0 = an cua so, False = khong doi
  sh.Run "cmd /c """ & node & " src\index.js >> data\server.log 2>&1""", 0, False
  For i = 1 To 40
    WScript.Sleep 500
    If ServerUp() Then Exit For
  Next
  If Not ServerUp() Then
    MsgBox "Khong khoi dong duoc server. Xem loi trong file: " & root & "\server\data\server.log", vbCritical, "Gara"
    WScript.Quit 1
  End If
End If

' Tham so /an: chi chay server, khong mo trinh duyet (dung cho tu chay khi bat may)
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "/an" Then WScript.Quit 0
End If

TaoLoiTat

' Mo dang CUA SO APP rieng (khong thanh dia chi, khong tab). Ho so trinh duyet rieng cho Gara
' de cua so tach khoi Edge thuong (dang nhap Gara duoc ghi nho trong ho so nay).
Dim br, prof
br = TimTrinhDuyet()
If br = "" Then
  sh.Run url
Else
  prof = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\GaraOto\app"
  sh.Run """" & br & """ --app=" & url & " --user-data-dir=""" & prof & """ --start-maximized" & _
    " --no-first-run --no-default-browser-check", 1, False
End If
