using System;
using System.ComponentModel;
using System.IO;

namespace SparkSetup;

public static class ErrorText
{
    private const int DiskFull = unchecked((int)0x80070070);
    private const int HandleDiskFull = unchecked((int)0x80070027);
    private const int Cancelled = 1223;
    private const int VirusFound = 225;

    public static InstallFailure Damaged() => new InstallFailure(
        "This setup file is damaged or incomplete. Download Spark Outpost again.",
        "No installer was found inside the setup file.");

    public static InstallFailure ForExitCode(int code) => new InstallFailure(
        "The installer stopped before it finished. Close Spark Outpost if it's open in another account, then try again.",
        $"Installer exit code {code}");

    public static InstallFailure ForException(Exception error)
    {
        switch (error)
        {
            case InstallFailure failure:
                return failure;
            case IOException io when io.HResult == DiskFull || io.HResult == HandleDiskFull:
                return new InstallFailure(
                    "There isn't enough free disk space. Spark Outpost needs about 1 GB. Free some space, then try again.",
                    io.Message);
            case UnauthorizedAccessException access:
                return new InstallFailure(
                    "Windows wouldn't let Setup write its files. Another program may be using them, or your antivirus blocked Setup.",
                    access.Message);
            case Win32Exception win when win.NativeErrorCode == Cancelled:
                return new InstallFailure("Windows stopped the installer from starting.", win.Message);
            case Win32Exception win when win.NativeErrorCode == VirusFound:
                return new InstallFailure(
                    "Your antivirus stopped the installer. Allow Spark Outpost Setup in your antivirus, then try again.",
                    win.Message);
            case Win32Exception win:
                return new InstallFailure($"The installer couldn't start (error {win.NativeErrorCode}).", win.Message);
            case EndOfStreamException:
                return Damaged();
            default:
                return new InstallFailure("Something went wrong while installing.", error.Message);
        }
    }
}
