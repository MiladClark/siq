# Windows only. Run from PowerShell 7 with the official LiveKit server executable.
# pwsh -File tests/live-loopback.ps1 -Server C:\tools\livekit-server.exe
# The test creates a private room and captures only the synthetic window below.
param([string]$Server, [switch]$RenderWindow)

$ErrorActionPreference = 'Stop'
if ($RenderWindow) {
    if (!$env:SIQ_QA_TITLE) { throw 'Missing test window title' }
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Drawing;
using System.Windows.Forms;
public class TestWindow : Form {
  protected override bool ShowWithoutActivation { get {return true;} }
  private Timer tick = new Timer();
  private int frame = 0;
  public TestWindow(string name) {
    FormBorderStyle = FormBorderStyle.None;
    StartPosition = FormStartPosition.Manual;
    Bounds = new Rectangle(-5500,100,1920,1080);
    Text = name;
    DoubleBuffered = true;
    tick.Interval = 15;
    tick.Tick += (s, e) => { frame++; if(frame%8==0) { Left=-5500+frame%550; Width=1920-((frame/8)%8)*32; } Invalidate(); };
    tick.Start();
  }
  protected override void OnPaint(PaintEventArgs e) {
    e.Graphics.Clear(Color.MidnightBlue);
    e.Graphics.FillRectangle(Brushes.Orange, (frame*9)%1850,0,70,1080);
    e.Graphics.FillEllipse(Brushes.Turquoise,610,frame%600,280,280);
  }
}
"@ -ReferencedAssemblies System.Drawing,System.Windows.Forms
[System.Windows.Forms.Application]::Run([TestWindow]::new($env:SIQ_QA_TITLE))
    exit
}

$serverPath = (Get-Item -LiteralPath $Server).FullName
$adapter = Get-NetIPAddress -InterfaceAlias 'vEthernet (Default Switch)' -AddressFamily IPv4 -AddressState Preferred |
    Where-Object { $_.IPAddress -match '^172\.(1[6-9]|2\d|3[01])\.' } | Select-Object -First 1
if (!$adapter) { throw 'Requires a private Hyper-V Default Switch for local WebRTC traffic' }
$ip = $adapter.IPAddress
$window = $null
$service = $null
$vars = 'LIVEKIT_KEYS','LIVEKIT_CONFIG','SIQ_QA_TITLE','SIQ_QA_PID','SIQ_QA_PUBLISH','SIQ_QA_VIEW'
$previous = @{}
foreach ($name in $vars) { $previous[$name] = [Environment]::GetEnvironmentVariable($name) }
Push-Location "$PSScriptRoot/.."
try {
    Push-Location apps/desktop-native/src-tauri
    try {
        $artifacts = cargo test --lib --locked --release --features tauri/custom-protocol --no-run --message-format=json |
            ForEach-Object { ConvertFrom-Json $_ } | Where-Object { $_.profile.test -and $_.executable }
        if ($LASTEXITCODE -or !$artifacts) { throw 'Could not build the desktop test executable' }
    } finally { Pop-Location }

    $env:LIVEKIT_KEYS = "siqscreenqa: $([guid]::NewGuid().ToString('N'))$([guid]::NewGuid().ToString('N'))"
    $env:LIVEKIT_CONFIG = @"
port: 17880
bind_addresses: [127.0.0.1]
rtc:
  node_ip: $ip
  tcp_port: 0
  udp_port: 17882
  use_external_ip: false
  enable_loopback_candidate: false
  ips:
    includes: [$ip/32]
"@
    $service = Start-Process -FilePath $serverPath -WindowStyle Hidden -PassThru
    Start-Sleep -Seconds 2
    if ($service.HasExited) { throw 'Local LiveKit server failed to start' }
    $http = Get-NetTCPConnection -OwningProcess $service.Id -State Listen
    $media = Get-NetUDPEndpoint -OwningProcess $service.Id
    if (!$http -or !$media -or ($http | Where-Object { $_.LocalAddress -ne '127.0.0.1' }) -or
        ($media | Where-Object { $_.LocalAddress -ne $ip })) { throw 'Unexpected server binding' }

    $tokens = @'
const { AccessToken } = require('./apps/web/node_modules/livekit-server-sdk');
const [key, secret] = process.env.LIVEKIT_KEYS.split(': ');
Promise.all(['publisher','viewer'].map(identity => {
  const token = new AccessToken(key, secret, {identity, ttl: 180});
  token.addGrant({roomJoin: true, room: 'qa', canSubscribe: true, canPublish: identity === 'publisher'});
  return token.toJwt();
})).then(tokens => console.log(JSON.stringify(tokens)));
'@ | node | ConvertFrom-Json
    if ($LASTEXITCODE -or $tokens.Count -ne 2) { throw 'Could not create test sessions' }
    Remove-Item Env:LIVEKIT_KEYS
    $env:SIQ_QA_TITLE = "Siqord capture test $([guid]::NewGuid().ToString('N'))"
    $window = Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -WindowStyle Hidden -PassThru `
        -ArgumentList '-NoProfile','-File',("`"$PSCommandPath`""),'-RenderWindow'
    $env:SIQ_QA_PID = $window.Id
    $env:SIQ_QA_PUBLISH = $tokens[0]
    $env:SIQ_QA_VIEW = $tokens[1]
    Start-Sleep -Seconds 3
    if ($window.HasExited) { throw 'Failed to open the test window' }
    & $artifacts.executable loopback_live_quality_switch --ignored --nocapture
    if ($LASTEXITCODE) { throw "Live test failed ($LASTEXITCODE)" }
} finally {
    foreach ($process in @($window, $service)) {
        if ($process -and !$process.HasExited) { $process.Kill(); $process.WaitForExit() }
    }
    foreach ($name in $vars) { [Environment]::SetEnvironmentVariable($name, $previous[$name]) }
    Pop-Location
}
