#requires -Version 7.3
# Emit one compact JSON record per line. Read-only. Neither starts nor stops a game.
[CmdletBinding(DefaultParameterSetName='Game')]
param(
 [Parameter(ParameterSetName='Game',Mandatory)][ValidateRange(1,2147483647)][int]$GameId,
 [Parameter(ParameterSetName='Game')][ValidateRange(1,3600)][int]$Seconds=300,
 [Parameter(ParameterSetName='Self',Mandatory)][switch]$SelfTest
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$allowed=@{
 'play-lmb-idle'='17EA63717797DAD5C2CE8CC537BAF7BBDCB06144C3CC77338B37B53F738A6AD2'
 'play-lmb-wake'='C20D65841374EE08FD673AB2A0BBFB5DE53CC79C8FC684BB01DA5483EF482825'
 'play-lmb-camera'='CD2A01995CE443F85E5C91A6496DE4FEAFD83325A6705D626BA7C34644447353'
 'play-lmb'='554900DFD16648DD39A1D221865725B2F44E59CE451ED1DF31E1CF2FE129E677'
 'play-water'='16AC75B8BDE87C80AEB6ABDAA2E204521341EEC8D63A0185CA101B0B2CCC28A1'
 'play-vram2'='F2145B52995AC99C67592F6B59DC982493B1A677AD2AEABE55A4267445888264'
 'play-native2'='BF0B5C6DCCCDB4B03DB0CB88FE4E937D9C4087618D0B1F1A8B7C91D4D4C00A10'
 'play-atlas'='9A6E1E9287FD20ED5F09F5983510F23116596FAA1EE9584CE82332D9C0286BA4'
}
function Read-JjamCounterValue($Counter) {
 if($null -eq $Counter){return $null}
 try {
   $v=$Counter.RawValue
   if($v -ge 0){return [long]$v}
 } catch {return $null}
}
function New-JjamCounter([string]$Category,[string]$Name,[string]$Instance='') {
 try {return [Diagnostics.PerformanceCounter]::new($Category,$Name,$Instance,$true)} catch {return $null}
}
function Get-JjamRemaining($Limit,$Used) {
 if($null -eq $Limit -or $null -eq $Used -or $Limit -le 0 -or $Used -lt 0 -or $Used -gt $Limit){return $null}
 return [long]($Limit-$Used)
}
function Resolve-JjamGpuMemory([int]$ProcessId,[string[]]$ProcessNames,[string[]]$LiveNames,[object[]]$Adapters) {
 # DirectX can retain old adapters with the same PCI ID, even with identical LastSeen.
 # Join both live performance categories by LUID and physical node. Never rank by usage.
 $shape='^luid_0x([0-9a-f]{8})_0x([0-9a-f]{8})_phys_[0-9]+$'
 $live=@{}
 foreach($name in $LiveNames){
   if($name -notmatch $shape){continue}
   $key=$Matches[1]+$Matches[2]
   if(!$live.ContainsKey($key)){$live[$key]=@()}
   $live[$key]+=$name
 }
 $target=@()
 foreach($device in $Adapters){
   if($device.AdapterLuid -isnot [long]){throw 'Missing DirectX adapter LUID'}
   $key=$device.AdapterLuid.ToString('X16')
   if(!$live.ContainsKey($key)){continue}
   if($device.VendorId -eq 0x1002 -and $device.DeviceId -eq 0x7550){$target+=$key}
 }
 if($target.Count -ne 1){throw 'Expected one live 1002/7550 GPU'}
 $id=$target[0]
 $owners=@($Adapters | Where-Object {$_.AdapterLuid.ToString('X16') -eq $id})
 if($owners.Count -ne 1 -or @($live[$id]).Count -ne 1){throw 'Ambiguous GPU adapter or physical node'}
 $prefix="pid_$($ProcessId)_"
 $selected=@()
 foreach($name in $ProcessNames){
   if(!$name.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)){continue}
   $node=$name.Substring($prefix.Length)
   if($node -notmatch $shape){throw 'Unexpected GPU process counter name'}
   if(($Matches[1]+$Matches[2]) -eq $id){
     if($node -ne $live[$id][0]){throw 'Unexpected GPU physical node'}
     $selected+=$name
   }
 }
 if($selected.Count -ne 1){throw 'Expected exactly one process counter for the selected GPU'}
 return $selected[0]
}
function Test-JjamGpuMemory {
 # Synthetic fixtures. Two adapters share the low half of the test LUID.
 $a='luid_0x00000011_0xABCD0001_phys_0'
 $b='luid_0x00000022_0xABCD0001_phys_0'
 $c='luid_0x00000000_0x33330003_phys_0'
 $target=[pscustomobject]@{AdapterLuid=0x00000011ABCD0001L;VendorId=0x1002;DeviceId=0x7550}
 $other=[pscustomobject]@{AdapterLuid=0x00000022ABCD0001L;VendorId=0x1002;DeviceId=0x13C0}
 $old=[pscustomobject]@{AdapterLuid=0x0000000033330003L;VendorId=0x1002;DeviceId=0x7550}
 $conflict=[pscustomobject]@{AdapterLuid=$target.AdapterLuid;VendorId=0x10DE;DeviceId=0x7550}
 $names=@("pid_7_$b","pid_70_$a","pid_7_$a")
 $registry=@($old,$other,$target)
 if((Resolve-JjamGpuMemory 7 $names @($a,$b) $registry) -cne "pid_7_$a"){throw 'Wrong GPU selected'}
 foreach($test in @(
   {Resolve-JjamGpuMemory 7 $names @($a,$b,$c) $registry}
   {Resolve-JjamGpuMemory 7 $names @($a,$b) ($registry+@($conflict))}
   {Resolve-JjamGpuMemory 7 $names @($a,$b) @($conflict,$other)}
   {Resolve-JjamGpuMemory 7 $names @($a,$b,($a -replace '_0$','_1')) $registry}
   {Resolve-JjamGpuMemory 7 @("pid_7_$b","pid_70_$a") @($a,$b) $registry}
   {Resolve-JjamGpuMemory 7 ($names+@("pid_7_$a")) @($a,$b) $registry}
   {Resolve-JjamGpuMemory 7 ($names+@("pid_7_$a#1")) @($a,$b) $registry}
   {Resolve-JjamGpuMemory 7 $names @(($a -replace '_0$','_1'),$b) $registry}
  )){
   try { $null=& $test } catch {continue}
   throw 'Accepted an ambiguous, missing or malformed GPU counter'
 }
}
$proc=$null
$counters=@{dedicated=$null;shared=$null}
try {
 $dry=$PSCmdlet.ParameterSetName -eq 'Self'
 if($dry){
   if(!$SelfTest){throw 'Specify -SelfTest explicitly'}
   Test-JjamGpuMemory
   $proc=Get-Process -Id $PID
   $pkg='PowerShell-self-test'
   $Seconds=2
   if($null -ne (Get-JjamRemaining 5 6) -or $null -ne (Get-JjamRemaining $null 0) -or
       $null -ne (Read-JjamCounterValue $null) -or (Get-JjamRemaining 10 10) -ne 0 -or (Get-JjamRemaining 10 7) -ne 3){
     throw 'Invalid accounting'
   }
 } else {
   $proc=Get-Process -Id $GameId
   $pkg=Split-Path -Leaf (Split-Path -Parent $proc.Path)
   if(!$allowed.ContainsKey($pkg)){throw 'Unexpected program'}
   $expected=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot "../$pkg/Jjamppong.exe"))
   if($proc.Path -cne $expected -or (Get-FileHash -LiteralPath $expected).Hash -cne $allowed[$pkg]){
      throw 'Unknown executable'
   }
 }
 $birth=$proc.StartTime.ToUniversalTime()
 $gpuInstance=$null
 if(!$dry) {
   $category=[Diagnostics.PerformanceCounterCategory]::new('GPU Process Memory')
   $liveCategory=[Diagnostics.PerformanceCounterCategory]::new('GPU Adapter Memory')
   $registry=@(Get-ChildItem -LiteralPath 'HKLM:\SOFTWARE\Microsoft\DirectX' |
     Where-Object {$_.PSChildName -match '^\{[0-9a-f-]{36}\}$'} |
     ForEach-Object {Get-ItemProperty -LiteralPath $_.PSPath -Name AdapterLuid,VendorId,DeviceId})
   $gpuInstance=Resolve-JjamGpuMemory $GameId $category.GetInstanceNames() $liveCategory.GetInstanceNames() $registry
   $counters.dedicated=New-JjamCounter 'GPU Process Memory' 'Dedicated Usage' $gpuInstance
   $counters.shared=New-JjamCounter 'GPU Process Memory' 'Shared Usage' $gpuInstance
 }
 $counters.free=New-JjamCounter Memory 'Available Bytes'
 $counters.limit=New-JjamCounter Memory 'Commit Limit'
 $counters.committed=New-JjamCounter Memory 'Committed Bytes'
 $watch=[Diagnostics.Stopwatch]::StartNew()
 for($i=0;$i -lt $Seconds;$i++){
   $delay=[long]$i*1000-$watch.ElapsedMilliseconds
   if($delay -gt 0){Start-Sleep -Milliseconds $delay}
   if($proc.HasExited){break}
   $proc.Refresh()
   $begin=[datetime]::UtcNow
   $limit=Read-JjamCounterValue $counters.limit
   $used=Read-JjamCounterValue $counters.committed
   $remaining=Get-JjamRemaining $limit $used
   $physical=Read-JjamCounterValue $counters.free
   $resident=$proc.WorkingSet64
   $private=$proc.PrivateMemorySize64
   $dedicated=Read-JjamCounterValue $counters.dedicated
   $shared=Read-JjamCounterValue $counters.shared
   if($proc.HasExited -or $proc.StartTime.ToUniversalTime() -ne $birth){break}
   if(!$dry -and ($null -eq $dedicated -or $dedicated -le 0)){throw 'GPU instance unavailable'}
   if($dry -and ($null -eq $remaining -or $null -eq $physical -or $private -le 0 -or $resident -le 0)){
      throw 'Missing host counters'
   }
   $end=[datetime]::UtcNow
   [pscustomobject]@{
     schema=1;package=$pkg;birthUtc=$birth.ToString('o');sample=$i;beginUtc=$begin.ToString('o');endUtc=$end.ToString('o')
     residentBytes=$resident;privateBytes=$private;systemAvailableBytes=$physical
     systemCommitLimitBytes=$limit;systemCommittedBytes=$used;systemCommitRemainingBytes=$remaining
     dedicatedBytes=$dedicated;sharedBytes=$shared;gpuInstance=$gpuInstance
   } |ConvertTo-Json -Depth 3 -Compress
   if($watch.ElapsedMilliseconds -gt ($i+2)*1000){throw 'Sampling too slow. Partial record only.'}
 }
} finally {
 foreach($c in $counters.Values){if($null -ne $c){$c.Dispose()}}
 if($null -ne $proc){$proc.Dispose()}
}
