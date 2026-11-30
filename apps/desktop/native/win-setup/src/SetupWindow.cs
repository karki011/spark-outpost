using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

namespace SparkSetup;

public sealed class SetupWindow : Window
{
    private const int ImmersiveDarkMode = 20;
    private const int ImmersiveDarkModeOld = 19;
    private readonly SetupInfo? info;
    private readonly string setupFile;
    private readonly bool auto;
    private readonly SetupLog log;
    private readonly Palette palette;
    private readonly SetupView view;
    private bool busy;

    public SetupWindow(SetupInfo? info, string setupFile, bool auto, SetupLog log, Palette palette)
    {
        this.info = info;
        this.setupFile = setupFile;
        this.auto = auto;
        this.log = log;
        this.palette = palette;
        view = new SetupView(palette);
        Title = "Spark Outpost Setup";
        Content = view;
        SizeToContent = SizeToContent.WidthAndHeight;
        ResizeMode = ResizeMode.CanMinimize;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = palette.Panel;
        UseLayoutRounding = true;
        Icon = BitmapFrame.Create(new Uri("pack://application:,,,/spark-setup.ico"));
        Loaded += (_, _) => Start();
    }

    public int ExitCode { get; private set; } = 1;

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        if (!palette.Dark) return;
        var handle = new WindowInteropHelper(this).Handle;
        var on = 1;
        if (DwmSetWindowAttribute(handle, ImmersiveDarkMode, ref on, sizeof(int)) != 0)
            DwmSetWindowAttribute(handle, ImmersiveDarkModeOld, ref on, sizeof(int));
    }

    protected override void OnClosing(CancelEventArgs e)
    {
        if (busy) e.Cancel = true;
        base.OnClosing(e);
    }

    private void Start()
    {
        if (info == null)
        {
            var damaged = ErrorText.Damaged();
            log.Write("Setup file has no installer inside.");
            if (auto)
            {
                Close();
                return;
            }
            view.ShowFailed(damaged.Message, damaged.Detail, new[] { LogLink() }, new[] { CloseButton(true) });
            view.FocusPrimary();
            return;
        }
        log.Write($"Setup {info.Version} started{(auto ? " (automatic)" : "")}.");
        if (auto)
        {
            _ = InstallAsync(info);
            return;
        }
        view.ShowWelcome(info,
            new FooterAction("Install", ButtonKind.Primary, () => CheckRunning(info), isDefault: true),
            new FooterAction("Cancel", ButtonKind.Normal, Close, isCancel: true));
        view.FocusPrimary();
    }

    private void CheckRunning(SetupInfo setup)
    {
        var running = AppControl.Running(setup);
        if (running.Count == 0)
        {
            _ = InstallAsync(setup);
            return;
        }
        log.Write($"Spark Outpost is open ({running.Count} processes).");
        view.ShowAppOpen(
            new FooterAction("Close and continue", ButtonKind.Primary, () =>
            {
                AppControl.AskToClose(running);
                _ = InstallAsync(setup);
            }, isDefault: true),
            new FooterAction("Cancel", ButtonKind.Normal, Close, isCancel: true));
        view.FocusPrimary();
    }

    private async Task InstallAsync(SetupInfo setup)
    {
        busy = true;
        var run = new InstallRun(setup, setupFile, log);
        var percent = 0;
        view.ShowInstalling(InstallProgress.Describe(run.Snapshot, setup.UnpackedBytes, 0));
        var timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(200) };
        timer.Tick += (_, _) =>
        {
            var shown = InstallProgress.Describe(run.Snapshot, setup.UnpackedBytes, percent);
            percent = shown.Percent;
            view.ShowInstalling(shown);
        };
        timer.Start();
        InstallFailure? failure = null;
        try
        {
            await run.RunAsync();
        }
        catch (InstallFailure error)
        {
            failure = error;
        }
        timer.Stop();
        busy = false;
        if (failure != null)
        {
            Failed(setup, failure);
            return;
        }
        view.ShowInstalling(InstallProgress.Describe(run.Snapshot, setup.UnpackedBytes, percent));
        log.Write("Installed.");
        if (auto)
        {
            ExitCode = 0;
            Close();
            return;
        }
        await OpenAsync(setup);
    }

    private async Task OpenAsync(SetupInfo setup)
    {
        view.ShowOpening();
        var result = await AppControl.OpenAsync(setup, log);
        if (result == OpenResult.Opened)
        {
            ExitCode = 0;
            Close();
            return;
        }
        ExitCode = 0;
        view.ShowOpenFailed(
            new FooterAction("Open Spark Outpost", ButtonKind.Primary, () => _ = OpenAsync(setup), isDefault: true),
            CloseButton(true),
            new FooterAction("Open log", ButtonKind.Link, () => AppControl.OpenFile(AppControl.AppLogFolder(setup))));
        view.FocusPrimary();
    }

    private void Failed(SetupInfo setup, InstallFailure failure)
    {
        log.Write($"Failed: {failure.Message} ({failure.Detail})");
        if (auto)
        {
            Close();
            return;
        }
        view.ShowFailed(failure.Message, failure.Detail,
            new[]
            {
                new FooterAction("Copy details", ButtonKind.Link, () => CopyDetails(failure)),
                LogLink(),
            },
            new[]
            {
                CloseButton(false),
                new FooterAction("Try again", ButtonKind.Primary, () => CheckRunning(setup), isDefault: true),
            });
        view.FocusPrimary();
    }

    private void CopyDetails(InstallFailure failure)
    {
        try
        {
            Clipboard.SetText($"{failure.Message}\r\n{failure.Detail}\r\nLog: {log.File}");
        }
        catch (COMException)
        {
        }
    }

    private FooterAction LogLink() => new FooterAction("Open log", ButtonKind.Link, () => AppControl.OpenFile(log.File));

    private FooterAction CloseButton(bool primary) =>
        new FooterAction("Close", primary ? ButtonKind.Primary : ButtonKind.Normal, Close, isDefault: primary, isCancel: true);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
}
