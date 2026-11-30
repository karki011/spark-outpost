using System;
using System.Windows.Media;
using Microsoft.Win32;

namespace SparkSetup;

public sealed class Palette
{
    private Palette(bool dark, string panel, string raise, string lineStrong, string text, string muted,
        string accent, string accentInk, string accentText, string danger, string dangerSoft, string warn,
        string warnSoft, string success, string successInk, string scoutEye)
    {
        Dark = dark;
        Panel = Brush(panel);
        Raise = Brush(raise);
        LineStrong = Brush(lineStrong);
        Text = Brush(text);
        Muted = Brush(muted);
        Accent = Brush(accent);
        AccentInk = Brush(accentInk);
        AccentText = Brush(accentText);
        Danger = Brush(danger);
        DangerSoft = Brush(dangerSoft);
        Warn = Brush(warn);
        WarnSoft = Brush(warnSoft);
        Success = Brush(success);
        SuccessInk = Brush(successInk);
        ScoutEye = Brush(scoutEye);
    }

    public bool Dark { get; }
    public SolidColorBrush Panel { get; }
    public SolidColorBrush Raise { get; }
    public SolidColorBrush LineStrong { get; }
    public SolidColorBrush Text { get; }
    public SolidColorBrush Muted { get; }
    public SolidColorBrush Accent { get; }
    public SolidColorBrush AccentInk { get; }
    public SolidColorBrush AccentText { get; }
    public SolidColorBrush Danger { get; }
    public SolidColorBrush DangerSoft { get; }
    public SolidColorBrush Warn { get; }
    public SolidColorBrush WarnSoft { get; }
    public SolidColorBrush Success { get; }
    public SolidColorBrush SuccessInk { get; }
    public SolidColorBrush ScoutEye { get; }

    public static readonly Palette Apricot = new Palette(false,
        "#FFFDFB", "#F5EAE1", "#8F8378", "#241A13", "#614A3B",
        "#B34F00", "#FFFFFF", "#A53F00", "#BA3129", "#17BA3129", "#7D4E00",
        "#FBECD2", "#1F7335", "#FFFFFF", "#0C0F12");

    public static readonly Palette Loam = new Palette(true,
        "#1A1913", "#24221A", "#74705F", "#ECE9DE", "#B9B3A0",
        "#E39A6B", "#2A1307", "#EBA57A", "#F47C78", "#1CF47C78", "#EFC063",
        "#3A2E14", "#9FD38A", "#0B1F14", "#13120D");

    public static Palette ForSystem() => SystemUsesDark() ? Loam : Apricot;

    private static bool SystemUsesDark()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
            return key?.GetValue("AppsUseLightTheme") is int light && light == 0;
        }
        catch (Exception error) when (error is System.Security.SecurityException || error is UnauthorizedAccessException)
        {
            return false;
        }
    }

    private static SolidColorBrush Brush(string hex)
    {
        var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex));
        brush.Freeze();
        return brush;
    }
}
