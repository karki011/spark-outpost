using System;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Shapes;

namespace SparkSetup;

public enum ButtonKind
{
    Primary,
    Normal,
    Link,
}

public sealed class FooterAction
{
    public FooterAction(string label, ButtonKind kind, Action run, bool isDefault = false, bool isCancel = false)
    {
        Label = label;
        Kind = kind;
        Run = run;
        IsDefault = isDefault;
        IsCancel = isCancel;
    }

    public string Label { get; }
    public ButtonKind Kind { get; }
    public Action Run { get; }
    public bool IsDefault { get; }
    public bool IsCancel { get; }
}

public static class Parts
{
    public static readonly FontFamily Font = new FontFamily("Segoe UI Variable Text, Segoe UI");
    public static readonly FontFamily DisplayFont = new FontFamily("Segoe UI Variable Display, Segoe UI");
    public static readonly FontFamily MonoFont = new FontFamily("Cascadia Mono, Consolas");

    public static TextBlock Text(string text, Palette palette, double size, bool muted = false)
    {
        var block = new TextBlock
        {
            Text = text,
            FontFamily = Font,
            FontSize = size,
            Foreground = muted ? palette.Muted : palette.Text,
            TextWrapping = TextWrapping.Wrap,
        };
        TextOptions.SetTextFormattingMode(block, TextFormattingMode.Display);
        return block;
    }

    public static TextBlock Line(string text, Palette palette, double size, bool muted = false)
    {
        var block = Text(text, palette, size, muted);
        block.TextWrapping = TextWrapping.NoWrap;
        block.TextTrimming = TextTrimming.CharacterEllipsis;
        return block;
    }

    public static Button Button(FooterAction action, Palette palette)
    {
        var link = action.Kind == ButtonKind.Link;
        var primary = action.Kind == ButtonKind.Primary;
        var button = new Button
        {
            Content = link ? new TextBlock { Text = action.Label, TextDecorations = TextDecorations.Underline } : action.Label,
            FontFamily = Font,
            FontSize = link ? 13 : 14,
            FontWeight = primary ? FontWeights.SemiBold : FontWeights.Normal,
            Height = 32,
            MinWidth = link ? 0 : 88,
            Padding = link ? new Thickness(4, 0, 4, 0) : new Thickness(16, 0, 16, 0),
            Foreground = primary ? palette.AccentInk : link ? palette.AccentText : palette.Text,
            Background = primary ? palette.Accent : link ? Brushes.Transparent : palette.Panel,
            BorderBrush = primary ? palette.Accent : link ? Brushes.Transparent : palette.LineStrong,
            BorderThickness = new Thickness(1),
            IsDefault = action.IsDefault,
            IsCancel = action.IsCancel,
            Cursor = Cursors.Hand,
            Template = ButtonTemplate(),
            FocusVisualStyle = FocusRing(palette),
        };
        AutomationProperties.SetName(button, action.Label);
        button.Click += (_, _) => action.Run();
        return button;
    }

    private static ControlTemplate ButtonTemplate()
    {
        var border = new FrameworkElementFactory(typeof(Border), "Chrome");
        border.SetValue(Border.CornerRadiusProperty, new CornerRadius(4));
        border.SetBinding(Border.BackgroundProperty, Bind(Control.BackgroundProperty));
        border.SetBinding(Border.BorderBrushProperty, Bind(Control.BorderBrushProperty));
        border.SetBinding(Border.BorderThicknessProperty, Bind(Control.BorderThicknessProperty));
        border.SetBinding(Border.PaddingProperty, Bind(Control.PaddingProperty));
        var content = new FrameworkElementFactory(typeof(ContentPresenter));
        content.SetValue(ContentPresenter.HorizontalAlignmentProperty, HorizontalAlignment.Center);
        content.SetValue(ContentPresenter.VerticalAlignmentProperty, VerticalAlignment.Center);
        border.AppendChild(content);
        var template = new ControlTemplate(typeof(Button)) { VisualTree = border };
        var hover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
        hover.Setters.Add(new Setter(UIElement.OpacityProperty, 0.88, "Chrome"));
        var pressed = new Trigger { Property = System.Windows.Controls.Primitives.ButtonBase.IsPressedProperty, Value = true };
        pressed.Setters.Add(new Setter(UIElement.OpacityProperty, 0.75, "Chrome"));
        template.Triggers.Add(hover);
        template.Triggers.Add(pressed);
        return template;
    }

    private static System.Windows.Data.Binding Bind(DependencyProperty property) =>
        new System.Windows.Data.Binding(property.Name)
        {
            RelativeSource = new System.Windows.Data.RelativeSource(System.Windows.Data.RelativeSourceMode.TemplatedParent),
        };

    private static Style FocusRing(Palette palette)
    {
        var ring = new FrameworkElementFactory(typeof(Rectangle));
        ring.SetValue(Shape.StrokeProperty, palette.Text);
        ring.SetValue(Shape.StrokeThicknessProperty, 2.0);
        ring.SetValue(Rectangle.RadiusXProperty, 6.0);
        ring.SetValue(Rectangle.RadiusYProperty, 6.0);
        ring.SetValue(FrameworkElement.MarginProperty, new Thickness(-3));
        var style = new Style(typeof(Control));
        style.Setters.Add(new Setter(Control.TemplateProperty, new ControlTemplate(typeof(Control)) { VisualTree = ring }));
        return style;
    }

    public static FrameworkElement Scout(Palette palette)
    {
        var canvas = new Canvas { Width = 64, Height = 64 };
        var teal = Frozen(Color.FromRgb(0x2B, 0xB3, 0x9A));
        canvas.Children.Add(new Path
        {
            Data = Geometry.Parse("M38 18C39 13 42 10 46 9"),
            Stroke = teal,
            StrokeThickness = 3,
            StrokeStartLineCap = PenLineCap.Round,
            StrokeEndLineCap = PenLineCap.Round,
        });
        canvas.Children.Add(new Path
        {
            Data = Geometry.Parse("M48 2.4Q48.9 2.4 49.5 3L53.5 7Q54.6 8.5 53.5 10L49.5 14Q48 15.1 46.5 14L42.5 10Q41.4 8.5 42.5 7L46.5 3Q47.1 2.4 48 2.4Z"),
            Fill = Frozen(Color.FromRgb(0xF2, 0xB5, 0x4A)),
        });
        canvas.Children.Add(new Path
        {
            Data = Geometry.Parse("M11 40C11 25 18 17 32 17C46 17 53 25 53 40C53 56 51 58 32 58C13 58 11 56 11 40Z"),
            Fill = teal,
        });
        foreach (var left in new[] { 22.5, 35.9 })
        {
            var eye = new Rectangle { Width = 5.6, Height = 11, RadiusX = 2.8, RadiusY = 2.8, Fill = palette.ScoutEye };
            Canvas.SetLeft(eye, left);
            Canvas.SetTop(eye, 32);
            canvas.Children.Add(eye);
        }
        var box = new Viewbox { Width = 72, Height = 72, Child = canvas };
        AutomationProperties.SetName(box, "Scout, the Spark Outpost mascot");
        return box;
    }

    public static FrameworkElement StepIcon(StepState state, Palette palette)
    {
        var grid = new Grid { Width = 18, Height = 18 };
        switch (state)
        {
            case StepState.Done:
                grid.Children.Add(new Ellipse { Fill = palette.Success });
                grid.Children.Add(Check(palette.SuccessInk));
                break;
            case StepState.Running:
                grid.Children.Add(Spinner(palette.Accent));
                break;
            default:
                grid.Children.Add(new Ellipse { Stroke = palette.LineStrong, StrokeThickness = 1.5 });
                break;
        }
        return grid;
    }

    public static FrameworkElement StatusChip(string word, Brush color, Brush ink, string glyph, Palette palette)
    {
        var icon = new Grid { Width = 18, Height = 18, VerticalAlignment = VerticalAlignment.Center };
        icon.Children.Add(new Ellipse { Fill = color });
        if (glyph == "check") icon.Children.Add(Check(ink));
        else
            icon.Children.Add(new TextBlock
            {
                Text = glyph,
                Foreground = ink,
                FontFamily = Font,
                FontWeight = FontWeights.Bold,
                FontSize = 12,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
            });
        var label = Line(word, palette, 13);
        label.FontWeight = FontWeights.SemiBold;
        label.Foreground = color;
        label.Margin = new Thickness(6, 0, 0, 0);
        label.VerticalAlignment = VerticalAlignment.Center;
        var row = new StackPanel { Orientation = Orientation.Horizontal, Height = 22, HorizontalAlignment = HorizontalAlignment.Center };
        row.Children.Add(icon);
        row.Children.Add(label);
        return row;
    }

    private static Path Check(Brush ink) => new Path
    {
        Data = Geometry.Parse("M5 9.2L7.8 12L13 6.4"),
        Stroke = ink,
        StrokeThickness = 2,
        StrokeStartLineCap = PenLineCap.Round,
        StrokeEndLineCap = PenLineCap.Round,
        StrokeLineJoin = PenLineJoin.Round,
    };

    public static FrameworkElement Spinner(Brush color)
    {
        var arc = new Path
        {
            Data = Geometry.Parse("M9 1.75A7.25 7.25 0 1 1 1.75 9"),
            Stroke = color,
            StrokeThickness = 2,
            StrokeStartLineCap = PenLineCap.Round,
            StrokeEndLineCap = PenLineCap.Round,
            Width = 18,
            Height = 18,
            RenderTransformOrigin = new Point(0.5, 0.5),
        };
        var turn = new RotateTransform();
        arc.RenderTransform = turn;
        if (SystemParameters.ClientAreaAnimation)
            turn.BeginAnimation(RotateTransform.AngleProperty,
                new DoubleAnimation(0, 360, new Duration(TimeSpan.FromSeconds(1))) { RepeatBehavior = RepeatBehavior.Forever });
        return arc;
    }

    private static SolidColorBrush Frozen(Color color)
    {
        var brush = new SolidColorBrush(color);
        brush.Freeze();
        return brush;
    }
}
