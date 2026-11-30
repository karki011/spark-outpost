using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32;

namespace SparkSetup;

public sealed class InstallFailure : Exception
{
    public InstallFailure(string message, string detail) : base(message)
    {
        Detail = detail;
    }

    public string Detail { get; }
}

public sealed class InstallRun
{
    private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall";
    private readonly SetupInfo info;
    private readonly string setupFile;
    private readonly SetupLog log;
    private readonly object gate = new object();
    private InstallSnapshot snapshot = new InstallSnapshot { Preparing = true };

    public InstallRun(SetupInfo info, string setupFile, SetupLog log)
    {
        this.info = info;
        this.setupFile = setupFile;
        this.log = log;
    }

    public static string InstallRoot(SetupInfo info) =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", info.InstallDir);

    public static string AppPath(SetupInfo info) => Path.Combine(InstallRoot(info), info.AppExe);

    public InstallSnapshot Snapshot
    {
        get
        {
            lock (gate) return snapshot;
        }
    }

    public Task RunAsync() => Task.Run(Run);

    private void Run()
    {
        var started = DateTime.UtcNow.AddSeconds(-2);
        var scratch = Path.Combine(Path.GetTempPath(), "spark-outpost-setup-" + Guid.NewGuid().ToString("N"));
        try
        {
            var installer = Prepare(scratch);
            Publish(new InstallSnapshot());
            var code = Execute(installer, started);
            log.Write($"Installer exited with {code}.");
            if (code != 0) throw ErrorText.ForExitCode(code);
            Publish(new InstallSnapshot { Finished = true });
        }
        catch (InstallFailure)
        {
            throw;
        }
        catch (Exception error)
        {
            log.Write("Install failed: " + error);
            throw ErrorText.ForException(error);
        }
        finally
        {
            TryDelete(scratch);
        }
    }

    private string Prepare(string scratch)
    {
        Directory.CreateDirectory(scratch);
        var installer = Path.Combine(scratch, "installer.exe");
        using var stream = new FileStream(setupFile, FileMode.Open, FileAccess.Read, FileShare.Read);
        var span = Payload.Read(stream) ?? throw ErrorText.Damaged();
        Payload.Extract(stream, span, installer);
        log.Write($"Extracted the installer ({span.Length} bytes) to {scratch}.");
        return installer;
    }

    private int Execute(string installer, DateTime started)
    {
        var entryGone = !Registered();
        var start = new ProcessStartInfo(installer, "/S") { UseShellExecute = false, CreateNoWindow = true };
        using var process = Process.Start(start) ?? throw new Win32Exception("The installer did not start.");
        var root = InstallRoot(info);
        var shortcut = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.Programs),
            info.ProductName + ".lnk");
        while (!process.WaitForExit(250))
        {
            var registered = Registered();
            entryGone |= !registered;
            Publish(new InstallSnapshot
            {
                Bytes = NewBytes(root, started),
                Shortcut = WrittenSince(shortcut, started),
                Registered = registered && entryGone,
            });
        }
        return process.ExitCode;
    }

    private void Publish(InstallSnapshot next)
    {
        lock (gate) snapshot = next;
    }

    private static long NewBytes(string root, DateTime since)
    {
        long total = 0;
        try
        {
            foreach (var file in new DirectoryInfo(root).EnumerateFiles("*", SearchOption.AllDirectories))
            {
                try
                {
                    if (file.CreationTimeUtc >= since) total += file.Length;
                }
                catch (IOException)
                {
                }
            }
        }
        catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
        {
        }
        return total;
    }

    private static bool WrittenSince(string file, DateTime since)
    {
        try
        {
            return File.Exists(file) && File.GetLastWriteTimeUtc(file) >= since;
        }
        catch (IOException)
        {
            return false;
        }
    }

    private bool Registered()
    {
        using var root = Registry.CurrentUser.OpenSubKey(UninstallKey);
        if (root == null) return false;
        foreach (var name in root.GetSubKeyNames())
        {
            using var key = root.OpenSubKey(name);
            if (key?.GetValue("DisplayName") is string display &&
                display.StartsWith(info.ProductName, StringComparison.Ordinal) &&
                key.GetValue("DisplayVersion") as string == info.Version)
                return true;
        }
        return false;
    }

    private static void TryDelete(string dir)
    {
        for (var attempt = 0; attempt < 5; attempt++)
        {
            try
            {
                if (Directory.Exists(dir)) Directory.Delete(dir, true);
                return;
            }
            catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
            {
                Thread.Sleep(200);
            }
        }
    }
}
