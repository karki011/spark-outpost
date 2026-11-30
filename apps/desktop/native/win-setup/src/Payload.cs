using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace SparkSetup;

public sealed class SetupInfo
{
    public string Version { get; set; } = "";
    public string ProductName { get; set; } = "";
    public string AppExe { get; set; } = "";
    public string InstallDir { get; set; } = "";
    public long UnpackedBytes { get; set; }
}

public sealed class PayloadSpan
{
    public PayloadSpan(long offset, long length, SetupInfo info)
    {
        Offset = offset;
        Length = length;
        Info = info;
    }

    public long Offset { get; }
    public long Length { get; }
    public SetupInfo Info { get; }
}

public static class Payload
{
    public const string Magic = "SPKSETUP";
    public const int TrailerLength = 24;

    public static SetupInfo? ParseInfo(string text)
    {
        var values = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var raw in text.Split('\n'))
        {
            var line = raw.TrimEnd('\r');
            var split = line.IndexOf('=');
            if (split <= 0) continue;
            values[line.Substring(0, split)] = line.Substring(split + 1);
        }
        if (!values.TryGetValue("version", out var version)) return null;
        if (!values.TryGetValue("productName", out var product)) return null;
        if (!values.TryGetValue("appExe", out var appExe)) return null;
        if (!values.TryGetValue("installDir", out var installDir)) return null;
        if (!values.TryGetValue("unpackedBytes", out var bytesText)) return null;
        if (!long.TryParse(bytesText, out var bytes) || bytes <= 0) return null;
        if (!SafeName(appExe) || !SafeName(installDir) || !SafeName(product)) return null;
        return new SetupInfo
        {
            Version = version,
            ProductName = product,
            AppExe = appExe,
            InstallDir = installDir,
            UnpackedBytes = bytes,
        };
    }

    private static bool SafeName(string name) =>
        name.Length > 0 && name.IndexOfAny(Path.GetInvalidFileNameChars()) < 0 && name != "." && name != "..";

    public static PayloadSpan? Read(Stream stream)
    {
        if (stream.Length < TrailerLength) return null;
        var trailer = new byte[TrailerLength];
        stream.Seek(-TrailerLength, SeekOrigin.End);
        ReadExactly(stream, trailer);
        if (Encoding.ASCII.GetString(trailer, 16, 8) != Magic) return null;
        var installerLength = BitConverter.ToInt64(trailer, 0);
        var metaLength = BitConverter.ToInt64(trailer, 8);
        var metaStart = stream.Length - TrailerLength - metaLength;
        var installerStart = metaStart - installerLength;
        if (installerLength <= 0 || metaLength <= 0 || metaLength > 64 * 1024 || installerStart < 0) return null;
        var meta = new byte[metaLength];
        stream.Seek(metaStart, SeekOrigin.Begin);
        ReadExactly(stream, meta);
        var info = ParseInfo(Encoding.UTF8.GetString(meta));
        return info == null ? null : new PayloadSpan(installerStart, installerLength, info);
    }

    public static void Extract(Stream stream, PayloadSpan span, string target)
    {
        stream.Seek(span.Offset, SeekOrigin.Begin);
        var buffer = new byte[1024 * 1024];
        var left = span.Length;
        using var output = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None);
        while (left > 0)
        {
            var read = stream.Read(buffer, 0, (int)Math.Min(buffer.Length, left));
            if (read <= 0) throw new EndOfStreamException("The setup file ended early.");
            output.Write(buffer, 0, read);
            left -= read;
        }
    }

    private static void ReadExactly(Stream stream, byte[] buffer)
    {
        var done = 0;
        while (done < buffer.Length)
        {
            var read = stream.Read(buffer, done, buffer.Length - done);
            if (read <= 0) throw new EndOfStreamException("The setup file ended early.");
            done += read;
        }
    }
}
