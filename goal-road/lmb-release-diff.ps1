#requires -Version 7.0
# Read the three pinned source archives in place. No downloads, extraction or game execution.
[CmdletBinding()]
param([string]$Directory = (Join-Path $PSScriptRoot '..\reports\vram\lmb-compare'))
$ErrorActionPreference = 'Stop'
$versions = [ordered]@{
    '0.5.1-source-09feacd' = '81b6fcc5f94ee8087fe0e34c314f3aa2c67ca264b1486194f63b7834ac14563f'
    '0.5.2-hotfix-experimental-source-42e1644' = '747b560abb3377b9ae70ffa96384dd291bc13441d41f7fe4ed6abf0d632c2640'
    '0.5.3-experimental-source-1d8f7e7' = 'be605cfd9ff3cd405a9f19eddf250410cf422d374755e242711cd1b920473634'
}
function Read-LmbSourceIndex([string]$Version) {
    $prefix = "larp-more-better-v$Version"
    $file = Get-Item -LiteralPath (Join-Path $Directory "$prefix.zip")
    $sha = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($sha -cne $versions[$Version]) { throw "Hash mismatch for $prefix" }
    $index = [System.Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
    $zip = [IO.Compression.ZipFile]::OpenRead($file.FullName)
    try {
        foreach ($entry in $zip.Entries) {
            if (!$entry.Name) { continue }
            if (!$entry.FullName.StartsWith("$prefix/", [StringComparison]::Ordinal)) { throw "Unexpected root in $prefix" }
            $name = $entry.FullName.Substring($prefix.Length+1)
            $stream = $entry.Open()
            try { $index.Add($name, [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)).ToLowerInvariant()) }
            finally { $stream.Dispose() }
        }
    } finally { $zip.Dispose() }
    [pscustomobject]@{ version=$Version; archive=$file.Name; sha256=$sha; bytes=$file.Length; files=$index.Count; entries=$index }
}
function Compare-LmbSourceIndex($Old,$New) {
    $paths = [System.Collections.Generic.SortedSet[string]]::new([StringComparer]::Ordinal)
    $paths.UnionWith($Old.entries.Keys)
    $paths.UnionWith($New.entries.Keys)
    $stats = [ordered]@{ same=0; modified=0; added=0; removed=0 }
    $changes = foreach ($name in $paths) {
        $a = $Old.entries[$name]
        $b = $New.entries[$name]
        if ($a -ceq $b) { $stats.same++; continue }
        $status = if (!$a) { 'added' } elseif (!$b) { 'removed' } else { 'modified' }
        $stats[$status]++
        [pscustomobject]@{ path=$name; status=$status; before=$a; after=$b }
    }
    if (($stats.same+$stats.modified+$stats.added -ne $New.files) -or
        ($stats.same+$stats.modified+$stats.removed -ne $Old.files)) { throw 'Inconsistent inventory' }
    [pscustomobject]@{ from=$Old.version; to=$New.version; counts=$stats; changes=@($changes) }
}
$inputs = @($versions.Keys | ForEach-Object { Read-LmbSourceIndex $_ })
[ordered]@{
    method='SHA-256 of uncompressed bytes per file, case-sensitive relative paths, excluding directory entries'
    sources=@($inputs | Select-Object version,archive,sha256,bytes,files)
    pairs=@(Compare-LmbSourceIndex $inputs[0] $inputs[1]
            Compare-LmbSourceIndex $inputs[1] $inputs[2])
} | ConvertTo-Json -Depth 8
