#requires -Version 7.3
# Read-only, one JSON object per line. -Gpu3D adds the selected process's
# 3D engine utilization (schema 2). One second of deltas per sample, no
# zero from priming. Without -Gpu3D, retain rdna-memory.ps1's schema 1.
# -SelfTest uses synthetic GPU names and the calling shell's RAM only.
[CmdletBinding(DefaultParameterSetName='Game')]
param(
 [Parameter(ParameterSetName='Game',Mandatory)][ValidateRange(1,2147483647)][int]$GameId,
 [Parameter(ParameterSetName='Game')][ValidateRange(1,3600)][int]$Seconds=300,
 [Parameter(ParameterSetName='Self',Mandatory)][switch]$SelfTest,
 [switch]$Gpu3D
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$allowed=@{
 'play-lmb-native48'='F2335B92ADFB033E65DCB9B29C0B07C1B2B6F4F6261B210EC566AFB503576459'
 'play-lmb-refit46'='84BD83E7F7D52D65671E646E52BAC5A0A4D9C7C0707AD58A07632B01BDB30853'
 'play-lmb-refit45'='362A8286E7DE3B43CE0E86D990AC1D64C0199FCC2319A446FBC3D9795EBC867F'
 'play-lmb-triple'='5F81F194BFA0D359B9B59875217C51394C1A80452157739800B5C0ACAB78BD7A'
 'play-lmb-flight'='664EFA88BA90D87BDCAD98F917FAE846EFDB129B492C0309CF32D44E89A3DF19'
 'play-lmb-qobserve'='7B7A862A6F3BE6C4995CA789CE9EA0D6915D4A0DF6BEC5A039D906842818EDA7'
 'play-lmb-c56obs'='ACD30071C33F3338BAFD8B437FF9B7A31E4BB1B6E113375661009431000A1A9D'
 'play-lmb-exact'='1276C55058AEF145B74FD1ABD7D4210677A44B291074077B53CF97154D3786AA'
 'play-lmb-profile'='8F44CA7F0E522CCEC22D839FF67C4CCD66AFEEEE2070EC6D0BF0F7419670AF77'
 'play-lmb-retain'='29DAF666369584472490410ADEC950723129EB3B655AE684AD75A2278D422AEF'
 'play-lmb-native'='EF88C84C19E202ABA16F11F57B3BF80B1D43A07B7033EB573E69D43F9D355FAF'
 'play-lmb-native-profile'='6A2C5FFFC3ABECFC7A9E9186C46C83E3CA2FDCC5627650F0E3F6F7EC57A697FC'
 'play-lmb-copy'='914F155C291F7EE5260DAADDCA9395A88C569B3DD1DA35F1AF9B8BD7E5E1F7C8'
 'play-lmb-anchor'='7C35B2CE37275AAE9536BDE10E477F0D926031BC00677B9556C8EDDD8BC07865'
 'play-lmb-focus'='E67669FE474C2F63BAF7CE3A41D5F50F73E85C05811FEE2A5F7BE2C8AC83D1CB'
 'play-lmb-minute'='CC1925D5DE47984ED1BACD90AE5A0791DB0F50B6A2B841748028A8F95E1B3C76'
 'play-lmb-idle'='17EA63717797DAD5C2CE8CC537BAF7BBDCB06144C3CC77338B37B53F738A6AD2'
 'play-lmb-qs'='CCD664BDDDD5E06C6F2C3CE64235585664CD8D00E860EDF6EF6F45D5C35CECCE'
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
function Resolve-JjamGpuMemory([int]$ProcessId,[string[]]$ProcessNames,[string[]]$LiveNames,[object[]]$Adapters,[switch]$Starting) {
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
 if($Starting -and $selected.Count -eq 0){return $null}
 if($selected.Count -ne 1){throw 'Expected exactly one process counter for the selected GPU'}
 return $selected[0]
}
function Resolve-Jjam3DEngine([string]$MemoryInstance,[string[]]$EngineNames,[switch]$Starting) {
 # The full prefix is already bound to the PID and a validated physical adapter.
 # Reject ambiguous instances or an unexpected suffix rather than picking by load.
 $prefix=$MemoryInstance+'_eng_'
 $selected=@()
 foreach($name in $EngineNames){
   if(!$name.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)){continue}
   $suffix=$name.Substring($prefix.Length)
   if($suffix -notmatch '_engtype_3D'){continue}
   if($suffix -notmatch '^[0-9]+_engtype_3D$'){throw 'Unexpected 3D engine name'}
   $selected+=$name
 }
 if($Starting -and $selected.Count -eq 0){return $null}
 if($selected.Count -ne 1){throw 'Expected exactly one 3D engine for the selected process and GPU'}
 return $selected[0]
}
# Only a missing instance is transient. Duplicates and malformed IDs always throw.
function Wait-JjamCounterRegistration([scriptblock]$ReadInstance,[scriptblock]$StillSameProcess,[int]$Retries=20) {
 for($attempt=0;$attempt -le $Retries;$attempt++){
   if(!(& $StillSameProcess)){throw 'Game process changed before counter registration'}
   $value=& $ReadInstance
   if($null -ne $value){
     if(!(& $StillSameProcess)){throw 'Game process changed during counter registration'}
     return $value
   }
   if($attempt -lt $Retries){Start-Sleep -Milliseconds 250}
 }
 throw 'GPU counter registration timed out'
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
 $missing=Resolve-JjamGpuMemory 7 @("pid_7_$b","pid_70_$a") @($a,$b) $registry -Starting
 if($null -ne $missing){throw 'Wrong startup GPU'}
 if($null -ne (Resolve-Jjam3DEngine "pid_7_$a" @("pid_70_${a}_eng_1_engtype_3D") -Starting)){throw 'Wrong startup engine'}
 $trial=[pscustomobject]@{Tries=0}
 $live=Wait-JjamCounterRegistration {
   $trial.Tries++
   if($trial.Tries -eq 2){return 'ready'}
 } {$true} 1
 if($live -ne 'ready' -or $trial.Tries -ne 2){throw 'Retry mismatch'}
 foreach($bad in @(
   { Wait-JjamCounterRegistration {$null} {$true} 0 }
   { Wait-JjamCounterRegistration {'ready'} {$false} 0 }
   { Resolve-JjamGpuMemory 7 ($names+@("pid_7_$a")) @($a,$b) $registry -Starting }
   { Resolve-Jjam3DEngine "pid_7_$a" @("pid_7_${a}_eng_1_engtype_3D","pid_7_${a}_eng_2_engtype_3D") -Starting }
  )){
   try { $null=& $bad } catch {continue}
   throw 'Invalid startup accepted'
 }
 $expected="pid_7_$($a)_eng_2_engtype_3D"
 $engines=@("pid_70_$($a)_eng_2_engtype_3D","pid_7_$($b)_eng_2_engtype_3D","pid_7_$($a)_eng_1_engtype_Copy")
 if((Resolve-Jjam3DEngine "pid_7_$a" ($engines+@($expected))) -cne $expected){throw 'Wrong GPU engine'}
 if((Resolve-JjamGpuMemory 7 $names @($a,$b) $registry) -cne "pid_7_$a"){throw 'Wrong GPU selected'}
 foreach($test in @(
   {Resolve-Jjam3DEngine "pid_7_$a" $engines}
   {Resolve-Jjam3DEngine "pid_7_$a" @($expected,"pid_7_$($a)_eng_1_engtype_3D")}
   {Resolve-Jjam3DEngine "pid_7_$a" @($expected,"$expected#1")}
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
$counters=@{dedicated=$null;shared=$null;engine=$null}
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
 $engineInstance=$null
 $previous=$null
 if(!$dry) {
   $category=[Diagnostics.PerformanceCounterCategory]::new('GPU Process Memory')
   $liveCategory=[Diagnostics.PerformanceCounterCategory]::new('GPU Adapter Memory')
   $registry=@(Get-ChildItem -LiteralPath 'HKLM:\SOFTWARE\Microsoft\DirectX' |
     Where-Object {$_.PSChildName -match '^\{[0-9a-f-]{36}\}$'} |
     ForEach-Object {Get-ItemProperty -LiteralPath $_.PSPath -Name AdapterLuid,VendorId,DeviceId})
   $sameProcess={ !$proc.HasExited -and $proc.StartTime.ToUniversalTime() -eq $birth }
   $gpuInstance=Wait-JjamCounterRegistration {
     Resolve-JjamGpuMemory $GameId $category.GetInstanceNames() $liveCategory.GetInstanceNames() $registry -Starting
   } $sameProcess
   $counters.dedicated=New-JjamCounter 'GPU Process Memory' 'Dedicated Usage' $gpuInstance
   $counters.shared=New-JjamCounter 'GPU Process Memory' 'Shared Usage' $gpuInstance
   if($Gpu3D){
     $engines=[Diagnostics.PerformanceCounterCategory]::new('GPU Engine')
     $engineInstance=Wait-JjamCounterRegistration {
       Resolve-Jjam3DEngine $gpuInstance $engines.GetInstanceNames() -Starting
     } $sameProcess
     $counters.engine=New-JjamCounter 'GPU Engine' 'Utilization Percentage' $engineInstance
     if($null -eq $counters.engine){throw 'GPU 3D utilization counter unavailable'}
   }
 }
 $counters.free=New-JjamCounter Memory 'Available Bytes'
 $counters.limit=New-JjamCounter Memory 'Commit Limit'
 $counters.committed=New-JjamCounter Memory 'Committed Bytes'
 if($Gpu3D){
   if(!$dry){$null=$counters.engine.NextValue()}
   $previous=[datetime]::UtcNow
 }
 $watch=[Diagnostics.Stopwatch]::StartNew()
 for($i=0;$i -lt $Seconds;$i++){
   $delay=([long]$i+[int]$Gpu3D.IsPresent)*1000-$watch.ElapsedMilliseconds
   if($delay -gt 0){Start-Sleep -Milliseconds $delay}
   if($proc.HasExited){break}
   $proc.Refresh()
   $begin=[datetime]::UtcNow
   if($Gpu3D){
      $percent=$null
      if(!$dry){
        $percent=$counters.engine.NextValue()
        if(![float]::IsFinite($percent) -or $percent -lt 0){throw 'Invalid GPU 3D utilization'}
      }
      $sampleEnd=[datetime]::UtcNow
      if($sampleEnd -le $previous){throw 'Unexpected time for 3D sample'}
   }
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
   $row=[ordered]@{
     schema=1;package=$pkg;birthUtc=$birth.ToString('o');sample=$i;beginUtc=$begin.ToString('o');endUtc=$end.ToString('o')
     residentBytes=$resident;privateBytes=$private;systemAvailableBytes=$physical
     systemCommitLimitBytes=$limit;systemCommittedBytes=$used;systemCommitRemainingBytes=$remaining
     dedicatedBytes=$dedicated;sharedBytes=$shared;gpuInstance=$gpuInstance
   }
   if($Gpu3D){
     $row.schema=2
     $row.gpu3dInstance=$engineInstance
     $row.gpu3dBeginUtc=$previous.ToString('o')
     $row.gpu3dEndUtc=$sampleEnd.ToString('o')
     $row.gpu3dPercent=$percent
     $previous=$sampleEnd
   }
   $row|ConvertTo-Json -Depth 3 -Compress
   if($watch.ElapsedMilliseconds -gt ($i+2+[int]$Gpu3D.IsPresent)*1000){throw 'Sampling too slow. Partial record only.'}
 }
} finally {
 foreach($c in $counters.Values){if($null -ne $c){$c.Dispose()}}
 if($null -ne $proc){$proc.Dispose()}
}
