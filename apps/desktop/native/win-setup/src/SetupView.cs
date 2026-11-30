using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Media;

namespace SparkSetup;

public enum Screen
{
    Welcome,
    AppOpen,
    Installing,
    Opening,
    OpenFailed,
    Failed,
}

public sealed class SetupView : UserControl
{
    public const double ViewWidth = 560;
    public const double ScoutHeight = 100;
    public const double TitleHeight = 40;
    public const double BodyHeight = 160;
    public const double FooterHeight = 68;
    public const double ViewHeight = ScoutHeight + TitleHeight + BodyHeight + FooterHeight;
    public const double BodyWidth = 480;

    private readonly Palette palette;
    private readonly StackPanel titleRow = new StackPanel
    {
        Orientation = Orientation.Horizontal,
        HorizontalAlignment = HorizontalAlignment.Center,
        VerticalAlignment = VerticalAlignment.Center,
    };
    private readonly Grid footerLeft = new Grid { VerticalAlignment = VerticalAlignment.Center };
    private readonly StackPanel footerRight = new StackPanel
    {
        Orientation = Orientation.Horizontal,
        HorizontalAlignment = HorizontalAlignment.Right,
        VerticalAlignment = VerticalAlignment.Center,
    };
    private Border? progressFill;
    private TextBlock? percentText;
    private TextBlock? statusText;
    private Border[] stepIcons = new Border[0];
    private StepState?[] shownSteps = new StepState?[0];

    public SetupView(Palette palette)
    {
        this.palette = palette;
        Width = ViewWidth;
        Height = ViewHeight;
        Background = palette.Panel;
        UseLayoutRounding = true;
        SnapsToDevicePixels = true;
        FontFamily = Parts.Font;
        Foreground = palette.Text;

        var root = new Grid();
        foreach (var height in new[] { ScoutHeight, TitleHeight, BodyHeight, FooterHeight })
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(height) });

        ScoutBox = Parts.Scout(palette);
        ScoutBox.HorizontalAlignment = HorizontalAlignment.Center;
        ScoutBox.VerticalAlignment = VerticalAlignment.Top;
        ScoutBox.Margin = new Thickness(0, 24, 0, 0);
        root.Children.Add(ScoutBox);

        TitleArea = new Grid { Margin = new Thickness(40, 0, 40, 0) };
        TitleArea.Children.Add(titleRow);
        Grid.SetRow(TitleArea, 1);
        root.Children.Add(TitleArea);

        BodyHost = new Border { Width = BodyWidth, Height = BodyHeight, ClipToBounds = true, HorizontalAlignment = HorizontalAlignment.Center };
        Grid.SetRow(BodyHost, 2);
        root.Children.Add(BodyHost);

        FooterRow = new Grid { Margin = new Thickness(40, 0, 40, 24), Height = 36, VerticalAlignment = VerticalAlignment.Bottom };
        FooterRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        FooterRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        FooterRow.Children.Add(footerLeft);
        Grid.SetColumn(footerRight, 1);
        FooterRow.Children.Add(footerRight);
        Grid.SetRow(FooterRow, 3);
        root.Children.Add(FooterRow);

        Content = root;
    }

    public FrameworkElement ScoutBox { get; }
    public Grid TitleArea { get; }
    public Border BodyHost { get; }
    public Grid FooterRow { get; }
    public Screen Current { get; private set; }

    public void ShowWelcome(SetupInfo info, FooterAction install, FooterAction cancel)
    {
        Enter(Screen.Welcome, "Spark Outpost", true);
        var body = Column();
        body.Children.Add(Centered(Parts.Line($"Version {info.Version} · 64-bit", palette, 13, true)));
        body.Children.Add(Lede("Run coding agents on your own computer. Setup installs Spark Outpost just for you, so no administrator password is needed."));
        BodyHost.Child = body;
        SetFooter(null, new FooterAction[0], new[] { cancel, install });
    }

    public void ShowAppOpen(FooterAction proceed, FooterAction cancel)
    {
        Enter(Screen.AppOpen, "Close Spark Outpost to continue", false);
        var body = Column();
        body.Children.Add(Lede("Spark Outpost is open. Setup closes it and opens it again when it's done. Your Terminal sessions stop, and your chats are kept."));
        BodyHost.Child = body;
        SetFooter(null, new FooterAction[0], new[] { cancel, proceed });
    }

    public void ShowInstalling(InstallView view)
    {
        if (Current != Screen.Installing || progressFill == null) BuildInstalling();
        progressFill!.Width = BodyWidth * view.Percent / 100.0;
        percentText!.Text = $"{view.Percent}%";
        statusText!.Text = view.Status;
        for (var i = 0; i < stepIcons.Length; i++)
        {
            if (shownSteps[i] == view.Steps[i]) continue;
            shownSteps[i] = view.Steps[i];
            stepIcons[i].Child = Parts.StepIcon(view.Steps[i], palette);
            AutomationProperties.SetName(stepIcons[i], view.Steps[i].ToString());
        }
    }

    private void BuildInstalling()
    {
        Enter(Screen.Installing, "Installing Spark Outpost…", false);
        var body = new StackPanel { Margin = new Thickness(0, 6, 0, 0) };
        var track = new Border { Height = 6, CornerRadius = new CornerRadius(3), Background = palette.Raise };
        progressFill = new Border
        {
            Height = 6,
            CornerRadius = new CornerRadius(3),
            Background = palette.Accent,
            HorizontalAlignment = HorizontalAlignment.Left,
            Width = 0,
        };
        track.Child = progressFill;
        AutomationProperties.SetName(track, "Install progress");
        body.Children.Add(track);

        var line = new Grid { Height = 20, Margin = new Thickness(0, 8, 0, 0) };
        line.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        line.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(48) });
        statusText = Parts.Line("", palette, 12, true);
        statusText.VerticalAlignment = VerticalAlignment.Center;
        AutomationProperties.SetLiveSetting(statusText, AutomationLiveSetting.Polite);
        percentText = Parts.Line("0%", palette, 12, true);
        percentText.TextAlignment = TextAlignment.Right;
        percentText.VerticalAlignment = VerticalAlignment.Center;
        Typography.SetNumeralAlignment(percentText, FontNumeralAlignment.Tabular);
        Grid.SetColumn(percentText, 1);
        line.Children.Add(statusText);
        line.Children.Add(percentText);
        body.Children.Add(line);

        var steps = new StackPanel { Margin = new Thickness(0, 12, 0, 0) };
        stepIcons = new Border[InstallProgress.StepNames.Length];
        shownSteps = new StepState?[stepIcons.Length];
        for (var i = 0; i < stepIcons.Length; i++)
        {
            var row = new Grid { Height = 28 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(28) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            stepIcons[i] = new Border { Width = 18, Height = 18, HorizontalAlignment = HorizontalAlignment.Left };
            var name = Parts.Line(InstallProgress.StepNames[i], palette, 13);
            name.VerticalAlignment = VerticalAlignment.Center;
            Grid.SetColumn(name, 1);
            row.Children.Add(stepIcons[i]);
            row.Children.Add(name);
            steps.Children.Add(row);
        }
        body.Children.Add(steps);
        BodyHost.Child = body;
        SetFooter(null, new FooterAction[0], new FooterAction[0]);
    }

    public void ShowOpening()
    {
        Enter(Screen.Opening, "Spark Outpost is ready", false);
        var body = Column();
        body.Children.Add(Parts.StatusChip("Installed", palette.Success, palette.SuccessInk, "check", palette));
        body.Children.Add(Lede("Opening Spark Outpost… It takes you through connecting Claude or Codex."));
        BodyHost.Child = body;
        SetFooter("This window closes when Spark Outpost opens.", new FooterAction[0], new FooterAction[0]);
    }

    public void ShowOpenFailed(FooterAction open, FooterAction close, FooterAction log)
    {
        Enter(Screen.OpenFailed, "Spark Outpost is installed", false);
        var body = Column();
        body.Children.Add(Parts.StatusChip("Didn't open", palette.Warn, palette.Panel, "!", palette));
        body.Children.Add(Lede("Spark Outpost didn't open by itself. Open it again, or look at its log to see why."));
        BodyHost.Child = body;
        SetFooter(null, new[] { log }, new[] { close, open });
    }

    public void ShowFailed(string message, string detail, FooterAction[] links, FooterAction[] buttons)
    {
        Enter(Screen.Failed, "Spark Outpost couldn't be installed", false);
        var body = Column();
        body.Children.Add(Parts.StatusChip("Failed", palette.Danger, palette.Panel, "!", palette));
        var text = new StackPanel();
        text.Children.Add(Parts.Text(message, palette, 13));
        var code = Parts.Text(detail, palette, 12, true);
        code.FontFamily = Parts.MonoFont;
        code.Margin = new Thickness(0, 4, 0, 0);
        text.Children.Add(code);
        var callout = new Border
        {
            Background = palette.DangerSoft,
            CornerRadius = new CornerRadius(8),
            Padding = new Thickness(14, 10, 14, 10),
            Margin = new Thickness(0, 10, 0, 0),
            MaxHeight = 112,
            Child = new ScrollViewer { VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Content = text, Focusable = false },
        };
        body.Children.Add(callout);
        BodyHost.Child = body;
        SetFooter(null, links, buttons);
    }

    private void Enter(Screen screen, string title, bool alpha)
    {
        Current = screen;
        progressFill = null;
        titleRow.Children.Clear();
        var heading = Parts.Line(title, palette, 20);
        heading.FontFamily = Parts.DisplayFont;
        heading.FontWeight = FontWeights.SemiBold;
        heading.VerticalAlignment = VerticalAlignment.Center;
        titleRow.Children.Add(heading);
        if (!alpha) return;
        var pill = new Border
        {
            Background = palette.WarnSoft,
            CornerRadius = new CornerRadius(10),
            Padding = new Thickness(8, 1, 8, 2),
            Margin = new Thickness(8, 2, 0, 0),
            VerticalAlignment = VerticalAlignment.Center,
        };
        var word = Parts.Line("Alpha", palette, 12);
        word.FontWeight = FontWeights.SemiBold;
        word.Foreground = palette.Warn;
        pill.Child = word;
        titleRow.Children.Add(pill);
    }

    private void SetFooter(string? note, FooterAction[] left, FooterAction[] right)
    {
        footerLeft.Children.Clear();
        footerRight.Children.Clear();
        if (note != null)
        {
            var text = Parts.Line(note, palette, 12, true);
            text.VerticalAlignment = VerticalAlignment.Center;
            footerLeft.Children.Add(text);
        }
        var links = new StackPanel { Orientation = Orientation.Horizontal };
        foreach (var action in left)
        {
            var button = Parts.Button(action, palette);
            button.Margin = new Thickness(links.Children.Count == 0 ? -4 : 8, 0, 0, 0);
            links.Children.Add(button);
        }
        footerLeft.Children.Add(links);
        foreach (var action in right)
        {
            var button = Parts.Button(action, palette);
            button.Margin = new Thickness(footerRight.Children.Count == 0 ? 0 : 8, 0, 0, 0);
            footerRight.Children.Add(button);
        }
    }

    public void FocusPrimary()
    {
        if (footerRight.Children.Count > 0) footerRight.Children[footerRight.Children.Count - 1].Focus();
    }

    private static StackPanel Column() => new StackPanel { Margin = new Thickness(0, 2, 0, 0) };

    private FrameworkElement Centered(TextBlock text)
    {
        text.HorizontalAlignment = HorizontalAlignment.Center;
        return text;
    }

    private TextBlock Lede(string text)
    {
        var block = Parts.Text(text, palette, 14, true);
        block.TextAlignment = TextAlignment.Center;
        block.HorizontalAlignment = HorizontalAlignment.Center;
        block.MaxWidth = 400;
        block.LineHeight = 20;
        block.Margin = new Thickness(0, 10, 0, 0);
        return block;
    }
}
