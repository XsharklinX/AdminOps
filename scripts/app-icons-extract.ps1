# Saca el icono de 48 px de cada archivo de la lista (JSON: [{src, dst}]) y lo guarda como PNG.
# Lo llama scripts/app-icons-local.py. Herramienta de desarrollo.
param([Parameter(Mandatory = $true)][string]$List)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class IconGrab {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern uint PrivateExtractIcons(string file, int index, int cx, int cy, IntPtr[] icons, uint[] ids, uint count, uint flags);
    [DllImport("user32.dll")]
    public static extern bool DestroyIcon(IntPtr icon);
}
'@
$jobs = Get-Content -LiteralPath $List -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($job in $jobs) {
    try {
        $handles = New-Object IntPtr[] 1
        $ids = New-Object uint32[] 1
        $n = [IconGrab]::PrivateExtractIcons($job.src, 0, 48, 48, $handles, $ids, 1, 0)
        if ($n -lt 1 -or $handles[0] -eq [IntPtr]::Zero) { continue }
        $icon = [System.Drawing.Icon]::FromHandle($handles[0])
        $bmp = $icon.ToBitmap()
        $bmp.Save($job.dst, [System.Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
        $icon.Dispose()
        [void][IconGrab]::DestroyIcon($handles[0])
    } catch {
        Write-Host "sin icono: $($job.src)"
    }
}
