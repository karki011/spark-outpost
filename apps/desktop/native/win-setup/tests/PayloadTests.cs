using System;
using System.IO;
using System.Text;
using Xunit;

namespace SparkSetup.Tests;

public class PayloadTests
{
    private const string Meta = "version=0.1.1\nproductName=Spark Outpost\nappExe=Spark Outpost.exe\ninstallDir=spark-outpost\nunpackedBytes=1234\n";

    private static MemoryStream Bundle(byte[] stub, byte[] installer, string meta, string magic = Payload.Magic)
    {
        var metaBytes = Encoding.UTF8.GetBytes(meta);
        var stream = new MemoryStream();
        stream.Write(stub, 0, stub.Length);
        stream.Write(installer, 0, installer.Length);
        stream.Write(metaBytes, 0, metaBytes.Length);
        stream.Write(BitConverter.GetBytes((long)installer.Length), 0, 8);
        stream.Write(BitConverter.GetBytes((long)metaBytes.Length), 0, 8);
        stream.Write(Encoding.ASCII.GetBytes(magic), 0, 8);
        return stream;
    }

    [Fact]
    public void FindsTheInstallerAfterTheProgram()
    {
        var installer = Encoding.ASCII.GetBytes("NSIS installer bytes");
        using var stream = Bundle(new byte[] { 0x4D, 0x5A, 1, 2, 3 }, installer, Meta);
        var span = Payload.Read(stream);
        Assert.NotNull(span);
        Assert.Equal(5, span!.Offset);
        Assert.Equal(installer.Length, span.Length);
        Assert.Equal("Spark Outpost.exe", span.Info.AppExe);
        Assert.Equal("spark-outpost", span.Info.InstallDir);
        Assert.Equal(1234, span.Info.UnpackedBytes);

        var target = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N") + ".exe");
        try
        {
            Payload.Extract(stream, span, target);
            Assert.Equal(installer, File.ReadAllBytes(target));
        }
        finally
        {
            File.Delete(target);
        }
    }

    [Fact]
    public void RefusesAProgramWithNoInstaller()
    {
        using var plain = new MemoryStream(new byte[] { 0x4D, 0x5A, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 });
        Assert.Null(Payload.Read(plain));
        using var wrongMagic = Bundle(new byte[] { 1 }, new byte[] { 2 }, Meta, "NOTSETUP");
        Assert.Null(Payload.Read(wrongMagic));
    }

    [Fact]
    public void RefusesMissingOrUnsafeDetails()
    {
        Assert.Null(Payload.ParseInfo("version=1\nproductName=Spark Outpost\nappExe=Spark Outpost.exe\ninstallDir=spark-outpost\n"));
        Assert.Null(Payload.ParseInfo(Meta.Replace("installDir=spark-outpost", "installDir=..")));
        Assert.Null(Payload.ParseInfo(Meta.Replace("appExe=Spark Outpost.exe", "appExe=..\\evil.exe")));
        Assert.Null(Payload.ParseInfo(Meta.Replace("unpackedBytes=1234", "unpackedBytes=0")));
        Assert.NotNull(Payload.ParseInfo(Meta.Replace("\n", "\r\n")));
    }
}
