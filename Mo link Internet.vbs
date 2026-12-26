' Mo link Internet TAM THOI cho phan mem Gara (khong can ten mien, mien phi - Cloudflare Quick Tunnel).
'  - Tu mo Gara neu chua chay, roi tao link dang https://xxxx.trycloudflare.com
'  - Link duoc copy san vao clipboard -> dan (Ctrl+V) gui qua Zalo cho nguoi can vao.
'  - Link DOI moi lan tat/bat lai. Muon link co dinh -> dung ten mien (file "Cai ten mien Cloudflare.bat").
'  - Tat link: chay "Tat Gara.bat" (tat ca Gara va link).
Option Explicit
Dim sh, fso, root, exe, logf, link, i
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(WScript.ScriptFullName)
exe = root & "\cloudflared\cloudflared.exe"
logf = root & "\cloudflared\quick.log"

If Not fso.FileExists(exe) Then
  MsgBox "Thieu file " & exe, vbCritical, "Gara"
  WScript.Quit 1
End If

Function QuickRunning()
  Dim p
  QuickRunning = False
  For Each p In GetObject("winmgmts:").ExecQuery("SELECT CommandLine FROM Win32_Process WHERE Name='cloudflared.exe'")
    If InStr(1, p.CommandLine & "", "--url", 1) > 0 Then QuickRunning = True
  Next
End Function

Function FindLink()
  Dim re, m, txt
  FindLink = ""
  If Not fso.FileExists(logf) Then Exit Function
  On Error Resume Next
  txt = fso.OpenTextFile(logf, 1).ReadAll
  On Error GoTo 0
  Set re = New RegExp
  re.Pattern = "https://[a-z0-9-]+\.trycloudflare\.com"
  re.IgnoreCase = True
  Set m = re.Execute(txt)
  If m.Count > 0 Then FindLink = m(m.Count - 1).Value
End Function

' 1) Dam bao Gara dang chay (Mo Gara.vbs se mo luon trinh duyet tren may nay)
sh.Run "wscript.exe """ & root & "\Mo Gara.vbs""", 1, True

' 2) Bat duong ham neu chua co
If Not QuickRunning() Then
  If fso.FileExists(logf) Then fso.DeleteFile logf, True
  sh.Run "cmd /c """"" & exe & """ tunnel --no-autoupdate --url http://localhost:3001 > """ & logf & """ 2>&1""", 0, False
End If

' 3) Doi link xuat hien trong log (toi da ~40 giay)
For i = 1 To 80
  link = FindLink()
  If link <> "" Then Exit For
  WScript.Sleep 500
Next

If link = "" Then
  Dim txt
  txt = ""
  On Error Resume Next
  txt = fso.OpenTextFile(logf, 1).ReadAll
  On Error GoTo 0
  If InStr(txt, "429") > 0 Then
    MsgBox "Cloudflare tam chan vi tao link qua nhieu lan. Doi 10-15 phut roi thu lai.", vbExclamation, "Gara"
    WScript.Quit 1
  End If
  MsgBox "Chua tao duoc link. Kiem tra mang Internet roi thu lai." & vbCrLf & "Chi tiet loi: " & logf, vbCritical, "Gara"
  WScript.Quit 1
End If

' Copy vao clipboard
sh.Run "cmd /c echo|set /p=" & link & "|clip", 0, True
MsgBox "Link vao Gara tu bat ky dau (da copy san, chi can Ctrl+V de gui):" & vbCrLf & vbCrLf & link & vbCrLf & vbCrLf & _
  "- May nay phai bat va khong duoc Sleep." & vbCrLf & _
  "- Link se DOI neu tat/bat lai." & vbCrLf & _
  "- Tat link: chay 'Tat Gara.bat'.", vbInformation, "Gara - Link Internet"
