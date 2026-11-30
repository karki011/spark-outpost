using System;
using System.IO;

namespace SparkSetup;

public sealed class SetupLog
{
    public SetupLog(string file)
    {
        File = file;
    }

    public string File { get; }

    public static SetupLog ForUser() => new SetupLog(Path.Combine(Path.GetTempPath(), "Spark Outpost Setup.log"));

    public void Write(string line)
    {
        try
        {
            System.IO.File.AppendAllText(File, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {line}{Environment.NewLine}");
        }
        catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
        {
        }
    }
}
