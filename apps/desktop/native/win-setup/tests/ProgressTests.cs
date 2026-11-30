using Xunit;

namespace SparkSetup.Tests;

public class ProgressTests
{
    [Fact]
    public void StartsWithGettingTheInstallerReady()
    {
        var view = InstallProgress.Describe(new InstallSnapshot { Preparing = true }, 1000, 0);
        Assert.Equal(0, view.Percent);
        Assert.Equal(InstallProgress.PreparingText, view.Status);
        Assert.Equal(new[] { StepState.Running, StepState.Waiting, StepState.Waiting }, view.Steps);
    }

    [Fact]
    public void CopyingFillsUpToNinetyPercent()
    {
        var view = InstallProgress.Describe(new InstallSnapshot { Bytes = 500 }, 1000, 0);
        Assert.Equal(45, view.Percent);
        Assert.Equal("Copying files", view.Status);
        Assert.Equal(new[] { StepState.Running, StepState.Waiting, StepState.Waiting }, view.Steps);
    }

    [Fact]
    public void TicksShortcutsAndSettingsAfterTheFilesAreCopied()
    {
        var copied = InstallProgress.Describe(new InstallSnapshot { Bytes = 990 }, 1000, 0);
        Assert.Equal(new[] { StepState.Done, StepState.Running, StepState.Running }, copied.Steps);
        Assert.Equal(90, copied.Percent);
        var shortcut = InstallProgress.Describe(new InstallSnapshot { Bytes = 990, Shortcut = true }, 1000, 0);
        Assert.Equal(new[] { StepState.Done, StepState.Done, StepState.Running }, shortcut.Steps);
        Assert.Equal(95, shortcut.Percent);
        Assert.Equal(InstallProgress.StepNames[2], shortcut.Status);
    }

    [Fact]
    public void NeverGoesBackwardsAndOnlyReachesOneHundredWhenFinished()
    {
        Assert.Equal(60, InstallProgress.Describe(new InstallSnapshot { Bytes = 100 }, 1000, 60).Percent);
        Assert.Equal(99, InstallProgress.Describe(new InstallSnapshot { Bytes = 1000, Shortcut = true, Registered = true }, 1000, 0).Percent);
        var done = InstallProgress.Describe(new InstallSnapshot { Finished = true }, 1000, 99);
        Assert.Equal(100, done.Percent);
        Assert.Equal(new[] { StepState.Done, StepState.Done, StepState.Done }, done.Steps);
    }
}
