using System;

namespace SparkSetup;

public enum StepState
{
    Waiting,
    Running,
    Done,
}

public sealed class InstallSnapshot
{
    public bool Preparing { get; set; }
    public long Bytes { get; set; }
    public bool Shortcut { get; set; }
    public bool Registered { get; set; }
    public bool Finished { get; set; }
}

public sealed class InstallView
{
    public InstallView(int percent, string status, StepState[] steps)
    {
        Percent = percent;
        Status = status;
        Steps = steps;
    }

    public int Percent { get; }
    public string Status { get; }
    public StepState[] Steps { get; }
}

public static class InstallProgress
{
    public static readonly string[] StepNames =
    {
        "Copying files",
        "Adding shortcuts",
        "Adding Spark Outpost to Settings › Apps",
    };

    public const string PreparingText = "Getting the installer ready";
    public const string FinishingText = "Finishing";

    public static InstallView Describe(InstallSnapshot now, long expectedBytes, int previousPercent)
    {
        if (now.Finished)
            return new InstallView(100, FinishingText, new[] { StepState.Done, StepState.Done, StepState.Done });
        if (now.Preparing)
            return new InstallView(0, PreparingText, new[] { StepState.Running, StepState.Waiting, StepState.Waiting });
        var ratio = expectedBytes <= 0 ? 0 : Math.Min(1.0, (double)now.Bytes / expectedBytes);
        var copied = ratio >= 0.98 || now.Shortcut || now.Registered;
        var shortcut = copied && now.Shortcut;
        var registered = copied && now.Registered;
        var steps = new[]
        {
            copied ? StepState.Done : StepState.Running,
            shortcut ? StepState.Done : copied ? StepState.Running : StepState.Waiting,
            registered ? StepState.Done : copied ? StepState.Running : StepState.Waiting,
        };
        var percent = (int)Math.Floor((copied ? 1.0 : ratio) * 90) + (shortcut ? 5 : 0) + (registered ? 4 : 0);
        percent = Math.Max(previousPercent, Math.Min(99, percent));
        return new InstallView(percent, StatusFor(steps), steps);
    }

    private static string StatusFor(StepState[] steps)
    {
        for (var i = 0; i < steps.Length; i++)
            if (steps[i] != StepState.Done) return StepNames[i];
        return FinishingText;
    }
}
