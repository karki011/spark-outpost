using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Windows;

namespace SparkSetup;

public static class Program
{
    [STAThread]
    public static int Main(string[] args)
    {
        if (args.Length == 2 && args[0] == "--render") return Renderer.Run(args[1]);
        var auto = args.Contains("--auto");
        var log = SetupLog.ForUser();
        var file = Assembly.GetEntryAssembly()?.Location ?? "";
        var info = ReadInfo(file, log);
        var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
        var window = new SetupWindow(info, file, auto, log, Palette.ForSystem());
        app.Run(window);
        return window.ExitCode;
    }

    private static SetupInfo? ReadInfo(string file, SetupLog log)
    {
        try
        {
            using var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read);
            return Payload.Read(stream)?.Info;
        }
        catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
        {
            log.Write("Could not read the setup file: " + error.Message);
            return null;
        }
    }
}
