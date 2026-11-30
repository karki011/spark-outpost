using System;
using System.Collections.Generic;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace SparkSetup;

public static class Renderer
{
    private const double Tolerance = 0.01;

    private sealed class State
    {
        public State(string name, Action<SetupView> show)
        {
            Name = name;
            Show = show;
        }

        public string Name { get; }
        public Action<SetupView> Show { get; }
    }

    public static int Run(string outDir)
    {
        Directory.CreateDirectory(outDir);
        var failures = new List<string>();
        var count = 0;
        foreach (var (theme, palette) in new[] { ("light", Palette.Apricot), ("dark", Palette.Loam) })
        {
            Rect[]? reference = null;
            foreach (var state in States())
            {
                var view = Lay(palette, state);
                var bounds = new[] { Bounds(view, view.ScoutBox), Bounds(view, view.TitleArea), Bounds(view, view.BodyHost), Bounds(view, view.FooterRow) };
                reference ??= bounds;
                failures.AddRange(Check(view, bounds, reference, $"{state.Name} ({theme})"));
                foreach (var scale in new[] { 1.0, 1.5 })
                {
                    Save(Lay(palette, state), scale, Path.Combine(outDir, $"{state.Name}-{theme}-{scale * 100:0}.png"));
                    count++;
                }
            }
        }
        foreach (var failure in failures) Console.WriteLine("FAIL " + failure);
        Console.WriteLine(failures.Count == 0
            ? $"Layout check passed: {count} screenshots, every screen keeps Scout, the title, the body and the buttons in place."
            : $"Layout check failed: {failures.Count} problems.");
        return failures.Count == 0 ? 0 : 1;
    }

    private static IEnumerable<State> States()
    {
        var info = new SetupInfo { Version = "0.1.1", ProductName = "Spark Outpost", AppExe = "Spark Outpost.exe", InstallDir = "spark-outpost", UnpackedBytes = 1000 };
        var none = new Action(() => { });
        FooterAction Primary(string label) => new FooterAction(label, ButtonKind.Primary, none, isDefault: true);
        FooterAction Normal(string label) => new FooterAction(label, ButtonKind.Normal, none, isCancel: true);
        FooterAction Link(string label) => new FooterAction(label, ButtonKind.Link, none);
        yield return new State("1-welcome", v => v.ShowWelcome(info, Primary("Install"), Normal("Cancel")));
        yield return new State("2-app-open", v => v.ShowAppOpen(Primary("Close and continue"), Normal("Cancel")));
        yield return new State("3-installing-preparing", v => v.ShowInstalling(InstallProgress.Describe(new InstallSnapshot { Preparing = true }, 1000, 0)));
        yield return new State("3-installing-copying", v => v.ShowInstalling(InstallProgress.Describe(new InstallSnapshot { Bytes = 540 }, 1000, 0)));
        yield return new State("3-installing-shortcuts", v => v.ShowInstalling(InstallProgress.Describe(new InstallSnapshot { Bytes = 1000, Registered = true }, 1000, 0)));
        yield return new State("3-installing-done", v => v.ShowInstalling(InstallProgress.Describe(new InstallSnapshot { Finished = true }, 1000, 0)));
        yield return new State("4-opening", v => v.ShowOpening());
        yield return new State("5-open-failed", v => v.ShowOpenFailed(Primary("Open Spark Outpost"), Normal("Close"), Link("Open log")));
        yield return new State("6-failed", v =>
        {
            var failure = ErrorText.ForException(new UnauthorizedAccessException("Access to the path 'C:\\Users\\me\\AppData\\Local\\Programs\\spark-outpost\\Spark Outpost.exe' is denied."));
            v.ShowFailed(failure.Message, failure.Detail, new[] { Link("Copy details"), Link("Open log") }, new[] { Normal("Close"), Primary("Try again") });
        });
        yield return new State("6-failed-long", v =>
        {
            var detail = string.Join(Environment.NewLine, new[] { "Installer exit code 2", "A long line of detail that wraps across the callout to prove that a long error scrolls inside its box instead of pushing the buttons down.", "Another line.", "And another line.", "And one more." });
            v.ShowFailed(ErrorText.ForExitCode(2).Message, detail, new[] { Link("Copy details"), Link("Open log") }, new[] { Normal("Close"), Primary("Try again") });
        });
    }

    private static SetupView Lay(Palette palette, State state)
    {
        var view = new SetupView(palette);
        state.Show(view);
        view.Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
        view.Arrange(new Rect(view.DesiredSize));
        view.UpdateLayout();
        return view;
    }

    private static IEnumerable<string> Check(SetupView view, Rect[] bounds, Rect[] reference, string name)
    {
        if (Math.Abs(view.ActualWidth - SetupView.ViewWidth) > Tolerance || Math.Abs(view.ActualHeight - SetupView.ViewHeight) > Tolerance)
            yield return $"{name}: the window is {view.ActualWidth}×{view.ActualHeight}, not {SetupView.ViewWidth}×{SetupView.ViewHeight}";
        var parts = new[] { "Scout", "title", "body", "buttons" };
        for (var i = 0; i < bounds.Length; i++)
            if (!Same(bounds[i], reference[i]))
                yield return $"{name}: {parts[i]} moved to {bounds[i]} from {reference[i]}";
        if (view.BodyHost.Child is FrameworkElement body)
        {
            body.Measure(new Size(SetupView.BodyWidth, double.PositiveInfinity));
            if (body.DesiredSize.Height > SetupView.BodyHeight + 0.5)
                yield return $"{name}: the body needs {body.DesiredSize.Height:0} of its {SetupView.BodyHeight} px";
        }
        var title = view.TitleArea.Children[0];
        title.Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
        if (title.DesiredSize.Width > view.TitleArea.ActualWidth + 0.5)
            yield return $"{name}: the title needs {title.DesiredSize.Width:0} of its {view.TitleArea.ActualWidth:0} px";
        double footer = 0;
        foreach (UIElement part in view.FooterRow.Children)
        {
            part.Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
            footer += part.DesiredSize.Width;
        }
        if (footer > view.FooterRow.ActualWidth + 0.5)
            yield return $"{name}: the buttons need {footer:0} of their {view.FooterRow.ActualWidth:0} px";
    }

    private static Rect Bounds(Visual root, FrameworkElement part) =>
        part.TransformToAncestor(root).TransformBounds(new Rect(0, 0, part.ActualWidth, part.ActualHeight));

    private static bool Same(Rect a, Rect b) =>
        Math.Abs(a.X - b.X) < Tolerance && Math.Abs(a.Y - b.Y) < Tolerance &&
        Math.Abs(a.Width - b.Width) < Tolerance && Math.Abs(a.Height - b.Height) < Tolerance;

    private static void Save(SetupView view, double scale, string file)
    {
        var bitmap = new RenderTargetBitmap(
            (int)Math.Round(SetupView.ViewWidth * scale),
            (int)Math.Round(SetupView.ViewHeight * scale),
            96 * scale,
            96 * scale,
            PixelFormats.Pbgra32);
        bitmap.Render(view);
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(bitmap));
        using var stream = File.Create(file);
        encoder.Save(stream);
    }
}
