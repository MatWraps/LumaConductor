// Per-user installer. No elevation, background service or startup task.
using System;
using System.IO;
using System.Collections.Generic;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using System.Diagnostics;

class Setup {
    const string Title = "LumaConductor 2.0.1";
    [STAThread]
    static int Main(string[] args) {
        try {
            bool extract = args.Length == 2 && args[0] == "--extract";
            string root = extract ? Path.GetFullPath(args[1]) :
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LumaConductor", "Current");
            if (!Environment.Is64BitOperatingSystem) throw new Exception("This release requires 64-bit Windows.");
            if (!extract && MessageBox.Show("Close any running LumaConductor console. Install or update for your Windows account in\n" + root +
                    "\n\nIncludes Python 3.13 and a Start menu shortcut. No administrator rights required.",
                    Title, MessageBoxButtons.OKCancel, MessageBoxIcon.Information) != DialogResult.OK) return 0;
            Install(root);
            if (extract) return 0;
            string exe = Path.Combine(root, "python.exe");
            string shortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),"LumaConductor.lnk");
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic link = shell.CreateShortcut(shortcut);
            link.TargetPath = exe;
            link.WorkingDirectory = root;
            link.Arguments = "prism.py";
            link.Description = Title+" - Local sequence designer";
            link.Save();
            if (MessageBox.Show("Installed. Start LumaConductor now?\nKeep its console open while using the app.",
                    Title, MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                Process.Start(new ProcessStartInfo(exe,"prism.py"){WorkingDirectory=root});
            return 0;
        } catch (Exception e) {
            if(args.Length == 0) MessageBox.Show(e.Message,Title,MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }

    static void Install(string root) {
        const string marker = ".lumaconductor";
        bool update = Directory.Exists(root);
        if (update && ((File.GetAttributes(root) & FileAttributes.ReparsePoint) != 0 ||
            !File.Exists(Path.Combine(root, marker)) ||
            File.ReadAllText(Path.Combine(root, marker)) != "LumaConductor"))
            throw new Exception("Unrecognized install folder. Existing files were left in place.\n"+root);
        string stage = root + ".stage-" + Guid.NewGuid().ToString("N");
        string backup = stage + ".backup";
        var applied = new Stack<string>();
        bool keepBackup = false;
        try {
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("bundle.zip"))
            using (ZipArchive zip = new ZipArchive(stream, ZipArchiveMode.Read))
                zip.ExtractToDirectory(stage);
            if (!update) {
                File.WriteAllText(Path.Combine(stage,marker),"LumaConductor");
                Directory.Move(stage,root);
                return;
            }
            Directory.CreateDirectory(backup);
            if (Directory.GetDirectories(stage).Length != 0) throw new Exception("Unexpected package structure.");
            foreach (string file in Directory.GetFiles(stage)) {
                string name = Path.GetFileName(file);
                string target = Path.Combine(root,name);
                if (File.Exists(target)) {
                    if ((File.GetAttributes(target) & FileAttributes.ReparsePoint) != 0)
                        throw new Exception("Cannot replace linked files.");
                    File.Replace(file,target,Path.Combine(backup,name));
                } else File.Move(file,target);
                applied.Push(name);
            }
        } catch {
            keepBackup = true;
            while (applied.Count > 0) {
                string name = applied.Pop();
                string old = Path.Combine(backup,name);
                string target = Path.Combine(root,name);
                if (File.Exists(old)) File.Replace(old,target,null);
                else File.Delete(target);
            }
            keepBackup = false;
            throw;
        } finally {
            if (Directory.Exists(stage)) Directory.Delete(stage,true);
            if (!keepBackup && Directory.Exists(backup)) Directory.Delete(backup,true);
        }
    }
}
