# windows.ps1 - evidence collector for Windows. READ-ONLY: nothing here changes the system.
# Piped on stdin into Windows PowerShell 5.1; the plugin prepends $Krok='<step>'. ASCII only.
# Output: "@@CHECK <id>", its lines, "@@NA <reason>" where it could not be read; "@@LOCAL <name>" never reaches the model.
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'
# Started from PowerShell 7 the inherited module path breaks 5.1's own modules.
$env:PSModulePath = "$env:ProgramFiles\WindowsPowerShell\Modules;$env:SystemRoot\System32\WindowsPowerShell\v1.0\Modules"
$Oem = [Text.Encoding]::GetEncoding([Globalization.CultureInfo]::CurrentCulture.TextInfo.OEMCodePage)
$Utf = New-Object System.Text.UTF8Encoding $false
# Old console tools write in the OEM code page.
function Invoke-Net { [Console]::OutputEncoding = $Oem; try { & net.exe @args } finally { [Console]::OutputEncoding = $Utf } }
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$Admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
function Out-Row([string]$t) { [Console]::Out.WriteLine(($t -replace '^@@', ' @@')) }
function Out-Na([string]$why) { [Console]::Out.WriteLine('@@NA ' + ($why -replace '[\r\n]+', ' ')) }
# Runs one check; cuts long output and says so; an exception makes the check unavailable, never silently empty.
function Test-Item([string]$id, [scriptblock]$body, [int]$max = 60) {
  [Console]::Out.WriteLine("@@CHECK $id")
  try {
    $rows = @(& $body | ForEach-Object { ([string]$_) -split '\r?\n' } | Where-Object { $_.Trim() -ne '' })
    if ($rows.Count -eq 0) { Out-Row '(prazdny vystup)' }
    $rows | Select-Object -First $max | ForEach-Object { Out-Row $_ }
    if ($rows.Count -gt $max) { Out-Row "(ZKRACENO: ukazano $max z $($rows.Count) radku)" }
  } catch { Out-Na $_.Exception.Message }
}
function Get-Reg([string]$path, [string]$name) { (Get-ItemProperty -LiteralPath $path -ErrorAction SilentlyContinue).$name }
function Get-Programs {
  foreach ($r in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', "$Hkcu\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*") {
    Get-ItemProperty $r | Where-Object { $_.DisplayName } | ForEach-Object { "$($_.DisplayName)`t$($_.DisplayVersion)`t$($_.Publisher)" }
  }
}
# With administrator rights the script may run under another account: the audited user's hive is named then.
$Hkcu = if ($UserSid) { "Registry::HKEY_USERS\$UserSid" } else { 'HKCU:' }
$CV = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'

switch ($Krok) {
  'identita' {
    Test-Item 'system' {
      $o = Get-CimInstance Win32_OperatingSystem -ErrorAction Stop
      "$($o.Caption) $(Get-Reg $CV 'DisplayVersion')"
      "build: 10.0.$(Get-Reg $CV 'CurrentBuild').$(Get-Reg $CV 'UBR')"
      "edice: $(Get-Reg $CV 'EditionID'), architektura: $($o.OSArchitecture)"
      $c = Get-CimInstance Win32_ComputerSystem
      "pocitac: $($c.Name), model: $($c.Manufacturer) $($c.Model), v domene: $($c.PartOfDomain)"
    }
    Test-Item 'uzivatel' { "uzivatel: $env:USERNAME"; "prava spravce pro audit: $(if ($Admin) {'ano'} else {'ne'})" }
    Test-Item 'cas' {
      $o = Get-CimInstance Win32_OperatingSystem -ErrorAction Stop
      "spusteno: $($o.LastBootUpTime.ToString('yyyy-MM-dd HH:mm')), ted: $((Get-Date).ToString('yyyy-MM-dd HH:mm'))"
      "sluzba casu W32Time: $((Get-Service W32Time).Status), zdroj: $(Get-Reg 'HKLM:\SYSTEM\CurrentControlSet\Services\W32Time\Parameters' 'Type') $(Get-Reg 'HKLM:\SYSTEM\CurrentControlSet\Services\W32Time\Parameters' 'NtpServer')"
    }
  }
  'aktualizace' {
    Test-Item 'cekajici' {
      # Windows Update may not answer for minutes, so it is asked in a job with a limit. Offline: what the last check found.
      $job = Start-Job {
        $last = (New-Object -ComObject Microsoft.Update.AutoUpdate).Results.LastSearchSuccessDate
        "Windows naposledy hledaly aktualizace: $(if ($last) { $last.ToString('yyyy-MM-dd HH:mm') + ' UTC' } else { 'neznamo' })"
        if (-not $last -or $last -lt (Get-Date).AddDays(-7)) { 'STARE' }
        $s = (New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher(); $s.Online = $false
        $r = $s.Search('IsInstalled=0 and IsHidden=0')
        "ceka aktualizaci podle posledniho hledani: $($r.Updates.Count) (vysledek $($r.ResultCode), 2 = uspech)"
        foreach ($u in $r.Updates) { "[$(if ($u.MsrcSeverity) {$u.MsrcSeverity} else {'bez zavaznosti'})] $($u.Title)" }
      }
      $fixes = @(Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 5)  # slow too, so it runs while the job waits
      $done = Wait-Job $job -Timeout 60
      $rows = @(Receive-Job $job | ForEach-Object { [string]$_ })
      if (-not $done) { $script:Neuplne = 'Windows Update neodpovedel do 60 s, seznam cekajicich aktualizaci chybi' } elseif ($rows -contains 'STARE') { $script:Neuplne = 'Windows aktualizace dele nez 7 dni nehledaly, seznam muze byt neuplny' }
      $rows | Where-Object { $_ -ne 'STARE' }
      $ubr = Get-Item "$env:SystemRoot\System32\ntoskrnl.exe"
      "sestaveni: 10.0.$(Get-Reg $CV 'CurrentBuild').$(Get-Reg $CV 'UBR'), jadro na disku z $($ubr.LastWriteTime.ToString('yyyy-MM-dd'))"
      'posledni nainstalovane:'
      $fixes | ForEach-Object { "$($_.HotFixID) $($_.Description) $(if ($_.InstalledOn) {$_.InstalledOn.ToString('yyyy-MM-dd')})" }
    }
    if ($script:Neuplne) { Out-Na $script:Neuplne }
    Test-Item 'automaticke' {
      $au = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU'
      "sluzba wuauserv: $((Get-Service wuauserv).Status), spousteni: $((Get-Service wuauserv).StartType)"
      "zasada NoAutoUpdate: $(Get-Reg $au 'NoAutoUpdate'), AUOptions: $(Get-Reg $au 'AUOptions')  (prazdne = nenastaveno)"
      "pozastaveno do: $(Get-Reg 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings' 'PauseUpdatesExpiryTime')  (prazdne = nepozastaveno)"
      "vlastni server WSUS: $(Get-Reg 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' 'WUServer')  (prazdne = neni)"
    }
    Test-Item 'restart' {
      "ceka restart (servicing): $(Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending')"
      "ceka restart (Windows Update): $(Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired')"
    }
  }
  { $_ -in 'zranitelnosti', 'podpora' } {
    [Console]::Out.WriteLine('@@LOCAL programy'); Get-Programs | Sort-Object -Unique | ForEach-Object { Out-Row $_ }
    [Console]::Out.WriteLine('@@LOCAL system')
    Out-Row 'ID=windows'; Out-Row "BUILD=10.0.$(Get-Reg $CV 'CurrentBuild')"; Out-Row "VERSION_ID=$(Get-Reg $CV 'DisplayVersion')"; Out-Row "EDITION=$(Get-Reg $CV 'EditionID')"
  }
  'ochrana' {
    Test-Item 'antivirus' {
      Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | ForEach-Object { "registrovany antivirus: $($_.displayName), stav 0x$('{0:X6}' -f $_.productState)" }
      $d = Get-MpComputerStatus -ErrorAction Stop
      "Defender: ochrana v realnem case $($d.RealTimeProtectionEnabled), antivirus $($d.AntivirusEnabled), chovani $($d.BehaviorMonitorEnabled), ochrana proti zmenam $($d.IsTamperProtected), rezim $($d.AMRunningMode)"
      "databaze z: $($d.AntivirusSignatureLastUpdated.ToString('yyyy-MM-dd HH:mm'))"
      "rychla kontrola: $($d.QuickScanEndTime), uplna kontrola: $($d.FullScanEndTime)  (prazdne = bez zaznamu)"
      'nalezy:'; Get-MpThreat | ForEach-Object { "$($_.ThreatName), aktivni: $($_.IsActive), spusten: $($_.DidThreatExecute)" }; '(konec nalezu)'
    }
    if ($Admin) {
      Test-Item 'oslabeni' {
        $p = Get-MpPreference -ErrorAction Stop
        foreach ($n in 'ExclusionPath', 'ExclusionExtension', 'ExclusionProcess', 'ExclusionIpAddress') { "$n ($(@($p.$n | Where-Object { $_ }).Count)):"; $p.$n }
        "vypnuto: skripty $($p.DisableScriptScanning), stazene $($p.DisableIOAVProtection), cloud MAPS $($p.MAPSReporting), PUA $($p.PUAProtection), sitova ochrana $($p.EnableNetworkProtection), slozky $($p.EnableControlledFolderAccess)"
        "UAC EnableLUA: $(Get-Reg 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' 'EnableLUA'), dotaz: $(Get-Reg 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' 'ConsentPromptBehaviorAdmin')"
        "SmartScreen: $(Get-Reg 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer' 'SmartScreenEnabled'), Secure Boot: $(Confirm-SecureBootUEFI)"
      }
    } else {
      Test-Item 'oslabeni' {
        "UAC EnableLUA: $(Get-Reg 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' 'EnableLUA'), dotaz: $(Get-Reg 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' 'ConsentPromptBehaviorAdmin')"
        "Secure Boot: $(Get-Reg 'HKLM:\SYSTEM\CurrentControlSet\Control\SecureBoot\State' 'UEFISecureBootEnabled')"
      }
      Out-Na 'vyjimky Defenderu precte jen spravce'
    }
    Test-Item 'firewall' {
      Get-NetFirewallProfile -PolicyStore ActiveStore -ErrorAction Stop | ForEach-Object { "$($_.Name): zapnuto $($_.Enabled), prichozi $($_.DefaultInboundAction), odchozi $($_.DefaultOutboundAction)" }
      "aktivni sit: $((Get-NetConnectionProfile | ForEach-Object { "$($_.InterfaceAlias) = $($_.NetworkCategory)" }) -join ', ')"
    }
  }
  'ucty' {
    Test-Item 'spravci' {
      $g = Get-LocalGroup -SID 'S-1-5-32-544' -ErrorAction Stop
      "skupina $($g.Name):"
      $m = Get-LocalGroupMember -SID 'S-1-5-32-544' -ErrorAction SilentlyContinue
      if ($m) { $m | ForEach-Object { "$($_.Name) ($($_.ObjectClass), $($_.PrincipalSource))" } } else { Invoke-Net localgroup $g.Name }
      'mistni ucty:'
      Get-LocalUser | ForEach-Object { "$($_.Name): zapnuty $($_.Enabled), heslo povinne $($_.PasswordRequired), posledni prihlaseni $($_.LastLogon), heslo naposledy nastaveno $(if ($_.PasswordLastSet) { $_.PasswordLastSet.ToString('yyyy-MM-dd') } else { 'NIKDY' })" }
    }
    Test-Item 'hesla' {
      Invoke-Net accounts
      $w = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
      "automaticke prihlaseni AutoAdminLogon: $(Get-Reg $w 'AutoAdminLogon'), heslo ulozene v registru: $([bool](Get-Reg $w 'DefaultPassword'))"
    }
    Test-Item 'klice' {
      foreach ($f in "$env:USERPROFILE\.ssh\authorized_keys", "$env:ProgramData\ssh\administrators_authorized_keys") {
        if (Test-Path -LiteralPath $f) { "${f}:"; Get-Content -LiteralPath $f | Where-Object { $_ -and $_ -notmatch '^#' } | ForEach-Object { '  ' + ($_ -replace 'AAAA[A-Za-z0-9+/=]*', '<klic>') } } elseif ($Admin) { "$f neexistuje" } else { "$f neni (nebo nejde cist)" }
      }
    }
  }
  'pristup' {
    Test-Item 'porty' {
      $n = @{}; Get-Process | ForEach-Object { $n[[int]$_.Id] = $_.ProcessName }
      $l = @(Get-NetTCPConnection -State Listen -ErrorAction Stop | ForEach-Object { [pscustomobject]@{ P = 'TCP'; A = $_.LocalAddress; N = $_.LocalPort; X = $n[[int]$_.OwningProcess] } })
      $l += @(Get-NetUDPEndpoint | Where-Object { $_.LocalPort -lt 49152 } | ForEach-Object { [pscustomobject]@{ P = 'UDP'; A = $_.LocalAddress; N = $_.LocalPort; X = $n[[int]$_.OwningProcess] } })
      $l | Where-Object { $_.A -notmatch '^127\.|^::1$' } | Group-Object P, N, X | Sort-Object { $_.Group[0].P }, { $_.Group[0].N } | ForEach-Object {
        $g = $_.Group[0]; $a = @($_.Group.A | Sort-Object -Unique); $w = if ($a -contains '0.0.0.0' -or $a -contains '::') { 'vsechny adresy' } else { $a -join ' ' }
        "$($g.P) $($g.N) $($g.X) ($w)"
      }
    } 90
    Test-Item 'vzdaleny' {
      $t = 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server'
      "RDP zakazano (1 = ano): $(Get-Reg $t 'fDenyTSConnections'), overeni NLA: $(Get-Reg "$t\WinStations\RDP-Tcp" 'UserAuthentication')"
      foreach ($s in 'sshd', 'WinRM', 'RemoteRegistry', 'TermService', 'TeamViewer', 'AnyDesk', 'RustDesk', 'tailscaled', 'Tailscale') { $v = Get-Service $s; if ($v) { "sluzba $($v.Name): $($v.Status), spousteni $($v.StartType)" } }
      $c = "$env:ProgramData\ssh\sshd_config"; if (Test-Path $c) { "${c}:"; Get-Content $c | Where-Object { $_ -match '^\s*[^#\s]' } }
      # RustDesk: only named options and whether a permanent password exists, never its value.
      foreach ($d in "$env:SystemRoot\ServiceProfiles\LocalService\AppData\Roaming\RustDesk\config", "$env:APPDATA\RustDesk\config") {
        if (Test-Path -LiteralPath "$d\RustDesk2.toml") {
          "nastaveni RustDesk ($(if ($d -like "$env:SystemRoot*") {'sluzba'} else {'uzivatel'})):"
          Get-Content -LiteralPath "$d\RustDesk2.toml" | Where-Object { $_ -match '^\s*''?(approve-mode|verification-method|access-mode|whitelist|direct-server|custom-rendezvous-server|relay-server|enable-[a-z-]+|allow-[a-z-]+)''?\s*=' }
          "trvale heslo nastaveno: $([bool](Select-String -LiteralPath "$d\RustDesk.toml" -Pattern '^password\s*=\s*[''"].+[''"]' -Quiet)), dvoufazove overeni: $([bool](Select-String -LiteralPath "$d\RustDesk2.toml" -Pattern '^\s*''?2fa''?\s*=\s*[''"].+[''"]' -Quiet))"
        }
      }
      'programy pro vzdalenou spravu:'; Get-Programs | Where-Object { $_ -match 'TeamViewer|AnyDesk|RustDesk|VNC|LogMeIn|Supremo|ScreenConnect|Splashtop|Ammyy|Radmin' } | ForEach-Object { ($_ -split "`t")[0..1] -join ' ' }; '(konec)'
    }
    Test-Item 'sdileni' {
      'sdilene slozky:'; Get-CimInstance Win32_Share -ErrorAction Stop | ForEach-Object { "$($_.Name) -> $($_.Path)" }
      if ($Admin) { $s = Get-SmbServerConfiguration; "SMB1: $($s.EnableSMB1Protocol), povinne podepisovani: $($s.RequireSecuritySignature)" } else { "SMB1 server (registr): $(Get-Reg 'HKLM:\SYSTEM\CurrentControlSet\Services\LanmanServer\Parameters' 'SMB1'), ovladac mrxsmb10: $((Get-Service mrxsmb10).Status)  (prazdne = neni)" }
    }
  }
  'autostart' {
    Test-Item 'sluzby' {
      'automaticke sluzby mimo slozku Windows:'
      Get-CimInstance Win32_Service -ErrorAction Stop | Where-Object { $_.StartMode -eq 'Auto' -and $_.PathName -and $_.PathName -notmatch '^"?C:\\Windows\\' } | ForEach-Object {
        $exe = if ($_.PathName -match '^"([^"]+)"') { $Matches[1] } elseif ($_.PathName -match '^(.+?\.exe)') { $Matches[1] } else { $_.PathName }
        $sig = Get-AuthenticodeSignature -LiteralPath $exe
        $since = (Get-Item -LiteralPath $exe).CreationTime
        "$($_.Name) [$($_.State), $($_.StartName)] $exe | na disku od $(if ($since) { $since.ToString('yyyy-MM-dd') } else { 'neznamo' }) | podpis: $($sig.Status) $(if ($sig.SignerCertificate) { ($sig.SignerCertificate.Subject -split ',')[0] })"
      }
    } 90
    Test-Item 'ulohy' {
      "naplanovane ulohy mimo \Microsoft\ ($(if ($Admin) {'vsechny'} else {'jen viditelne tomuto uzivateli'})):"
      Get-ScheduledTask -ErrorAction Stop | Where-Object { $_.TaskPath -notlike '\Microsoft\*' -and $_.State -ne 'Disabled' } | ForEach-Object { "$($_.TaskPath)$($_.TaskName) [$($_.Principal.UserId)$($_.Principal.GroupId)] $((@($_.Actions | ForEach-Object { "$($_.Execute) $($_.Arguments)" }) -join '; '))" }
    } 90
    Test-Item 'start' {
      foreach ($k in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run', 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run', "$Hkcu\SOFTWARE\Microsoft\Windows\CurrentVersion\Run", "$Hkcu\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce") {
        $i = Get-Item $k; if ($i) { foreach ($n in $i.GetValueNames()) { "$(if ($k -like 'HKLM*') {'HKLM'} else {'HKCU'})\$(($k -split '\\')[-1]) $n = $($i.GetValue($n))" } }
      }
      foreach ($d in "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup", "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Startup") { Get-ChildItem $d -File | Where-Object Name -ne 'desktop.ini' | ForEach-Object {
        $to = ''
        if ($_.Extension -eq '.lnk') {
          $l = (New-Object -ComObject WScript.Shell).CreateShortcut($_.FullName)
          $to = " -> $($l.TargetPath) $($l.Arguments) | " + $(if (-not $l.TargetPath) { 'cil nezjisten' } elseif (-not (Test-Path -LiteralPath $l.TargetPath)) { 'cil NEEXISTUJE' } else { "podpis: $((Get-AuthenticodeSignature -LiteralPath $l.TargetPath).Status)" })
        }
        "slozka Po spusteni: $($_.Name)$to"
      } }
      "AppInit_DLLs: $(Get-Reg 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Windows' 'AppInit_DLLs')  (prazdne = v poradku)"
      "Winlogon Shell: $(Get-Reg 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon' 'Shell'), Userinit: $(Get-Reg 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon' 'Userinit')"
      'IFEO Debugger:'; Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options' | ForEach-Object { $v = $_.GetValue('Debugger'); if ($v) { "$($_.PSChildName) -> $v" } }; '(konec)'
    } 80
  }
  'data' {
    Test-Item 'sifrovani' {
      $sh = New-Object -ComObject Shell.Application
      Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' -ErrorAction Stop | ForEach-Object {
        $b = $sh.NameSpace("$($_.DeviceID)\").Self.ExtendedProperty('System.Volume.BitLockerProtection')
        $txt = switch ($b) { 1 { 'sifrovano' } 2 { 'NESIFROVANO' } 3 { 'sifruje se' } 4 { 'desifruje se' } 5 { 'sifrovano, ochrana POZASTAVENA' } 6 { 'sifrovano, zamceno' } default { "nezjisteno ($b)" } }
        "$($_.DeviceID) BitLocker: $txt"
      }
    }
    Test-Item 'zalohy' {
      "Historie souboru (sluzba fhsvc): $((Get-Service fhsvc).Status), nastavena: $(Test-Path "$env:LOCALAPPDATA\Microsoft\Windows\FileHistory\Configuration\Config1.xml")"
      if ($Admin) { "body obnoveni: $(@(Get-ComputerRestorePoint).Count), stinove kopie: $(@(Get-CimInstance Win32_ShadowCopy).Count)" } else { 'body obnoveni: nezjisteno (jen spravce)' }
      'zalohovaci programy:'; Get-Programs | Where-Object { $_ -match 'backup|veeam|acronis|macrium|duplicati|restic|borg|synology|cobian|aomei|easeus|backblaze|kopia' } | ForEach-Object { ($_ -split "`t")[0..1] -join ' ' }
      "OneDrive bezi: $([bool](Get-Process OneDrive))"; '(konec)'
    }
    Test-Item 'disky' {
      Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' -ErrorAction Stop | ForEach-Object { "$($_.DeviceID) $($_.FileSystem) volno $([math]::Round($_.FreeSpace/1GB)) GB z $([math]::Round($_.Size/1GB)) GB" }
      Get-PhysicalDisk | ForEach-Object { "$($_.FriendlyName) $($_.MediaType): zdravi $($_.HealthStatus), stav $($_.OperationalStatus)" }
    }
  }
  'stopy' {
    Test-Item 'podezrele' {
      'nastroje na obchazeni aktivace:'
      foreach ($p in 'C:\Windows\AAct_Tools', 'C:\Windows\KMS', 'C:\Windows\KMSAutoS', 'C:\Windows\AutoKMS', 'C:\ProgramData\KMSAutoS', 'C:\ProgramData\KMSAuto', 'C:\Windows\System32\SppExtComObjHook.dll', 'C:\Windows\System32\SppExtComObjPatcher.exe') { if (Test-Path -LiteralPath $p) { "NALEZENO: $p" } }
      "server KMS: $(Get-Reg "$CV\SoftwareProtectionPlatform" 'KeyManagementServiceName')  (prazdne = neni)"
      'procesy z docasnych a verejnych slozek:'
      Get-Process | Where-Object { $_.Path -match '\\Temp\\|\\Users\\Public\\|\\\$Recycle' } | ForEach-Object { "$($_.ProcessName) $($_.Path) | podpis: $((Get-AuthenticodeSignature -LiteralPath $_.Path).Status)" } | Sort-Object -Unique
      'trvale odbery WMI:'; if ($Admin) { Get-CimInstance -Namespace root/subscription -ClassName __EventConsumer | ForEach-Object { "$($_.Name) $($_.CommandLineTemplate)" } } else { 'nezjisteno (jen spravce)' }; '(konec)'
    }
    Test-Item 'sit' {
      'hosts:'; Get-Content "$env:SystemRoot\System32\drivers\etc\hosts" | Where-Object { $_ -match '^\s*[^#\s]' }
      $i = "$Hkcu\SOFTWARE\Microsoft\Windows\CurrentVersion\Internet Settings"
      "proxy zapnuta: $(Get-Reg $i 'ProxyEnable'), server: $(Get-Reg $i 'ProxyServer'), skript: $(Get-Reg $i 'AutoConfigURL')"
      "DNS: $((Get-DnsClientServerAddress | Where-Object { $_.ServerAddresses } | ForEach-Object { "$($_.InterfaceAlias)=$($_.ServerAddresses -join '+')" } | Select-Object -Unique) -join ', ')"
      'odchozi spojeni (proces -> adresa):'
      $n = @{}; Get-Process | ForEach-Object { $n[[int]$_.Id] = $_.ProcessName }
      Get-NetTCPConnection -State Established | Where-Object { $_.RemoteAddress -notin '127.0.0.1', '::1' } | ForEach-Object { "$($n[[int]$_.OwningProcess]) -> $($_.RemoteAddress):$($_.RemotePort)" } | Sort-Object -Unique
    } 80
    if ($Admin) {
      Test-Item 'udalosti' {
        $od = (Get-Date).AddDays(-7)
        $log = Get-WinEvent -ListLog Security -ErrorAction Stop
        "zaznam zabezpeceni: zapnut $($log.IsEnabled), saha do $((Get-WinEvent -LogName Security -Oldest -MaxEvents 1 -ErrorAction Stop).TimeCreated.ToString('yyyy-MM-dd HH:mm'))"
        $bad = @(Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625; StartTime=$od})
        "neuspesna prihlaseni za 7 dni (4625): $($bad.Count)"
        $bad | ForEach-Object { $x = @{}; ([xml]$_.ToXml()).Event.EventData.Data | ForEach-Object { $x[$_.Name] = $_.'#text' }; "ucet $($x.TargetUserName), typ $($x.LogonType), odkud $($x.IpAddress), program $($x.ProcessName)" } | Group-Object | Sort-Object Count -Descending | Select-Object -First 8 | ForEach-Object { "  $($_.Count)x $($_.Name)" }
        "nove ucty (4720): $(@(Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4720; StartTime=$od}).Count), smazani zaznamu (1102): $(@(Get-WinEvent -FilterHashtable @{LogName='Security'; Id=1102}).Count)"
        'nove sluzby za 7 dni (7045):'; Get-WinEvent -FilterHashtable @{LogName='System'; Id=7045; StartTime=$od} | ForEach-Object { "$($_.TimeCreated.ToString('yyyy-MM-dd HH:mm')) $($_.Properties[0].Value) $($_.Properties[1].Value)" }
        'nalezy a zmeny Defenderu za 7 dni (1116, 5001):'; Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-Windows Defender/Operational'; Id=1116, 5001; StartTime=$od} | ForEach-Object { "$($_.TimeCreated.ToString('yyyy-MM-dd HH:mm')) [$($_.Id)]" }; '(konec)'
      }
    } else {
      Test-Item 'udalosti' {
        $od = (Get-Date).AddDays(-7)
        'nove sluzby za 7 dni (7045):'; Get-WinEvent -FilterHashtable @{LogName='System'; Id=7045; StartTime=$od} | ForEach-Object { "$($_.TimeCreated.ToString('yyyy-MM-dd HH:mm')) $($_.Properties[0].Value) $($_.Properties[1].Value)" }
        'nalezy a zmeny Defenderu za 7 dni (1116, 5001):'; Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-Windows Defender/Operational'; Id=1116, 5001; StartTime=$od} | ForEach-Object { "$($_.TimeCreated.ToString('yyyy-MM-dd HH:mm')) [$($_.Id)]" }
      }
      Out-Na 'zaznam zabezpeceni (neuspesna prihlaseni) precte jen spravce'
    }
  }
  'vykon' {
    $smi = "$env:SystemRoot\System32\nvidia-smi.exe"
    Test-Item 'hardware' {
      Get-CimInstance Win32_Processor -ErrorAction Stop | ForEach-Object { "procesor: $($_.Name.Trim()), jader $($_.NumberOfCores), vlaken $($_.NumberOfLogicalProcessors), zakladni takt $($_.MaxClockSpeed) MHz, patice $($_.SocketDesignation)" }
      $a = Get-CimInstance Win32_PhysicalMemoryArray | Where-Object Use -eq 3 | Select-Object -First 1
      $m = @(Get-CimInstance Win32_PhysicalMemory)
      "pamet: $([math]::Round(($m | Measure-Object Capacity -Sum).Sum/1GB)) GB, obsazeno $($m.Count) z $($a.MemoryDevices) slotu, deska udava maximum $([math]::Round($a.MaxCapacity/1MB)) GB"
      $m | ForEach-Object { "  $($_.DeviceLocator) ($($_.BankLabel)): $([math]::Round($_.Capacity/1GB)) GB $("$($_.PartNumber)".Trim()), rychlost modulu $($_.Speed) MT/s, bezi na $($_.ConfiguredClockSpeed) MT/s" }
      Get-CimInstance Win32_VideoController | ForEach-Object { "grafika: $($_.Name), ovladac $($_.DriverVersion) z $(if ($_.DriverDate) { $_.DriverDate.ToString('yyyy-MM-dd') }), stav $($_.Status)" }
      if (Test-Path $smi) { "nvidia (nazev, ovladac, pamet, PCIe ted/max generace, ted/max linek): $((& $smi '--query-gpu=name,driver_version,memory.total,pcie.link.gen.current,pcie.link.gen.max,pcie.link.width.current,pcie.link.width.max' '--format=csv,noheader') -join '; ')" }
      Get-PhysicalDisk | ForEach-Object { "disk: $($_.FriendlyName) $($_.MediaType) $($_.BusType) $([math]::Round($_.Size/1GB)) GB" }
      $sys = Get-Partition -DriveLetter $env:SystemDrive[0] | Get-Disk; "system je na: $($sys.FriendlyName) ($($sys.BusType))"
      $b = Get-CimInstance Win32_BIOS; "BIOS: $($b.SMBIOSBIOSVersion) z $($b.ReleaseDate.ToString('yyyy-MM-dd'))"
    }
    Test-Item 'zatizeni' {
      # The audit itself loads the machine a little; a few samples even it out.
      # Counters, not Get-Process: those also show protected processes such as the antivirus.
      $cpu = @(); $dq = @(); $use = @{}; $rounds = 5; $t0 = Get-Date; $n = [Environment]::ProcessorCount
      1..$rounds | ForEach-Object {
        $cpu += (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'").PercentProcessorTime
        $dq += (Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter "Name='_Total'").CurrentDiskQueueLength
        Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.PercentProcessorTime -gt 0 -and $_.Name -notin '_Total', 'Idle' } | ForEach-Object { $use[($_.Name -replace '#\d+$')] += $_.PercentProcessorTime / $n / $rounds }
        Start-Sleep -Seconds 1
      }
      $sec = ((Get-Date) - $t0).TotalSeconds
      "procesor za $([math]::Round($sec)) s: prumer $([math]::Round(($cpu | Measure-Object -Average).Average)) %, nejvic $(($cpu | Measure-Object -Maximum).Maximum) %; fronta disku prumer $([math]::Round(($dq | Measure-Object -Average).Average, 1))"
      $o = Get-CimInstance Win32_OperatingSystem
      "pamet: celkem $([math]::Round($o.TotalVisibleMemorySize/1MB, 1)) GB, volno $([math]::Round($o.FreePhysicalMemory/1MB, 1)) GB; prideleno vcetne strankovani $([math]::Round(($o.TotalVirtualMemorySize-$o.FreeVirtualMemory)/1MB, 1)) z $([math]::Round($o.TotalVirtualMemorySize/1MB, 1)) GB"
      Get-CimInstance Win32_PageFileUsage | ForEach-Object { "strankovaci soubor $($_.Name): $($_.CurrentUsage) MB z $($_.AllocatedBaseSize) MB, nejvic $($_.PeakUsage) MB" }
      if (Test-Path $smi) { "grafika (vytizeni, pamet, teplota, spotreba): $((& $smi '--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw' '--format=csv,noheader') -join '; ')" }
      'nejvic procesoru (prumer mereni):'; $use.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 8 | ForEach-Object { "  $($_.Key) $([math]::Round($_.Value, 1)) %" }
      "uplna kontrola Defenderu: zacatek $((Get-MpComputerStatus).FullScanStartTime), konec $((Get-MpComputerStatus).FullScanEndTime)  (prazdne = bez zaznamu; kontrola muze bezet)"
      'nejvic pameti:'; Get-Process | Group-Object ProcessName | ForEach-Object { [pscustomobject]@{ N = $_.Name; C = $_.Count; V = ($_.Group | Measure-Object WorkingSet64 -Sum).Sum } } | Sort-Object V -Descending | Select-Object -First 8 | ForEach-Object { "  $($_.N) ($($_.C)x) $([math]::Round($_.V/1MB)) MB" }
    }
    Test-Item 'nastaveni' {
      $g = [regex]::Match((& powercfg.exe /getactivescheme), '[0-9a-f-]{36}').Value
      $known = @{ '381b4222-f694-41f0-9685-ff5bb260df2e' = 'vyvazeny'; '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c' = 'vysoky vykon'; 'a1841308-3541-4fab-bc81-f71556f20b4a' = 'uspora energie'; 'e9a42b02-d5df-448d-aa00-03f14749eb61' = 'nejvyssi vykon' }
      "schema napajeni: $(if ($known[$g]) { $known[$g] } else { "vlastni $g" })"
      "TRIM: $((& fsutil.exe behavior query DisableDeleteNotify) -join '; ')  (0 = TRIM zapnuty)"
      $dg = Get-CimInstance -Namespace root/Microsoft/Windows/DeviceGuard -ClassName Win32_DeviceGuard
      "zabezpeceni zalozene na virtualizaci: stav $($dg.VirtualizationBasedSecurityStatus) (2 = bezi), sluzby $($dg.SecurityServicesRunning -join ',')"
      "planovani GPU hardwarem HwSchMode: $(Get-Reg 'HKLM:\SYSTEM\CurrentControlSet\Control\GraphicsDrivers' 'HwSchMode')  (2 = zapnuto, prazdne = vychozi)"
      "strankovaci soubor ridi Windows: $((Get-CimInstance Win32_ComputerSystem).AutomaticManagedPagefile)"
      Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Fixed' } | ForEach-Object { "svazek $($_.DriveLetter): volno $([math]::Round($_.SizeRemaining/$_.Size*100)) %" }
      "zarizeni s chybou ve Spravci zarizeni:"; Get-CimInstance Win32_PnPEntity -Filter 'ConfigManagerErrorCode<>0' | ForEach-Object { "  $($_.Name) (kod $($_.ConfigManagerErrorCode))" }; '(konec)'
      $od = (Get-Date).AddDays(-30)
      "za 30 dni: chyby hardwaru WHEA $(@(Get-WinEvent -FilterHashtable @{LogName='System'; ProviderName='Microsoft-Windows-WHEA-Logger'; StartTime=$od}).Count), necekana vypnuti (41) $(@(Get-WinEvent -FilterHashtable @{LogName='System'; ProviderName='Microsoft-Windows-Kernel-Power'; Id=41; StartTime=$od}).Count), omezeni taktu firmwarem (37) $(@(Get-WinEvent -FilterHashtable @{LogName='System'; ProviderName='Microsoft-Windows-Kernel-Processor-Power'; Id=37; StartTime=$od}).Count), chyby disku (7, 51, 153) $(@(Get-WinEvent -FilterHashtable @{LogName='System'; ProviderName='disk'; Id=7,51,153; StartTime=$od}).Count)"
    }
  }
}
[Console]::Out.WriteLine('@@END')
