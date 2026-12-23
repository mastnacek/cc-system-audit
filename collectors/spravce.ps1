# spravce.ps1 - asks Windows (UAC) to run windows.ps1 with administrator rights, once for all steps that need them.
# Runs as the ordinary user on stdin; the plugin prepends $Skript (path of windows.ps1) and $Kroky (step ids). ASCII only.
# Only the collector gets the rights, never the agent: the elevated process checks the script's SHA-256 before it runs it,
# writes the evidence into a new folder that only administrators can write and this user can read, and ends.
# Prints: SPUSTENO <pid> <folder> | UZ-SPRAVCE | ODMITNUTO <reason>
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$me = [Security.Principal.WindowsIdentity]::GetCurrent()
if (([Security.Principal.WindowsPrincipal]$me).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { 'UZ-SPRAVCE' } else {
  # Leftovers of an audit that was not finished.
  Get-ChildItem -LiteralPath $env:ProgramData -Directory -Filter 'cc-system-audit-*' -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^cc-system-audit-[0-9a-f]{32}$' -and $_.CreationTime -lt (Get-Date).AddHours(-1) } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
  function Quote([string]$t) { "'" + $t.Replace("'", "''") + "'" }
  $hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($Skript))) -replace '-'
  $dir = Join-Path $env:ProgramData ('cc-system-audit-' + [guid]::NewGuid().ToString('N'))
  # No double quote may appear below: the whole text is one quoted argument.
  $cmd = @(
    "`$ErrorActionPreference='Stop'"
    "`$b=[IO.File]::ReadAllBytes($(Quote $Skript))"
    "if((([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash(`$b))) -replace '-') -ne '$hash'){exit 9}"
    "`$d=$(Quote $dir)"
    "if(Test-Path -LiteralPath `$d){exit 8}"
    "`$s=New-Object Security.AccessControl.DirectorySecurity"
    "`$s.SetAccessRuleProtection(`$true,`$false)"
    "foreach(`$r in 'S-1-5-32-544|FullControl','S-1-5-18|FullControl','$($me.User.Value)|ReadAndExecute, Delete'){`$p=`$r.Split('|');`$s.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule((New-Object Security.Principal.SecurityIdentifier(`$p[0])),`$p[1],'ContainerInherit, ObjectInherit','None','Allow')))}"
    "[void][IO.Directory]::CreateDirectory(`$d,`$s)"
    # The administrator may be another account; the audit is about this one.
    "`$env:USERNAME=$(Quote $env:USERNAME);`$env:USERPROFILE=$(Quote $env:USERPROFILE);`$env:APPDATA=$(Quote $env:APPDATA);`$env:LOCALAPPDATA=$(Quote $env:LOCALAPPDATA)"
    "`$t=[Text.Encoding]::ASCII.GetString(`$b)"
    "`$o=[Console]::Out"
    "foreach(`$k in $(($Kroky | ForEach-Object { Quote $_ }) -join ',')){`$w=New-Object IO.StreamWriter((Join-Path `$d (`$k+'.tmp')),`$false,(New-Object Text.UTF8Encoding(`$false)));[Console]::SetOut(`$w);try{&([scriptblock]::Create('`$Krok='''+`$k+''';`$UserSid=''$($me.User.Value)'';'+[char]10+`$t))|Out-Null}catch{};[Console]::SetOut(`$o);`$w.Close();Rename-Item -LiteralPath (Join-Path `$d (`$k+'.tmp')) -NewName (`$k+'.txt')}"
  ) -join ';'
  try {
    $p = Start-Process "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Verb RunAs -WindowStyle Hidden -PassThru -ArgumentList "-NoProfile -NonInteractive -Command `"$cmd`""
    "SPUSTENO $($p.Id) $dir"
  } catch { "ODMITNUTO $($_.Exception.Message -replace '[\r\n]+', ' ')" }
}
