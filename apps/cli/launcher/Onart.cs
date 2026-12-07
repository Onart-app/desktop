// onart.exe: the `onart` command for Windows. It starts `node <cli>` with the command line it was given byte for byte and
// returns node's exit code. It exists because `onart.cmd` hands `%*` to cmd.exe, which runs what follows a `&` in an argument
// and eats `^` and `%VAR%`; a binary never goes through cmd.exe. Built by scripts/build-launcher.ts (csc.exe of Windows).
//
// onart.target, UTF-8, beside this exe (the studio rewrites it when the install moves):
//   line 1  node.exe          line 2  the CLI's entry file          line 3 (optional)  NODE_COMPILE_CACHE folder
using System;
using System.Diagnostics;
using System.IO;
using System.Text;

static class Onart
{
    static int Fail(string message)
    {
        Console.Out.Write("{\"error\":{\"code\":\"INTERNAL\",\"message\":\"" + message.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"}}\n");
        return 2;
    }

    // The command line after the program name, by the rules of the C runtime: the name is quoted or ends at the first blank.
    static string AfterProgramName(string raw)
    {
        int i = 0;
        while (i < raw.Length && (raw[i] == ' ' || raw[i] == '\t')) i++;
        if (i < raw.Length && raw[i] == '"')
        {
            i++;
            while (i < raw.Length && raw[i] != '"') i++;
            if (i < raw.Length) i++;
        }
        else
        {
            while (i < raw.Length && raw[i] != ' ' && raw[i] != '\t') i++;
        }
        return raw.Substring(i);
    }

    static int Main()
    {
        string here = Path.GetDirectoryName(Process.GetCurrentProcess().MainModule.FileName);
        string[] target;
        try
        {
            target = File.ReadAllLines(Path.Combine(here, "onart.target"), new UTF8Encoding(false));
        }
        catch (Exception error)
        {
            return Fail("onart.target beside onart.exe cannot be read: " + error.Message);
        }
        if (target.Length < 2 || target[0].Length == 0 || target[1].Length == 0)
        {
            return Fail("onart.target needs the node.exe path and the CLI entry path on two lines");
        }
        var start = new ProcessStartInfo
        {
            FileName = target[0],
            Arguments = "\"" + target[1] + "\"" + AfterProgramName(Environment.CommandLine),
            UseShellExecute = false,
        };
        if (target.Length > 2 && target[2].Length > 0)
        {
            start.EnvironmentVariables["NODE_COMPILE_CACHE"] = target[2];
        }
        // node and this process share the console: a Ctrl+C reaches node, and this launcher stays to return its exit code
        Console.CancelKeyPress += (sender, e) => { e.Cancel = true; };
        try
        {
            using (Process node = Process.Start(start))
            {
                node.WaitForExit();
                return node.ExitCode;
            }
        }
        catch (Exception error)
        {
            return Fail("cannot start " + target[0] + ": " + error.Message);
        }
    }
}
