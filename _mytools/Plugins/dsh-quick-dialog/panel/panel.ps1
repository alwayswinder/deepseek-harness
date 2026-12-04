# DSH quick dialog panel.
#
# A window of its own, drawn by this process rather than by the page: the Desktop
# shell exposes no window control to plugins, and the Host half runs in the
# ELECTRON_RUN_AS_NODE child, so the only way to have a window independent of
# DSH is to own one here.
#
# Three files are the whole protocol, and the Host owns two of them:
#   -PanelFile   the Workspace list, the Workspace and Session in front, and a show stamp
#   -CommandFile where a click lands; the Host relays it to the page
#   -WindowFile  this process's own geometry and unfolded Workspaces, so a
#                reopened panel comes back the way it was left
#
# The list is one owner-drawn panel rather than a ListBox: a ListBox rebuilds
# and repaints row by row, which reads as flicker and jumps whenever the data,
# the hover or the selection moves. One panel paints the whole block in a single
# double-buffered pass and scrolls by pixels.
#
# ASCII only: Windows PowerShell 5.1 reads a BOM-less file as ANSI. Every visible
# string comes from labels.json beside this script, read as UTF-8.

param(
    [Parameter(Mandatory = $true)][string]$DataDir,
    [Parameter(Mandatory = $true)][string]$PanelFile,
    [Parameter(Mandatory = $true)][string]$CommandFile,
    [Parameter(Mandatory = $true)][string]$WindowFile,
    [string]$LogFile = '',
    [int]$DshPid = 0,
    # zh or en; anything else follows the OS UI language.
    [string]$Locale = ''
)

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Core

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class QuickDialogWin32
{
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, string lParam);

    public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc callback, IntPtr lParam);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern int GetClassName(IntPtr hWnd, StringBuilder name, int max);
}
'@

try { [void][QuickDialogWin32]::SetProcessDPIAware() } catch { }

# The list surface: a panel that owns its own pixels and its own scroll offset.
# Without AutoScroll there is no system scrollbar to fight and no per-row
# invalidation; every change is one buffered repaint of the visible part.
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System;
using System.Windows.Forms;

public class QuickDialogList : Panel
{
    public int Offset;
    public int ContentHeight;
    public int WheelStep = 60;

    public QuickDialogList()
    {
        SetStyle(ControlStyles.OptimizedDoubleBuffer
            | ControlStyles.AllPaintingInWmPaint
            | ControlStyles.UserPaint
            | ControlStyles.ResizeRedraw, true);
        UpdateStyles();
        TabStop = false;
    }

    public void ScrollBy(int delta)
    {
        ScrollTo(Offset + delta);
    }

    public void ScrollTo(int value)
    {
        int max = Math.Max(0, ContentHeight - ClientSize.Height);
        if (value < 0) value = 0;
        if (value > max) value = max;
        if (value == Offset) return;
        Offset = value;
        Invalidate();
    }
}

// The wheel belongs to the list wherever the pointer is, not to whatever
// control happens to hold focus.
public class QuickDialogWheel : IMessageFilter
{
    private const int WmMouseWheel = 0x020A;

    public IntPtr List;

    public bool PreFilterMessage(ref Message message)
    {
        if (message.Msg != WmMouseWheel) return false;
        if (Control.FromHandle(message.HWnd) == null) return false;
        QuickDialogList list = Control.FromHandle(List) as QuickDialogList;
        if (list == null || !list.Created) return false;
        long packed = message.WParam.ToInt64();
        int delta = (short)((packed >> 16) & 0xFFFF);
        if (delta == 0) return true;
        list.ScrollBy(delta > 0 ? -list.WheelStep : list.WheelStep);
        return true;
    }
}
'@

# ---- constants --------------------------------------------------------------

# The message the Desktop main process listens for. It re-runs its own show(),
# which is what flips Electron's page visibility back to visible; without it a
# window hidden via its title-bar X comes back showing a frozen frame.
$script:ShowWindowMessage = 0x8001
# ShowWindow arguments: RESTORE undoes a minimize and also drops a maximized or
# fullscreen window back to its windowed size, so a window that is merely hidden
# gets SHOW instead.
$script:SwShow = 5
$script:SwRestore = 9
$script:Canvas = [System.Drawing.Color]::FromArgb(252, 252, 253)
$script:Ink = [System.Drawing.Color]::FromArgb(53, 59, 70)
$script:Muted = [System.Drawing.Color]::FromArgb(138, 145, 158)
$script:Faint = [System.Drawing.Color]::FromArgb(176, 182, 194)
$script:Hairline = [System.Drawing.Color]::FromArgb(233, 235, 240)
$script:Hover = [System.Drawing.Color]::FromArgb(242, 244, 248)
$script:AccentFill = [System.Drawing.Color]::FromArgb(76, 111, 255)
$script:AccentInk = [System.Drawing.Color]::White
# Dot states, in the values the sidebar's StateDot paints: success, attention,
# failure, idle, and the neutral ink of the ongoing loader.
$script:Live = [System.Drawing.Color]::FromArgb(34, 197, 94)
$script:AttentionDot = [System.Drawing.Color]::FromArgb(245, 158, 11)
$script:FailedDot = [System.Drawing.Color]::FromArgb(236, 19, 19)
$script:IdleDot = [System.Drawing.Color]::FromArgb(212, 212, 212)
$script:SpinInk = [System.Drawing.Color]::FromArgb(129, 133, 140)
$script:PlusIdle = [System.Drawing.Color]::FromArgb(146, 153, 166)
$script:ChevronIdle = [System.Drawing.Color]::FromArgb(186, 192, 203)
$script:PlusHalo = [System.Drawing.Color]::FromArgb(232, 236, 244)
$script:PlusHaloOnAccent = [System.Drawing.Color]::FromArgb(58, 255, 255, 255)
$script:ScrollThumb = [System.Drawing.Color]::FromArgb(96, 176, 182, 194)

# Wide enough for a Workspace title, its path and the activity stamp on one row.
$script:PanelWidth = 540
$script:PanelHeight = 566
$script:WorkspaceRowHeight = 56
$script:SessionRowHeight = 40
# The chip insets: the row reads as a surface rather than a full-bleed bar.
$script:RowInset = 10
$script:SessionIndent = 26
# Right edge of a Workspace row: the plus button and the unfold chevron.
$script:PlusCenterFromRight = 18
$script:ChevronCenterFromRight = 46

# Brushes and pens are created once: a hover repaints the block several times a
# second, and a brush per paint leaks GDI+ handles until the process runs out.
$script:BrushCanvas = New-Object System.Drawing.SolidBrush $script:Canvas
$script:BrushHover = New-Object System.Drawing.SolidBrush $script:Hover
$script:BrushAccent = New-Object System.Drawing.SolidBrush $script:AccentFill
$script:BrushInk = New-Object System.Drawing.SolidBrush $script:Ink
$script:BrushAccentInk = New-Object System.Drawing.SolidBrush $script:AccentInk
$script:BrushMuted = New-Object System.Drawing.SolidBrush $script:Muted
$script:BrushLive = New-Object System.Drawing.SolidBrush $script:Live
$script:BrushAttentionDot = New-Object System.Drawing.SolidBrush $script:AttentionDot
$script:BrushFailedDot = New-Object System.Drawing.SolidBrush $script:FailedDot
$script:BrushIdleDot = New-Object System.Drawing.SolidBrush $script:IdleDot
$script:BrushDetailOnAccent = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(228, 234, 255))
$script:BrushPlusIdle = New-Object System.Drawing.SolidBrush $script:PlusIdle
$script:BrushPlusHalo = New-Object System.Drawing.SolidBrush $script:PlusHalo
$script:BrushPlusHaloOnAccent = New-Object System.Drawing.SolidBrush $script:PlusHaloOnAccent
$script:BrushScrollThumb = New-Object System.Drawing.SolidBrush $script:ScrollThumb
$script:PenChevron = New-Object System.Drawing.Pen $script:ChevronIdle, 1.6
$script:PenChevronOnAccent = New-Object System.Drawing.Pen $script:AccentInk, 1.6
$script:PenPlus = New-Object System.Drawing.Pen $script:PlusIdle, 1.7
$script:PenPlusAccent = New-Object System.Drawing.Pen $script:AccentFill, 1.7
$script:PenPlusOnAccent = New-Object System.Drawing.Pen $script:AccentInk, 1.7
$script:PenFolder = New-Object System.Drawing.Pen $script:Faint, 1.4
$script:PenFolderOnAccent = New-Object System.Drawing.Pen $script:AccentInk, 1.4
$script:PenHairline = New-Object System.Drawing.Pen $script:Hairline, 1
# The ongoing loader: a faint full ring under a rotating arc, drawn the way the
# sidebar's StateDot draws it. On a selected row both strokes lift to white.
$script:PenSpinTrack = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(52, 129, 133, 140)), 1.6
$script:PenSpinArc = New-Object System.Drawing.Pen $script:SpinInk, 1.6
$script:PenSpinTrackOnAccent = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(90, 255, 255, 255)), 1.6
$script:PenSpinArcOnAccent = New-Object System.Drawing.Pen $script:AccentInk, 1.6

$script:Items = @()
$script:Rows = @()
$script:RowTops = @()
$script:ContentHeight = 0
# The ongoing loader's rotation, in degrees, and whether any visible row carries
# one: a panel with nothing running does not repaint on the animation tick.
$script:SpinnerAngle = 0
$script:HasLiveRow = $false
# Workspace ids that show their recent conversations. Space fills or empties
# the whole set; clicking a row that is already selected toggles just that id.
$script:Expanded = @{}
$script:SelectedIndex = -1
$script:HoverIndex = -1
$script:HoverPlus = $false
$script:CurrentId = $null
$script:CurrentSessionId = $null
$script:Anchor = $null
$script:LastRevision = -1
$script:LastShow = 0
$script:LastFitCount = -1
$script:ShownAt = [DateTime]::MinValue
$script:DshWindow = [IntPtr]::Zero
$script:DshWindowPid = 0
$script:Closing = $false
# A show stamp older than this was answered for a panel that is gone; a fresh one
# is a click whose answer is this window, even when that click is what started
# this process.
$script:ShowFreshMs = 10000

# ---- helpers ----------------------------------------------------------------

function Write-Log {
    param([string]$Message)
    if ([string]::IsNullOrWhiteSpace($LogFile)) { return }
    try {
        $stamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
        [System.IO.File]::AppendAllText($LogFile, "$stamp $Message`r`n", [System.Text.Encoding]::UTF8)
    } catch { }
}

function Read-JsonFile {
    param([string]$Path)
    try {
        if (-not [System.IO.File]::Exists($Path)) { return $null }
        $text = [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8)
        if ([string]::IsNullOrWhiteSpace($text)) { return $null }
        return $text | ConvertFrom-Json
    } catch {
        # A document half-written by a killed writer is skipped; the next tick
        # reads it again.
        return $null
    }
}

function Write-JsonFile {
    param([string]$Path, $Value)
    $json = $Value | ConvertTo-Json -Depth 6 -Compress
    $staged = "$Path.tmp"
    # No BOM: the Host parses this file with JSON.parse, which refuses one and
    # would then treat every click as no click at all.
    [System.IO.File]::WriteAllText($staged, $json, (New-Object System.Text.UTF8Encoding($false)))
    if ([System.IO.File]::Exists($Path)) { [System.IO.File]::Delete($Path) }
    [System.IO.File]::Move($staged, $Path)
}

function Read-Labels {
    $path = Join-Path ([System.IO.Path]::GetDirectoryName($PSCommandPath)) 'labels.json'
    $document = Read-JsonFile $path
    $language = $Locale
    if ([string]::IsNullOrWhiteSpace($language)) {
        # A Windows install whose display language is English still carries the
        # user's regional choice, and that is the better guess for this panel.
        $ui = [System.Globalization.CultureInfo]::CurrentUICulture.Name
        $region = [System.Globalization.CultureInfo]::CurrentCulture.Name
        if ($ui -like 'zh*' -or ($ui -eq 'en-US' -and $region -like 'zh*')) { $language = 'zh' } else { $language = 'en' }
    }
    $table = $null
    if ($null -ne $document) {
        $property = $document.PSObject.Properties[$language]
        if ($null -ne $property) { $table = $property.Value }
        if ($null -eq $table) {
            $fallback = $document.PSObject.Properties['en']
            if ($null -ne $fallback) { $table = $fallback.Value }
        }
    }
    if ($null -eq $table) {
        # A missing dictionary still leaves a usable window.
        $table = [pscustomobject]@{
            Title = 'Quick dialog'; Filter = 'Filter workspaces'; Hint = 'Click select, click again unfold, + new chat, Space unfold'
            Empty = 'No workspaces yet'; NoMatch = 'No matching workspace'; Sessions = '{0} sessions'
            Untitled = 'Untitled conversation'
            JustNow = 'just now'; Minutes = '{0} min ago'; Hours = '{0} h ago'; Days = '{0} d ago'
            Never = 'no activity'
        }
    }
    return $table
}

$script:Labels = Read-Labels

# Text that must not wrap and must end in an ellipsis when the row is too narrow.
$script:Ellipsis = New-Object System.Drawing.StringFormat
$script:Ellipsis.Trimming = [System.Drawing.StringTrimming]::EllipsisCharacter
$script:Ellipsis.FormatFlags = [System.Drawing.StringFormatFlags]::NoWrap
$script:Ellipsis.Alignment = [System.Drawing.StringAlignment]::Near
$script:EllipsisFar = $script:Ellipsis.Clone()
$script:EllipsisFar.Alignment = [System.Drawing.StringAlignment]::Far
$script:EllipsisCenter = $script:Ellipsis.Clone()
$script:EllipsisCenter.Alignment = [System.Drawing.StringAlignment]::Center

function Format-Text {
    param([string]$Template, [object[]]$Values)
    try { return [string]::Format($Template, $Values) } catch { return $Template }
}

function Format-Ago {
    param([double]$At)
    if (-not ($At -gt 0)) { return $script:Labels.Never }
    $age = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $At
    if ($age -lt 0) { $age = 0 }
    $minutes = [Math]::Floor($age / 60000)
    if ($minutes -lt 1) { return $script:Labels.JustNow }
    if ($minutes -lt 60) { return Format-Text $script:Labels.Minutes @([int]$minutes) }
    $hours = [Math]::Floor($minutes / 60)
    if ($hours -lt 24) { return Format-Text $script:Labels.Hours @([int]$hours) }
    return Format-Text $script:Labels.Days @([int][Math]::Floor($hours / 24))
}

# A conversation row has room for a short stamp only, and a row with no
# recorded activity shows none rather than the Workspace-level "no activity".
function Format-AgoShort {
    param([double]$At)
    if (-not ($At -gt 0)) { return '' }
    return Format-Ago $At
}

function Set-RoundedRegion {
    param([System.Windows.Forms.Form]$Form, [int]$Radius)
    if ($Form.Width -le 0 -or $Form.Height -le 0) { return }
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $Radius * 2
    $w = $Form.Width
    $h = $Form.Height
    $path.AddArc(0, 0, $d, $d, 180, 90)
    $path.AddArc($w - $d, 0, $d, $d, 270, 90)
    $path.AddArc($w - $d, $h - $d, $d, $d, 0, 90)
    $path.AddArc(0, $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    $previous = $Form.Region
    $Form.Region = New-Object System.Drawing.Region $path
    if ($null -ne $previous) { $previous.Dispose() }
    $path.Dispose()
}

function Find-DshWindow {
    param([int]$ProcessId)
    if ($ProcessId -le 0) { return [IntPtr]::Zero }
    if ($script:DshWindowPid -eq $ProcessId -and $script:DshWindow -ne [IntPtr]::Zero `
            -and [QuickDialogWin32]::IsWindow($script:DshWindow)) {
        return $script:DshWindow
    }
    $script:DshWindow = [IntPtr]::Zero
    $script:DshWindowPid = $ProcessId

    $process = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if ($null -ne $process -and $process.MainWindowHandle -ne [IntPtr]::Zero) {
        $script:DshWindow = $process.MainWindowHandle
        return $script:DshWindow
    }

    # MainWindowHandle reads 0 for a hidden window, so enumerate: the first
    # titled, visible-or-minimized top-level window of that process.
    $target = [uint32]$ProcessId
    $found = [IntPtr]::Zero
    $callback = [QuickDialogWin32+EnumProc]{
        param([IntPtr]$Handle, [IntPtr]$Extra)
        $owner = 0
        [void][QuickDialogWin32]::GetWindowThreadProcessId($Handle, [ref]$owner)
        if ($owner -ne $target) { return $true }
        if ([QuickDialogWin32]::GetWindowTextLength($Handle) -le 0) { return $true }
        if (-not ([QuickDialogWin32]::IsWindowVisible($Handle) -or [QuickDialogWin32]::IsIconic($Handle))) { return $true }
        $script:DshWindow = $Handle
        return $false
    }
    [void][QuickDialogWin32]::EnumWindows($callback, [IntPtr]::Zero)
    if ($found -ne [IntPtr]::Zero) { $script:DshWindow = $found }
    return $script:DshWindow
}

function Show-DshWindow {
    $handle = Find-DshWindow -ProcessId $DshPid
    if ($handle -eq [IntPtr]::Zero) {
        Write-Log 'no DSH window found; the conversation opens in a hidden window'
        return
    }
    try {
        if ([QuickDialogWin32]::IsIconic($handle)) {
            [void][QuickDialogWin32]::ShowWindow($handle, $script:SwRestore)
        } else {
            [void][QuickDialogWin32]::ShowWindow($handle, $script:SwShow)
        }
        [void][QuickDialogWin32]::SetForegroundWindow($handle)
        [void][QuickDialogWin32]::PostMessage($handle, $script:ShowWindowMessage, [IntPtr]::Zero, [IntPtr]::Zero)
    } catch {
        Write-Log "raising DSH failed: $($_.Exception.Message)"
    }
}

# ---- geometry ---------------------------------------------------------------

$script:SavedLeft = $null
$script:SavedTop = $null

# The window file carries the position and the unfolded Workspaces, so a panel
# that comes back after DSH restarts opens the way it was left. An id that is no
# longer in the list matches nothing when the rows are rebuilt.
function Read-WindowGeometry {
    $state = Read-JsonFile $WindowFile
    if ($null -eq $state) { return }
    if ($null -ne $state.left -and $null -ne $state.top) {
        $script:SavedLeft = [int]$state.left
        $script:SavedTop = [int]$state.top
    }
    $script:Expanded = @{}
    foreach ($id in @($state.expanded)) {
        if (-not [string]::IsNullOrWhiteSpace([string]$id)) { $script:Expanded[[string]$id] = $true }
    }
}

function Save-WindowGeometry {
    param([System.Windows.Forms.Form]$Form)
    if ($Form.WindowState -ne [System.Windows.Forms.FormWindowState]::Normal) { return }
    try {
        Write-JsonFile $WindowFile ([ordered]@{
            left = $Form.Left
            top = $Form.Top
            expanded = @($script:Expanded.Keys)
        })
    } catch {
        Write-Log "storing the window position failed: $($_.Exception.Message)"
    }
}

# The screen the pet asked for, with the fraction it named. Four screens and
# no anchor is a show nobody placed, so the caller falls back to memory.
function Get-PlacementArea {
    if ($null -eq $script:Anchor) { return $null }
    try {
        $screens = [System.Windows.Forms.Screen]::AllScreens
        $index = [int]$script:Anchor.screen
        if ($index -lt 0 -or $index -ge $screens.Count) { return $null }
        return $screens[$index].WorkingArea
    } catch {
        Write-Log "reading the pet's screen failed: $($_.Exception.Message)"
        return $null
    }
}

# Center the window vertically on that screen and put it where the pet is
# horizontally. The window size is only final once the form has autoscaled for
# the monitor DPI, so this runs again from Load and from every show.
function Place-Panel {
    $area = Get-PlacementArea
    if ($null -eq $area) { return $false }
    $form.Top = $area.Top + [int](($area.Height - $form.Height) / 2)
    $form.Left = $area.Left + [int]([double]$script:Anchor.fx * $area.Width) - [int]($form.Width / 2)
    $lowest = $area.Left + 12
    $highest = $area.Right - $form.Width - 12
    if ($form.Left -lt $lowest) { $form.Left = $lowest }
    if ($form.Left -gt $highest) { $form.Left = $highest }
    return $true
}

# A list of four Workspaces in a window sized for twelve leaves more empty
# surface than content, so the height follows the Workspace count until it
# reaches the design height. Unfolding then scrolls instead of growing the
# window: a window that changes size while you are reading moves everything.
function Fit-PanelHeight {
    $count = [Math]::Max([int]$script:Items.Count, 1)
    $chrome = 52 + 46 + 36 + 18
    $wanted = ($script:WorkspaceRowHeight * $count) + $chrome
    if ($wanted -lt 300) { $wanted = 300 }
    if ($wanted -gt $script:PanelHeight) { $wanted = $script:PanelHeight }
    if ($form.Height -eq $wanted) { return }
    $form.Height = $wanted
}

Read-WindowGeometry

# ---- window -----------------------------------------------------------------

$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$form.ShowInTaskbar = $false
$form.TopMost = $true
$form.KeyPreview = $true
$form.BackColor = $script:Canvas
$form.Text = $script:Labels.Title
$form.Width = $script:PanelWidth
$form.Height = $script:PanelHeight
$form.Padding = New-Object System.Windows.Forms.Padding(0)

$script:TitleFont = New-Object System.Drawing.Font('Microsoft YaHei UI', 11.5, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Point)
$script:RowTitleFont = New-Object System.Drawing.Font('Microsoft YaHei UI', 10.5, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Point)
$script:RowTitleBoldFont = New-Object System.Drawing.Font('Microsoft YaHei UI', 10.5, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Point)
$script:SessionFont = New-Object System.Drawing.Font('Microsoft YaHei UI', 9.75, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Point)
$script:SessionBoldFont = New-Object System.Drawing.Font('Microsoft YaHei UI', 9.75, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Point)
$script:SubFont = New-Object System.Drawing.Font('Microsoft YaHei UI', 8.5, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Point)
$script:InputFont = New-Object System.Drawing.Font('Microsoft YaHei UI', 10.5, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Point)

# The list: one owner-drawn surface that scrolls itself.
$list = New-Object QuickDialogList
$list.Dock = [System.Windows.Forms.DockStyle]::Fill
$list.BackColor = $script:Canvas
$list.Margin = New-Object System.Windows.Forms.Padding(0)

# Header: the title and the close control.
$header = New-Object System.Windows.Forms.Panel
$header.Dock = [System.Windows.Forms.DockStyle]::Top
$header.Height = 52
$header.BackColor = $script:Canvas

$title = New-Object System.Windows.Forms.Label
$title.Text = $script:Labels.Title
$title.Font = $script:TitleFont
$title.ForeColor = $script:Ink
$title.AutoSize = $false
$title.Left = 20
$title.Top = 18
$title.Width = 320
$title.Height = 26
$header.Controls.Add($title)

$close = New-Object System.Windows.Forms.Label
$close.Text = [char]0x00D7
$close.Font = New-Object System.Drawing.Font('Segoe UI', 13)
$close.ForeColor = $script:Muted
$close.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
$close.Left = $script:PanelWidth - 46
$close.Top = 14
$close.Width = 26
$close.Height = 26
$close.Cursor = [System.Windows.Forms.Cursors]::Hand
$header.Controls.Add($close)

# Filter field: a borderless box over a hairline frame.
$searchFrame = New-Object System.Windows.Forms.Panel
$searchFrame.Dock = [System.Windows.Forms.DockStyle]::Top
$searchFrame.Height = 46
$searchFrame.BackColor = $script:Canvas
$searchFrame.Padding = New-Object System.Windows.Forms.Padding(20, 0, 20, 10)

$searchBox = New-Object System.Windows.Forms.Panel
$searchBox.Dock = [System.Windows.Forms.DockStyle]::Fill
$searchBox.BackColor = [System.Drawing.Color]::FromArgb(245, 246, 249)
$searchBox.Padding = New-Object System.Windows.Forms.Padding(10, 6, 10, 6)
$searchFrame.Controls.Add($searchBox)

$search = New-Object System.Windows.Forms.TextBox
$search.BorderStyle = [System.Windows.Forms.BorderStyle]::None
$search.Font = $script:InputFont
$search.ForeColor = $script:Ink
$search.BackColor = $searchBox.BackColor
$search.Width = 300
$search.Left = 10
$search.Top = 6
$search.Height = 24
$searchBox.Controls.Add($search)

# The filter's own prompt: a label over the box rather than the system cue
# banner, which one theme draws too faintly to read on this surface.
$placeholder = New-Object System.Windows.Forms.Label
$placeholder.Text = $script:Labels.Filter
$placeholder.Font = $script:InputFont
$placeholder.ForeColor = [System.Drawing.Color]::FromArgb(158, 165, 178)
$placeholder.BackColor = $searchBox.BackColor
$placeholder.AutoSize = $false
$placeholder.Left = 10
$placeholder.Top = 6
$placeholder.Width = 300
$placeholder.Height = 24
$placeholder.Cursor = [System.Windows.Forms.Cursors]::IBeam
$searchBox.Controls.Add($placeholder)
$placeholder.BringToFront()
$placeholder.add_Click({ $search.Focus() })
$searchBox.add_Resize({
    $width = $searchBox.ClientSize.Width - 20
    if ($width -lt 40) { $width = 40 }
    $search.Left = 10
    $search.Width = $width
    $placeholder.Left = 10
    $placeholder.Width = $width
    $top = [int](($searchBox.ClientSize.Height - $search.PreferredHeight) / 2)
    if ($top -lt 0) { $top = 0 }
    $search.Top = $top
    $placeholder.Top = $top
    $placeholder.Height = $search.PreferredHeight
})

$footer = New-Object System.Windows.Forms.Panel
$footer.Dock = [System.Windows.Forms.DockStyle]::Bottom
$footer.Height = 36
$footer.BackColor = $script:Canvas

$hint = New-Object System.Windows.Forms.Label
$hint.Text = $script:Labels.Hint
$hint.Font = $script:SubFont
$hint.ForeColor = $script:Muted
$hint.AutoSize = $false
$hint.Left = 20
$hint.Top = 8
$hint.Width = $script:PanelWidth - 40
$hint.Height = 20
$footer.Controls.Add($hint)

# Empty state: the list draws rows only, so a message of its own says why none
# are there. It sits over the list and never takes a click.
$emptyLabel = New-Object System.Windows.Forms.Label
$emptyLabel.Text = $script:Labels.Empty
$emptyLabel.Font = $script:SubFont
$emptyLabel.ForeColor = $script:Muted
$emptyLabel.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
$emptyLabel.BackColor = $script:Canvas
$emptyLabel.AutoSize = $false
$emptyLabel.Left = 0
$emptyLabel.Top = 100
$emptyLabel.Width = $script:PanelWidth
$emptyLabel.Height = 60
$emptyLabel.Visible = $false

# Layout order: WinForms docks from the last control in the collection to the
# first, so the Fill list goes in first (it takes what the edges leave), the
# header after the filter frame (it claims the topmost strip), and the empty
# message last so it paints over the list.
$form.Controls.Add($list)
$form.Controls.Add($searchFrame)
$form.Controls.Add($header)
$form.Controls.Add($footer)
$form.Controls.Add($emptyLabel)

$form.add_Shown({
    Set-RoundedRegion $form 14
    try {
        $preference = 2
        [void][QuickDialogWin32]::DwmSetWindowAttribute($form.Handle, 33, [ref]$preference, 4)
    } catch { }
    try {
        $script:Wheel = New-Object QuickDialogWheel
        $script:Wheel.List = $list.Handle
        [System.Windows.Forms.Application]::AddMessageFilter($script:Wheel)
    } catch {
        Write-Log "routing the wheel failed: $($_.Exception.Message)"
    }
})

# Autoscaling settles the window size while the form loads, so the first
# placement (which runs before Show) may still be using the design size. Doing
# it again here is what keeps the window centered on its first appearance.
$form.add_Load({
    Fit-PanelHeight
    [void](Place-Panel)
})

# ---- rows -------------------------------------------------------------------

function New-WorkspaceRow {
    param($Item)
    $id = [string]$Item.workspaceId
    $count = 0
    if ($null -ne $Item.sessions) { $count = [int]$Item.sessions }
    $recentCount = 0
    if ($null -ne $Item.recent) { $recentCount = @($Item.recent).Count }
    return [pscustomobject]@{
        kind = 'workspace'
        workspaceId = $id
        sessionId = ''
        title = [string]$Item.title
        detail = (Format-Text $script:Labels.Sessions @($count)) + '  -  ' + (Format-Ago ([double]$Item.updatedAt))
        expanded = $script:Expanded.ContainsKey($id)
        expandable = ($recentCount -gt 0)
        current = ($script:CurrentId -ne $null -and $id -eq [string]$script:CurrentId)
        state = [string]$Item.state
        height = $script:WorkspaceRowHeight
    }
}

function New-SessionRow {
    param($Recent, [string]$WorkspaceId)
    $id = [string]$Recent.sessionId
    $sessionTitle = [string]$Recent.title
    if ([string]::IsNullOrWhiteSpace($sessionTitle)) { $sessionTitle = $script:Labels.Untitled }
    return [pscustomobject]@{
        kind = 'session'
        workspaceId = $WorkspaceId
        sessionId = $id
        title = $sessionTitle
        detail = Format-AgoShort ([double]$Recent.updatedAt)
        expanded = $false
        expandable = $false
        current = ($script:CurrentSessionId -ne $null -and $id -eq [string]$script:CurrentSessionId)
        state = [string]$Recent.state
        height = $script:SessionRowHeight
    }
}

# The selected row survives a rebuild: filters, refreshes and folding all
# rebuild the list, and losing the selection on a repaint reads as a jump.
function Get-SelectedKey {
    if ($script:SelectedIndex -lt 0 -or $script:SelectedIndex -ge $script:Rows.Count) { return $null }
    $row = $script:Rows[$script:SelectedIndex]
    if ($row.kind -eq 'workspace') { return "w:$($row.workspaceId)" }
    return "s:$($row.sessionId)"
}

function Get-RowKey {
    param($Row)
    if ($Row.kind -eq 'workspace') { return "w:$($Row.workspaceId)" }
    return "s:$($Row.sessionId)"
}

# Lay the rows out from the top and hand the total height to the panel. Scroll
# offset is not touched: unfolding under a row moves what follows it, not what
# is already on screen.
function Apply-Layout {
    $tops = New-Object 'System.Collections.Generic.List[int]'
    $y = 0
    foreach ($row in $script:Rows) {
        $tops.Add($y)
        $y += [int]$row.height
    }
    $script:RowTops = $tops.ToArray()
    $script:ContentHeight = $y
    $list.ContentHeight = $y
    $list.ScrollTo($list.Offset)
    $list.Invalidate()
}

function Rebuild-Rows {
    $query = $search.Text.Trim()
    $previous = Get-SelectedKey
    $rows = New-Object System.Collections.ArrayList
    foreach ($item in $script:Items) {
        $recent = @()
        if ($null -ne $item.recent) { $recent = @($item.recent) }
        if ($recent.Count -gt 0) {
            $recent = @($recent | Sort-Object -Property updatedAt -Descending)
            if ($recent.Count -gt 3) { $recent = @($recent[0..2]) }
        }
        $workspaceMatches = $true
        $matchingRecent = @()
        if ($query -ne '') {
            $haystack = ([string]$item.title) + ' ' + ([string]$item.path)
            foreach ($entry in $recent) { $haystack = $haystack + ' ' + [string]$entry.title }
            $workspaceMatches = ($haystack.IndexOf($query, [System.StringComparison]::OrdinalIgnoreCase) -ge 0)
            foreach ($entry in $recent) {
                if (([string]$entry.title).IndexOf($query, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
                    $matchingRecent += $entry
                }
            }
        }
        if (-not $workspaceMatches) { continue }
        $id = [string]$item.workspaceId
        $expanded = $script:Expanded.ContainsKey($id)
        # A query unfolds what it matched, so a search reaches conversations
        # without the person having to fold each Workspace open first.
        if ($query -ne '') { $expanded = $true }
        [void]$rows.Add((New-WorkspaceRow $item))
        if (-not $expanded) { continue }
        $shown = $recent
        if ($query -ne '') { $shown = $matchingRecent }
        foreach ($entry in $shown) { [void]$rows.Add((New-SessionRow $entry $id)) }
    }

    $script:Rows = @($rows)
    $script:HasLiveRow = @($script:Rows | Where-Object { [string]$_.state -eq 'running' }).Count -gt 0
    if ($script:Rows.Count -eq 0) {
        $script:SelectedIndex = -1
        $script:HoverIndex = -1
        $script:HoverPlus = $false
        $emptyLabel.Text = if ($query -ne '') { $script:Labels.NoMatch } else { $script:Labels.Empty }
        $emptyLabel.Top = [int](($form.ClientSize.Height - $emptyLabel.Height) / 2)
        $emptyLabel.Visible = $true
        $emptyLabel.BringToFront()
        Apply-Layout
        return
    }
    $emptyLabel.Visible = $false

    $restored = -1
    if ($null -ne $previous) {
        for ($i = 0; $i -lt $script:Rows.Count; $i++) {
            if ((Get-RowKey $script:Rows[$i]) -eq $previous) { $restored = $i; break }
        }
    }
    if ($restored -lt 0) {
        # Nothing was selected: lead with the Workspace in front, then the top row.
        for ($i = 0; $i -lt $script:Rows.Count; $i++) {
            if ($script:Rows[$i].current -and $script:Rows[$i].kind -eq 'workspace') { $restored = $i; break }
        }
    }
    if ($restored -lt 0) { $restored = 0 }
    $script:SelectedIndex = $restored
    $script:HoverIndex = -1
    $script:HoverPlus = $false
    Apply-Layout
}

function Get-RowIndexAt {
    param([int]$ContentY)
    if ($ContentY -lt 0) { return -1 }
    for ($i = 0; $i -lt $script:Rows.Count; $i++) {
        $top = $script:RowTops[$i]
        if ($ContentY -lt $top) { return -1 }
        if ($ContentY -lt ($top + [int]$script:Rows[$i].height)) { return $i }
    }
    return -1
}

# The plus button owns the right end of a Workspace row; its hit area is the
# same circle the row draws.
function Test-PlusHit {
    param([int]$Index, [int]$X)
    if ($Index -lt 0 -or $Index -ge $script:Rows.Count) { return $false }
    if ($script:Rows[$Index].kind -ne 'workspace') { return $false }
    try {
        $center = $list.ClientSize.Width - $script:RowInset - 6 - $script:PlusCenterFromRight
        return ([Math]::Abs($X - $center) -le 13)
    } catch {
        return $false
    }
}

function Update-Hover {
    param([int]$X, [int]$Y)
    $contentY = $Y + $list.Offset
    $index = Get-RowIndexAt $contentY
    $plus = (Test-PlusHit $index $X)
    if ($index -eq $script:HoverIndex -and $plus -eq $script:HoverPlus) { return }
    $script:HoverIndex = $index
    $script:HoverPlus = $plus
    $list.Invalidate()
}

# ---- data -------------------------------------------------------------------

function Read-PanelState {
    $state = Read-JsonFile $PanelFile
    if ($null -eq $state) { return }
    # The Host writes this field every few seconds: a panel whose Host was killed
    # would otherwise keep the window (and the single-instance mutex) for a DSH
    # that no longer exists.
    if ($null -ne $state.aliveAt) {
        $age = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [int64]$state.aliveAt
        if ($age -gt 15000) {
            Write-Log 'host heartbeat lost; ending the panel'
            [System.Windows.Forms.Application]::Exit()
            return
        }
    }
    $revision = 0
    if ($null -ne $state.revision) { $revision = [int]$state.revision }
    $show = 0
    if ($null -ne $state.showAt) { $show = [int64]$state.showAt }
    $items = @()
    if ($null -ne $state.items) { $items = @($state.items | Sort-Object -Property updatedAt -Descending) }
    $current = $null
    if ($null -ne $state.currentWorkspaceId) { $current = [string]$state.currentWorkspaceId }
    $currentSession = $null
    if ($null -ne $state.currentSessionId) { $currentSession = [string]$state.currentSessionId }
    if ($null -ne $state.anchor) { $script:Anchor = $state.anchor } else { $script:Anchor = $null }

    if ($revision -ne $script:LastRevision) {
        $script:LastRevision = $revision
        $script:Items = $items
        $script:CurrentId = $current
        $script:CurrentSessionId = $currentSession
        Rebuild-Rows
    } elseif ($current -ne $script:CurrentId -or $currentSession -ne $script:CurrentSessionId) {
        $script:CurrentId = $current
        $script:CurrentSessionId = $currentSession
        $list.Invalidate()
    }

    if ($show -ne $script:LastShow) {
        $script:LastShow = $show
        # The file outlives this process, so a stamp older than the click that
        # brought the panel up says nothing about now.
        $age = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $show
        if ($show -gt 0 -and $age -le $script:ShowFreshMs) { Show-Panel }
    }
}

# ---- behaviour --------------------------------------------------------------

# The unfolded set survives a reopen: it is read from the window file when this
# process starts and only an explicit click or Space changes it.
function Show-Panel {
    $search.Text = ''
    $placeholder.Visible = $true
    if ($script:LastFitCount -ne $script:Items.Count) {
        Fit-PanelHeight
        $script:LastFitCount = $script:Items.Count
    }
    # A fresh open scrolls to the top rather than to wherever the last visit was.
    $list.Offset = 0
    $script:SelectedIndex = -1
    Rebuild-Rows
    # A pet request names the screen it came from and the pet's position on it as
    # a fraction, which two processes with different DPI awareness can share. The
    # remembered position is only for a show that names no screen.
    $placed = Place-Panel
    if (-not $placed) {
        if ($null -ne $script:SavedLeft -and $null -ne $script:SavedTop) {
            $form.Left = $script:SavedLeft
            $form.Top = $script:SavedTop
        } else {
            $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
            $form.Left = $area.Left + [int](($area.Width - $form.Width) / 2)
            $form.Top = $area.Top + [int](($area.Height - $form.Height) / 2) - 40
        }
    }
    # A remembered position can belong to a monitor that is gone.
    $visible = $false
    foreach ($screen in [System.Windows.Forms.Screen]::AllScreens) {
        if ($screen.WorkingArea.IntersectsWith($form.Bounds)) { $visible = $true; break }
    }
    if (-not $visible) {
        $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
        $form.Left = $area.Left + [int](($area.Width - $form.Width) / 2)
        $form.Top = $area.Top + [int](($area.Height - $form.Height) / 2)
    }
    $script:ShownAt = [DateTime]::UtcNow
    $form.Show()
    $area = Get-PlacementArea
    if ($null -ne $area) {
        Write-Log ("panel shown at " + $form.Left + "," + $form.Top + " " + $form.Width + "x" + $form.Height +
            " on screen " + $script:Anchor.screen + " (" + $area.Left + "," + $area.Top + " " + $area.Width + "x" + $area.Height + ")")
    }
    [void][QuickDialogWin32]::SetForegroundWindow($form.Handle)
    $form.Activate()
    $search.Focus()
    $list.Invalidate()
}

function Hide-Panel {
    if ($form.Visible) { $form.Hide() }
}

function Open-Workspace {
    param([string]$WorkspaceId)
    if ([string]::IsNullOrWhiteSpace($WorkspaceId)) { return }
    try {
        Write-JsonFile $CommandFile ([ordered]@{
            command = 'open'
            workspaceId = $WorkspaceId
            at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        })
    } catch {
        Write-Log "writing the command failed: $($_.Exception.Message)"
        return
    }
    Write-Log "open new conversation requested in workspace $WorkspaceId"
    Show-DshWindow
    Hide-Panel
}

function Open-Session {
    param([string]$SessionId)
    if ([string]::IsNullOrWhiteSpace($SessionId)) { return }
    try {
        Write-JsonFile $CommandFile ([ordered]@{
            command = 'open-session'
            sessionId = $SessionId
            at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        })
    } catch {
        Write-Log "writing the command failed: $($_.Exception.Message)"
        return
    }
    Write-Log "open conversation requested: $SessionId"
    Show-DshWindow
    Hide-Panel
}

# Unfolding grows the content under the selected row and leaves the scroll
# offset alone, so the row you clicked stays exactly where it was.
function Toggle-ExpandRow {
    param([string]$WorkspaceId)
    if ([string]::IsNullOrWhiteSpace($WorkspaceId)) { return }
    if ($script:Expanded.ContainsKey($WorkspaceId)) { $script:Expanded.Remove($WorkspaceId) }
    else { $script:Expanded[$WorkspaceId] = $true }
    # Stored on the click rather than only when the window closes: the panel is
    # hidden far more often than closed, and DSH can end while it is folded away.
    Save-WindowGeometry $form
    Rebuild-Rows
    Ensure-SelectedVisible
}

# Bring the selected row just into view without moving anything already in view.
function Ensure-SelectedVisible {
    if ($script:SelectedIndex -lt 0 -or $script:SelectedIndex -ge $script:Rows.Count) { return }
    $top = $script:RowTops[$script:SelectedIndex]
    $height = [int]$script:Rows[$script:SelectedIndex].height
    $viewTop = $list.Offset
    $viewBottom = $list.Offset + $list.ClientSize.Height
    if ($top -lt $viewTop) { $list.ScrollTo($top) }
    elseif (($top + $height) -gt $viewBottom) { $list.ScrollTo($top + $height - $list.ClientSize.Height) }
}

# ---- paint ------------------------------------------------------------------

# One row mark, drawn the way the sidebar's StateDot draws it: a rotating arc
# while the agent works, and a solid dot for a pending request, a failed or
# unread completion, and a conversation already read.
function Draw-StateGlyph {
    param($Graphics, [string]$State, [int]$CenterX, [int]$CenterY, [bool]$OnAccent = $false)
    switch ($State) {
        'running' {
            $size = 14
            $rect = New-Object System.Drawing.RectangleF(
                ($CenterX - ($size / 2)), ($CenterY - ($size / 2)), $size, $size)
            $track = if ($OnAccent) { $script:PenSpinTrackOnAccent } else { $script:PenSpinTrack }
            $arc = if ($OnAccent) { $script:PenSpinArcOnAccent } else { $script:PenSpinArc }
            $Graphics.DrawEllipse($track, $rect)
            $Graphics.DrawArc($arc, $rect, [int]$script:SpinnerAngle, 90)
        }
        'attention' {
            $Graphics.FillEllipse($script:BrushAttentionDot, ($CenterX - 3), ($CenterY - 3), 6, 6)
        }
        'failed' {
            $Graphics.FillEllipse($script:BrushFailedDot, ($CenterX - 3), ($CenterY - 3), 6, 6)
        }
        'unread' {
            $Graphics.FillEllipse($script:BrushLive, ($CenterX - 3), ($CenterY - 3), 6, 6)
        }
        default {
            $Graphics.FillEllipse($script:BrushIdleDot, ($CenterX - 3), ($CenterY - 3), 6, 6)
        }
    }
}

function Draw-WorkspaceRow {
    param($Graphics, $Row, [int]$Index, [int]$Top, [int]$Width)
    $selected = ($Index -eq $script:SelectedIndex)
    $hovered = ($Index -eq $script:HoverIndex)
    $size = $script:WorkspaceRowHeight
    $chip = New-Object System.Drawing.RectangleF(($script:RowInset), ($Top + 3), `
        ($Width - ($script:RowInset * 2) - 6), ($size - 6))
    $chipPath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $radius = 8
    $diameter = $radius * 2
    $chipPath.AddArc($chip.Left, $chip.Top, $diameter, $diameter, 180, 90)
    $chipPath.AddArc(($chip.Right - $diameter), $chip.Top, $diameter, $diameter, 270, 90)
    $chipPath.AddArc(($chip.Right - $diameter), ($chip.Bottom - $diameter), $diameter, $diameter, 0, 90)
    $chipPath.AddArc($chip.Left, ($chip.Bottom - $diameter), $diameter, $diameter, 90, 90)
    $chipPath.CloseFigure()
    $background = if ($selected) { $script:BrushAccent } elseif ($hovered) { $script:BrushHover } else { $script:BrushCanvas }
    $Graphics.FillPath($background, $chipPath)
    $chipPath.Dispose()

    $titleColor = if ($selected) { $script:BrushAccentInk } else { $script:BrushInk }
    $detailColor = if ($selected) { $script:BrushDetailOnAccent } else { $script:BrushMuted }
    $titleFont = if ($Row.current) { $script:RowTitleBoldFont } else { $script:RowTitleFont }

    $textLeft = $chip.Left + 34
    # Room on the right for the plus and the chevron.
    $titleRect = New-Object System.Drawing.RectangleF($textLeft, ($Top + 9), ($chip.Width - 34 - 58), 24)
    $Graphics.DrawString([string]$Row.title, $titleFont, $titleColor, $titleRect, $script:Ellipsis)

    $detailRect = New-Object System.Drawing.RectangleF($textLeft, ($Top + 32), ($chip.Width - 34 - 58), 20)
    $Graphics.DrawString([string]$Row.detail, $script:SubFont, $detailColor, $detailRect, $script:Ellipsis)

    # The leading mark: the state of the busiest conversation inside, and a folder
    # outline when there is nothing to report. Both are drawn rather than loaded,
    # so the panel ships one file. The mark reports state, not focus, and several
    # Workspaces can carry one at once; the Workspace in front is named by its
    # bold title.
    $centerX = $chip.Left + 18
    $centerY = $Top + 28
    if ([string]$Row.state -notin @('attention', 'running', 'failed', 'unread')) {
        $folderPen = if ($selected) { $script:PenFolderOnAccent } else { $script:PenFolder }
        $Graphics.DrawRectangle($folderPen, ($centerX - 5), ($centerY - 4), 10, 8)
        $Graphics.DrawLine($folderPen, ($centerX - 5), ($centerY - 1), ($centerX + 5), ($centerY - 1))
    } else {
        Draw-StateGlyph $Graphics ([string]$Row.state) $centerX $centerY $selected
    }

    # The plus starts a new conversation here; the chevron reports whether the
    # conversations under this row are unfolded.
    $plusX = $Width - $script:RowInset - 6 - $script:PlusCenterFromRight
    $plusActive = ($hovered -and $script:HoverPlus)
    if ($plusActive) {
        $halo = if ($selected) { $script:BrushPlusHaloOnAccent } else { $script:BrushPlusHalo }
        $Graphics.FillEllipse($halo, ($plusX - 12), ($centerY - 12), 24, 24)
    }
    $plusPen = if ($selected) { $script:PenPlusOnAccent } elseif ($plusActive) { $script:PenPlusAccent } else { $script:PenPlus }
    $Graphics.DrawLine($plusPen, ($plusX - 5), $centerY, ($plusX + 5), $centerY)
    $Graphics.DrawLine($plusPen, $plusX, ($centerY - 5), $plusX, ($centerY + 5))

    if ($Row.expandable) {
        $chevronPen = if ($selected) { $script:PenChevronOnAccent } else { $script:PenChevron }
        $chevronX = $Width - $script:RowInset - 6 - $script:ChevronCenterFromRight
        if ($Row.expanded) {
            $Graphics.DrawLine($chevronPen, ($chevronX - 4), ($centerY - 2), $chevronX, ($centerY + 2))
            $Graphics.DrawLine($chevronPen, $chevronX, ($centerY + 2), ($chevronX + 4), ($centerY - 2))
        } else {
            $Graphics.DrawLine($chevronPen, ($chevronX - 2), ($centerY - 4), ($chevronX + 2), $centerY)
            $Graphics.DrawLine($chevronPen, ($chevronX + 2), $centerY, ($chevronX - 2), ($centerY + 4))
        }
    }
}

function Draw-SessionRow {
    param($Graphics, $Row, [int]$Index, [int]$Top, [int]$Width)
    $selected = ($Index -eq $script:SelectedIndex)
    $hovered = ($Index -eq $script:HoverIndex)
    $size = $script:SessionRowHeight
    $chip = New-Object System.Drawing.RectangleF(($script:RowInset + $script:SessionIndent), ($Top + 2), `
        ($Width - ($script:RowInset * 2) - $script:SessionIndent - 6), ($size - 4))
    $background = if ($selected) { $script:BrushAccent } elseif ($hovered) { $script:BrushHover } else { $script:BrushCanvas }
    $Graphics.FillRectangle($background, $chip)

    $titleColor = if ($selected) { $script:BrushAccentInk } else { $script:BrushInk }
    $stampColor = if ($selected) { $script:BrushDetailOnAccent } else { $script:BrushMuted }
    $titleFont = if ($Row.current) { $script:SessionBoldFont } else { $script:SessionFont }

    # The mark carries the same state the sidebar's row does: a rotating arc while
    # the agent works, an amber dot while it waits for an answer, a red dot when an
    # unread completion failed, a green dot for an unread completion, and a grey dot
    # once read. The conversation in the main view is named by its bold title.
    $markX = $chip.Left + 12
    $markY = $Top + 20
    Draw-StateGlyph $Graphics ([string]$Row.state) $markX $markY $selected

    $stamp = [string]$Row.detail
    $stampWidth = 92
    $titleRect = New-Object System.Drawing.RectangleF(($chip.Left + 24), ($Top + 9), ($chip.Width - 24 - $stampWidth), 24)
    $Graphics.DrawString([string]$Row.title, $titleFont, $titleColor, $titleRect, $script:Ellipsis)
    if ($stamp -ne '') {
        $stampRect = New-Object System.Drawing.RectangleF(($chip.Right - $stampWidth - 6), ($Top + 10), $stampWidth, 22)
        $Graphics.DrawString($stamp, $script:SubFont, $stampColor, $stampRect, $script:EllipsisFar)
    }
}

function Draw-ScrollBar {
    param($Graphics, [int]$Width, [int]$ViewHeight)
    if ($script:ContentHeight -le $ViewHeight) { return }
    $track = $ViewHeight - 12
    if ($track -lt 24) { return }
    $thumb = [int]($track * $ViewHeight / $script:ContentHeight)
    if ($thumb -lt 24) { $thumb = 24 }
    $max = $script:ContentHeight - $ViewHeight
    $position = 0
    if ($max -gt 0) { $position = [int](($track - $thumb) * $list.Offset / $max) }
    $Graphics.FillRectangle($script:BrushScrollThumb, ($Width - 6), (6 + $position), 3, $thumb)
}

$list.add_Paint({
    param($sender, $event)
    $graphics = $event.Graphics
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
    $width = $list.ClientSize.Width
    $height = $list.ClientSize.Height
    $graphics.Clear($script:Canvas)
    $offset = $list.Offset
    for ($i = 0; $i -lt $script:Rows.Count; $i++) {
        $top = $script:RowTops[$i] - $offset
        $rowHeight = [int]$script:Rows[$i].height
        if (($top + $rowHeight) -lt 0) { continue }
        if ($top -gt $height) { break }
        if ($script:Rows[$i].kind -eq 'session') {
            Draw-SessionRow $graphics $script:Rows[$i] $i $top $width
        } else {
            Draw-WorkspaceRow $graphics $script:Rows[$i] $i $top $width
        }
    }
    Draw-ScrollBar $graphics $width $height
})

# ---- input ------------------------------------------------------------------

$close.add_Click({ Hide-Panel })
$search.add_TextChanged({
    $placeholder.Visible = ($search.Text.Length -eq 0)
    $list.Offset = 0
    Rebuild-Rows
})

# One keyboard handler for the whole window: KeyPreview sends every key here
# first. Handling it per control would run the action twice, once from the form
# and once from the control that still received the key.
$form.add_KeyDown({
    param($sender, $event)
    if ($event.KeyCode -eq [System.Windows.Forms.Keys]::Escape) {
        Hide-Panel
        $event.SuppressKeyPress = $true
        return
    }
    if ($event.KeyCode -eq [System.Windows.Forms.Keys]::Enter) {
        if ($script:SelectedIndex -ge 0 -and $script:SelectedIndex -lt $script:Rows.Count) {
            $row = $script:Rows[$script:SelectedIndex]
            if ($row.kind -eq 'session') { Open-Session ([string]$row.sessionId) }
            else { Toggle-ExpandRow ([string]$row.workspaceId) }
            $event.SuppressKeyPress = $true
        }
        return
    }
    if ($event.KeyCode -eq [System.Windows.Forms.Keys]::Space) {
        # An empty filter means the person is not typing, so Space unfolds the
        # selected Workspace. With text in the box it stays a space.
        if ($form.ActiveControl -eq $search -and $search.Text.Length -gt 0) { return }
        if ($script:SelectedIndex -ge 0 -and $script:SelectedIndex -lt $script:Rows.Count) {
            # A conversation row stands for its Workspace here: the row under the
            # selection is what Space opens or closes.
            Toggle-ExpandRow ([string]$script:Rows[$script:SelectedIndex].workspaceId)
            $event.SuppressKeyPress = $true
        }
        return
    }
    if ($event.KeyCode -eq [System.Windows.Forms.Keys]::Down -or $event.KeyCode -eq [System.Windows.Forms.Keys]::Up) {
        if ($script:Rows.Count -eq 0) { return }
        $step = if ($event.KeyCode -eq [System.Windows.Forms.Keys]::Down) { 1 } else { -1 }
        $next = $script:SelectedIndex
        if ($next -lt 0) { $next = 0 }
        else {
            $next = $next + $step
            if ($next -lt 0) { $next = $script:Rows.Count - 1 }
            if ($next -ge $script:Rows.Count) { $next = 0 }
        }
        $script:SelectedIndex = $next
        Ensure-SelectedVisible
        $list.Invalidate()
        $event.SuppressKeyPress = $true
    }
})

$list.add_MouseMove({
    param($sender, $event)
    Update-Hover $event.X $event.Y
})

$list.add_MouseLeave({
    if ($script:HoverIndex -eq -1 -and -not $script:HoverPlus) { return }
    $script:HoverIndex = -1
    $script:HoverPlus = $false
    $list.Invalidate()
})

$list.add_MouseClick({
    param($sender, $event)
    $contentY = $event.Y + $list.Offset
    $index = Get-RowIndexAt $contentY
    if ($index -lt 0 -or $index -ge $script:Rows.Count) { return }
    $row = $script:Rows[$index]
    Write-Log ("click " + $event.X + "," + $event.Y + " -> row " + $index + " " + $row.kind + " '" + $row.title + "'")
    if ($row.kind -eq 'session') {
        $script:SelectedIndex = $index
        $list.Invalidate()
        Open-Session ([string]$row.sessionId)
        return
    }
    # The plus starts a conversation; the row itself only selects, and selecting
    # again means "show me what is in here".
    if (Test-PlusHit $index $event.X) {
        Open-Workspace ([string]$row.workspaceId)
        return
    }
    $wasSelected = ($script:SelectedIndex -eq $index)
    $script:SelectedIndex = $index
    $list.Invalidate()
    if ($wasSelected) { Toggle-ExpandRow ([string]$row.workspaceId) }
})

$form.add_Deactivate({
    # A palette that stays on top of another application is in the way: the
    # click that moved focus elsewhere is also the answer to it. The guard skips
    # the deactivation that the show itself causes.
    if (-not $form.Visible) { return }
    if (([DateTime]::UtcNow - $script:ShownAt).TotalMilliseconds -lt 450) { return }
    Hide-Panel
})

$form.add_Paint({
    param($sender, $event)
    $event.Graphics.DrawRectangle($script:PenHairline, 0, 0, ($form.Width - 1), ($form.Height - 1))
})

# ---- loop -------------------------------------------------------------------

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 250
$timer.add_Tick({
    try { Read-PanelState } catch { Write-Log "reading the panel state failed: $($_.Exception.Message)" }
})
$timer.Start()

# The sidebar's loader turns once every 1.5 seconds; 24 degrees per 100 ms tick is
# the same speed. A hidden panel, or one with nothing running, does no work.
$spinner = New-Object System.Windows.Forms.Timer
$spinner.Interval = 100
$spinner.add_Tick({
    if (-not $form.Visible -or -not $script:HasLiveRow) { return }
    $script:SpinnerAngle = ($script:SpinnerAngle + 24) % 360
    $list.Invalidate()
})
$spinner.Start()

$form.add_FormClosing({
    param($sender, $event)
    if ($script:Closing) { return }
    $script:Closing = $true
    Save-WindowGeometry $form
})

Read-PanelState

# A second copy would draw a second window over the same list.
$mutex = New-Object System.Threading.Mutex($false, 'Local\DshQuickDialogPanel')
if (-not $mutex.WaitOne(0)) {
    Write-Log 'another panel already holds the window; exiting'
    exit 0
}

Write-Log "panel started (dshPid=$DshPid, items=$($script:Items.Count))"
try {
    [System.Windows.Forms.Application]::Run()
} finally {
    try { $timer.Stop() } catch { }
    try { $spinner.Stop() } catch { }
    try { $mutex.ReleaseMutex() } catch { }
    Write-Log 'panel stopped'
}
