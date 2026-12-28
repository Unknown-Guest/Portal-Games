// What Windows itself knows: where Steam is, installed programs and Store packages. Read only.
const { execFile } = require('child_process');
const path = require('path');

const SCRIPT = `
$ErrorActionPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$installed=@(foreach($root in 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'){
  Get-ChildItem $root | ForEach-Object { $p=Get-ItemProperty $_.PSPath; if($p.DisplayName){ @{key=$_.PSChildName;name=[string]$p.DisplayName;publisher=[string]$p.Publisher;location=([string]$p.InstallLocation).Trim('"');icon=[string]$p.DisplayIcon;uninstall=[string]$p.UninstallString} } } })
$gog=@(Get-ChildItem 'HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games' | ForEach-Object { $p=Get-ItemProperty $_.PSPath; @{id=$_.PSChildName;name=[string]$p.gameName;path=[string]$p.path;exe=[string]$p.exe;dependsOn=[string]$p.dependsOn} })
$ubisoft=@(Get-ChildItem 'HKLM:\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs' | ForEach-Object { $p=Get-ItemProperty $_.PSPath; @{id=$_.PSChildName;dir=[string]$p.InstallDir} })
$startApps=@(Get-StartApps | ForEach-Object { @{name=$_.Name;id=$_.AppID} })
$packages=@(Get-AppxPackage | Where-Object { -not $_.IsFramework -and $_.SignatureKind -ne 'System' } | ForEach-Object { @{name=$_.Name;family=$_.PackageFamilyName;location=[string]$_.InstallLocation} })
$steam=[string](Get-ItemProperty 'HKCU:\\SOFTWARE\\Valve\\Steam').SteamPath
ConvertTo-Json -Compress -Depth 4 @{steam=$steam;installed=$installed;gog=$gog;ubisoft=$ubisoft;startApps=$startApps;packages=$packages}
`;

function powershell(script) {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    execFile(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 60000 },
      (err, out) => resolve(err ? '' : out));
  });
}

async function system() {
  if (process.platform !== 'win32') return null;
  try { return JSON.parse(await powershell(SCRIPT)); } catch { return null; }
}

// The command line of each given program, used only to tell Minecraft apart from other Java programs.
async function commandLines(pids) {
  const ids = pids.map((p) => Number(p) | 0).filter(Boolean);
  if (!ids.length || process.platform !== 'win32') return {};
  const out = await powershell(`[Console]::OutputEncoding=[Text.Encoding]::UTF8
ConvertTo-Json -Compress @(Get-CimInstance Win32_Process -Filter "${ids.map((i) => `ProcessId=${i}`).join(' OR ')}" | ForEach-Object { @{id=$_.ProcessId;line=[string]$_.CommandLine} })`);
  try { return Object.fromEntries(JSON.parse(out).map((p) => [p.id, p.line])); } catch { return {}; }
}
module.exports = { system, commandLines };
