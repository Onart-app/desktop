// Onart.exe: the dev copy's own start. A GUI-subsystem program with the dev copy's icon and version info, so a shortcut to it
// shows Onart Dev and opens no console. It runs, hidden, the node.exe of this repo on `scripts\shell-dev.ts` with the command line it
// was given byte for byte (`--data-dir`, `--agent-port`), and returns that script's exit code; the script starts the Electron shell
// detached and ends, so this process ends a few seconds after the double click. The repo is found from this file's place
// (scripts\app-launcher\Onart.exe, two folders up): no path of anyone's is in the code. Built by scripts/build-launcher.ts
// (csc.exe of Windows); it is not committed.
//
// A failure before any window (node or the script missing, the script's own error) is a native box that names what failed and the
// log's path, `.cache\tmp\onart-start.log`; with ONART_LAUNCHER_QUIET=1 (the callers that read the answer, such as
// `onart window open`) there is no box and the script's output and exit code pass through.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

[assembly: AssemblyTitle("Onart Dev")]
[assembly: AssemblyProduct("Onart Dev")]
[assembly: AssemblyDescription("Onart Dev")]
[assembly: AssemblyCompany("Onart")]
[assembly: AssemblyVersion("0.1.0.0")]
[assembly: AssemblyFileVersion("0.1.0.0")]

static class OnartApp
{
    // The longest the script may take: it builds the shell once after a change and, the first time, unpacks Electron.
    const int WaitMs = 10 * 60 * 1000;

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

    static void Say(TextWriter writer, string text)
    {
        // a GUI process started from Explorer has no console to write to; a caller that redirected it has
        try { writer.Write(text); writer.Flush(); } catch (Exception) { }
    }

    static void Box(string text)
    {
        MessageBox.Show(text, "Onart Dev", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }

    static int Fail(bool quiet, string text)
    {
        Say(Console.Error, "Onart: " + text + "\n");
        if (!quiet) Box(text);
        return 1;
    }

    static string Tail(string text, int max)
    {
        text = text.Trim();
        return text.Length <= max ? text : text.Substring(text.Length - max);
    }

    [STAThread]
    static int Main()
    {
        bool quiet = Environment.GetEnvironmentVariable("ONART_LAUNCHER_QUIET") == "1";
        string exe = Process.GetCurrentProcess().MainModule.FileName;
        string root = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(exe), "..", ".."));
        string node = Path.Combine(root, "node_modules", ".bin", "node.exe");
        string script = Path.Combine(root, "scripts", "shell-dev.ts");
        string tmp = Path.Combine(root, ".cache", "tmp");
        string log = Path.Combine(tmp, "onart-start.log");
        foreach (string needed in new[] { node, script })
        {
            if (!File.Exists(needed)) return Fail(quiet, "Onart cannot start: " + needed + " is missing.");
        }
        var start = new ProcessStartInfo
        {
            FileName = node,
            Arguments = "\"" + script + "\"" + AfterProgramName(Environment.CommandLine),
            WorkingDirectory = root,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        try
        {
            Directory.CreateDirectory(tmp);
            start.EnvironmentVariables["TEMP"] = tmp;
            start.EnvironmentVariables["TMP"] = tmp;
            start.EnvironmentVariables["NODE_COMPILE_CACHE"] = Path.Combine(root, ".cache", "node-compile");
            // the shell reads this to take the app's taskbar identity and to name the exe in a failure box
            start.EnvironmentVariables["ONART_APP_EXE"] = exe;
            var output = new StringBuilder();
            var errors = new StringBuilder();
            using (Process process = Process.Start(start))
            {
                process.OutputDataReceived += (sender, e) => { if (e.Data != null) lock (output) output.Append(e.Data).Append('\n'); };
                process.ErrorDataReceived += (sender, e) => { if (e.Data != null) lock (errors) errors.Append(e.Data).Append('\n'); };
                process.StandardInput.Close();
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
                if (!process.WaitForExit(WaitMs))
                {
                    try { process.Kill(); } catch (Exception) { }
                    return Fail(quiet, "Onart did not start in " + (WaitMs / 60000) + " minutes; the start was ended.");
                }
                process.WaitForExit();
                Say(Console.Out, output.ToString());
                Say(Console.Error, errors.ToString());
                if (process.ExitCode == 0) return 0;
                string said = errors.Length > 0 ? errors.ToString() : output.ToString();
                try { File.WriteAllText(log, said, new UTF8Encoding(false)); } catch (Exception) { }
                if (!quiet) Box("Onart did not start.\n\n" + Tail(said, 600) + "\n\nLog: " + log);
                return process.ExitCode;
            }
        }
        catch (Exception error)
        {
            return Fail(quiet, "Onart cannot start " + node + ": " + error.Message);
        }
    }
}
