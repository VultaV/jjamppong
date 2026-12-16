#requires -Version 7.3
# Read-only companion to qs-memory.ps1 -Gpu3D. No counter reads in -SelfTest.
# A closed memory log can select the same physical engine with -Baseline.
[CmdletBinding(DefaultParameterSetName='Game')]
param(
 [Parameter(Mandatory,ParameterSetName='Game')][ValidateRange(1,2147483647)][int]$GameId,
 [Parameter(Mandatory,ParameterSetName='Baseline')][switch]$Baseline,
 [Parameter(Mandatory,ParameterSetName='Self')][switch]$SelfTest,
 [Parameter(Mandatory,ParameterSetName='Game')][Parameter(Mandatory,ParameterSetName='Baseline')][string]$MemoryFile,
 [Parameter(ParameterSetName='Game')][Parameter(ParameterSetName='Baseline')][ValidateRange(1,3600)][int]$Seconds=240
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'

function Resolve-JjamEngineSuffix($Row,[int]$Owner) {
 if($Row.schema -ne 2 -or $Row.sample -ne 0 -or $Row.package -notmatch '^play-lmb-[a-z0-9-]+$' -or
    $Row.gpu3dInstance -notmatch '\Apid_([1-9][0-9]*)_((luid_0x[0-9a-f]{8}_0x[0-9a-f]{8}_phys_[0-9]+)_eng_[0-9]+_engtype_3D)\z'){
   throw 'Expected the first validated 3D memory record'
 }
 $processNumber=[int]$Matches[1]
 $suffix=$Matches[2]
 if(($Owner -and $Owner -ne $processNumber) -or $Row.gpuInstance -ine ('pid_'+$processNumber+'_'+$Matches[3])){
   throw '3D engine and memory identity mismatch'
 }
 return $suffix
}

function Select-JjamEngineSamples($Data,[string]$Suffix) {
 # One fixed suffix makes each process number a unique key within this engine.
 $picked=@{}
 foreach($item in $Data.Values){
   $name=$item.InstanceName
   if(!$name.EndsWith('_'+$Suffix,[StringComparison]::OrdinalIgnoreCase)){continue}
   if($name -notmatch '\Apid_([0-9]+)_(.+)\z' -or $Matches[2] -ine $Suffix){continue}
   $id=[long]$Matches[1]
   if($picked.ContainsKey($id)){throw 'Duplicate physical-engine instance'}
   $picked[$id]=$item.Sample
 }
 return $picked
}

function Measure-JjamEnginePair($Before,$After,[long]$Owner,[long[]]$Desktop) {
 $game=if($Owner){$null}else{0.0}
 $dwm=0.0
 $other=0.0
 $added=$removed=$invalid=$paired=0
 foreach($id in $Before.Keys){if(!$After.ContainsKey($id)){$removed++}}
 foreach($id in $After.Keys){
   if(!$Before.ContainsKey($id)){$added++;continue}
   $a=$Before[$id]
   $b=$After[$id]
   # Timer100Ns is a duration counter, not an instantaneous percentage.
   if($a.CounterType -ne [Diagnostics.PerformanceCounterType]::Timer100Ns -or $b.CounterType -ne $a.CounterType -or
      $a.RawValue -lt 0 -or $b.RawValue -lt $a.RawValue -or $a.TimeStamp100nSec -le 0 -or
      $b.TimeStamp100nSec -le $a.TimeStamp100nSec){$invalid++;continue}
   $pct=100.0*($b.RawValue-$a.RawValue)/($b.TimeStamp100nSec-$a.TimeStamp100nSec)
   $paired++
   if($Owner -and $id -eq $Owner){$game=$pct}
   elseif($Desktop -contains $id){$dwm+=$pct}
   else{$other+=$pct}
 }
 # No imputation for a disappeared/reset game instance. Totals cover only
 # pairable instances. Keep raw percentages even when the sum exceeds 100.
 $total=if($null -ne $game -and $paired){$game+$dwm+$other}else{$null}
 return [ordered]@{gamePct=$game;dwmPct=$dwm;otherPct=$other;totalPct=$total
                    added=$added;removed=$removed;invalid=$invalid;paired=$paired}
}

if($PSCmdlet.ParameterSetName -eq 'Self'){
 $s='luid_0x00000000_0x000abcde_phys_0_eng_1_engtype_3D'
 $record=@{schema=2;sample=0;package='play-lmb-native103';gpu3dInstance='pid_31_'+$s
           gpuInstance='pid_31_luid_0x00000000_0x000ABCDE_phys_0'}
 if((Resolve-JjamEngineSuffix $record 31) -cne $s){throw 'Suffix selection'}
 $caught=$false
 try{$null=Resolve-JjamEngineSuffix $record 33}catch{$caught=$true}
 if(!$caught){throw 'Identity mismatch accepted'}
 function New-JjamSynthetic([long]$Raw,[long]$Stamp,[string]$Kind='Timer100Ns'){
   [Diagnostics.CounterSample]::new($Raw,0,1,1,1,$Stamp,[Diagnostics.PerformanceCounterType]$Kind)
 }
 $data=@{}
 foreach($name in @(('PID_31_'+$s.ToUpper()), ('pid_32_'+$s.Replace('eng_1','eng_11')),
                    ('pid_33_'+$s.Replace('phys_0','phys_1')), ('pid_34_'+$s+'#1'),
                    ('pid_35_'+$s.Replace('abcde','00000')), ('pid_36_x_'+$s))){
   $data[$name]=[pscustomobject]@{InstanceName=$name;Sample=(New-JjamSynthetic 100 1000)}
 }
 $a=Select-JjamEngineSamples $data $s
 if($a.Count -ne 1 -or !$a.ContainsKey([long]31)){throw 'Cross-engine match'}
 foreach($n in 32..38){$a[[long]$n]=New-JjamSynthetic 100 1000}
 $b=@{}
 foreach($n in 31..39){$b[[long]$n]=New-JjamSynthetic 110 1100}
 $b[[long]31]=New-JjamSynthetic 201 1100
 $b[[long]34]=New-JjamSynthetic 99 1100
 $b[[long]35]=New-JjamSynthetic 100 1000
 $b[[long]36]=New-JjamSynthetic 100 1100 'NumberOfItems64'
 $b.Remove([long]38)
 $out=Measure-JjamEnginePair $a $b 31 @(32,33)
 if($out.gamePct -ne 101 -or $out.dwmPct -ne 20 -or $out.otherPct -ne 10 -or $out.totalPct -ne 131 -or
    $out.added -ne 1 -or $out.removed -ne 1 -or $out.invalid -ne 3 -or $out.paired -ne 4){throw 'Deltas'}
 $missing=Measure-JjamEnginePair $a $b 38 @(32,33)
 if($null -ne $missing.gamePct -or $null -ne $missing.totalPct){throw 'Missing game was counted'}
 $base=Measure-JjamEnginePair $a $b 0 @(32,33)
 if($base.gamePct -ne 0 -or $base.otherPct -ne 111 -or $base.totalPct -ne 131){throw 'Baseline'}
 '{"syntheticPassed":6}'
 return
}

$gameProc=$null
try {
 if(![IO.Path]::IsPathFullyQualified($MemoryFile)){throw 'Absolute memory path required'}
 if(!$Baseline){
   $gameProc=[Diagnostics.Process]::GetProcessById($GameId)
   if($gameProc.HasExited){return}
   $birth=$gameProc.StartTime.ToUniversalTime()
 }
 $wait=[Diagnostics.Stopwatch]::StartNew()
 while($true){
   if($gameProc -and $gameProc.HasExited){return}
   if($wait.Elapsed.TotalSeconds -ge 45){throw 'Memory sampler not ready'}
   if([IO.File]::Exists($MemoryFile)){
     $stream=[IO.File]::Open($MemoryFile,'Open','Read','ReadWrite')
     try{
       $reader=[IO.StreamReader]::new($stream)
       try{$line=$reader.ReadLine()}finally{$reader.Dispose()}
     }finally{$stream.Dispose()}
     if($line -and $line.TrimEnd().EndsWith('}')){break}
   }
   Start-Sleep -Milliseconds 200
 }
 $row=ConvertFrom-Json -InputObject $line -AsHashtable
 $suffix=Resolve-JjamEngineSuffix $row $GameId
 if($gameProc){
   $expected=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot "../$($row.package)/Jjamppong.exe"))
   if($gameProc.HasExited){return}
   if($gameProc.Path -ine $expected -or ([datetime]$row.birthUtc).ToUniversalTime() -ne $birth){
      throw 'Stale memory sampler or different process'
   }
 }
 $category=[Diagnostics.PerformanceCounterCategory]::new('GPU Engine')
 $clock=[Diagnostics.Stopwatch]::StartNew()
 for($i=0;$i -le $Seconds;$i++){
   $delay=1000L*$i-$clock.ElapsedMilliseconds
   if($delay -gt 0){Start-Sleep -Milliseconds $delay}
   if($gameProc -and $gameProc.HasExited){break}
   $data=$category.ReadCategory()['Utilization Percentage']
   $now=[datetime]::UtcNow
   if($null -eq $data){throw 'Missing utilization data'}
   $next=Select-JjamEngineSamples $data $suffix
   if($gameProc -and $gameProc.HasExited){break}
   if($i){
     if($now -le $previous){throw 'UTC clock moved backwards'}
     $desktop=@(foreach($p in (Get-Process -Name dwm -ErrorAction SilentlyContinue)){
       try{[long]$p.Id}finally{$p.Dispose()}
     })
     $result=[ordered]@{t0=$previous.ToString('o');t1=$now.ToString('o')}
     $result+=Measure-JjamEnginePair $last $next $GameId $desktop
     $result|ConvertTo-Json -Compress
   }
   $last=$next
   $previous=$now
 }
} finally {
 if($gameProc){$gameProc.Dispose()}
}
