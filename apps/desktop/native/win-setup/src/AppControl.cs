using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;

namespace SparkSetup;

public enum OpenResult
{
    Opened,
    Exited,
    Slow,
    NotStarted,
}

public static class AppControl
{
    private static readonly TimeSpan OpenWait = TimeSpan.FromSeconds(90);

    public static List<Process> Running(SetupInfo info)
    {
        var root = InstallRun.InstallRoot(info);
        var found = new List<Process>();
        foreach (var process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(info.AppExe)))
        {
            if (InFolder(process, root)) found.Add(process);
            else process.Dispose();
        }
        return found;
    }

    private static bool InFolder(Process process, string root)
    {
        try
        {
            var file = process.MainModule?.FileName;
            return file == null || file.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception error) when (error is Win32Exception || error is InvalidOperationException)
        {
            return true;
        }
    }

    public static void AskToClose(IEnumerable<Process> processes)
    {
        foreach (var process in processes)
        {
            try
            {
                process.CloseMainWindow();
            }
            catch (InvalidOperationException)
            {
            }
        }
    }

    public static async Task<OpenResult> OpenAsync(SetupInfo info, SetupLog log)
    {
        Process? process;
        try
        {
            process = Process.Start(new ProcessStartInfo(InstallRun.AppPath(info)) { UseShellExecute = true });
        }
        catch (Exception error) when (error is Win32Exception || error is FileNotFoundException)
        {
            log.Write("Opening Spark Outpost failed: " + error.Message);
            return OpenResult.NotStarted;
        }
        if (process == null) return OpenResult.NotStarted;
        using (process)
        {
            var deadline = DateTime.UtcNow + OpenWait;
            while (DateTime.UtcNow < deadline)
            {
                await Task.Delay(300).ConfigureAwait(true);
                process.Refresh();
                if (process.HasExited)
                {
                    log.Write($"Spark Outpost exited with {process.ExitCode} before showing a window.");
                    return OpenResult.Exited;
                }
                if (process.MainWindowHandle != IntPtr.Zero) return OpenResult.Opened;
            }
            log.Write("Spark Outpost showed no window within 90 seconds.");
            return OpenResult.Slow;
        }
    }

    public static void OpenFile(string path)
    {
        try
        {
            Process.Start(new ProcessStartInfo(path) { UseShellExecute = true })?.Dispose();
        }
        catch (Exception error) when (error is Win32Exception || error is FileNotFoundException)
        {
        }
    }

    public static string AppLogFolder(SetupInfo info) => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
        info.ProductName,
        "logs");
}
