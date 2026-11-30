using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Windows.Forms;
using System.Drawing;
using System.Threading.Tasks;
using System.Reflection;
using System.Runtime.InteropServices;

internal static class PortableInstaller {
    internal const string Attribution = "Desket 桌面陪伴平台";
    static readonly string Source = AppDomain.CurrentDomain.BaseDirectory;
    static bool StableLayout {get{return File.Exists(Path.Combine(Source,"engine","engine-distribution.json"));}}
    static string LegacyExecutable(string root) {
        var current = Path.Combine(root, "Desket-win32-x64", "Desket.exe");
        return File.Exists(current) ? current : Path.Combine(root, "ExampleCharacterPet-win32-x64", "ExampleCharacterPet.exe");
    }
    [STAThread] static int Main(string[] args) {
        // Non-interactive mode performs exactly the same checked copy, without launching the app.
        if (args.Length != 0) {
            var options = new Dictionary<string, string>();
            try {
                if (args.Length % 2 != 0) throw new Exception("安装参数不完整。");
                for (int i = 0; i < args.Length; i += 2) {
                    if ((args[i] != "--install-to" && args[i] != "--shortcut-to" && args[i] != "--profile-root") || options.ContainsKey(args[i]) || String.IsNullOrWhiteSpace(args[i + 1])) throw new Exception("安装参数无效或重复。");
                    options.Add(args[i], args[i + 1]);
                }
                if (!options.ContainsKey("--install-to") || (!StableLayout && options.ContainsKey("--profile-root") && !options.ContainsKey("--shortcut-to")) || (StableLayout&&!options.ContainsKey("--profile-root"))) throw new Exception("请指定安装位置；新布局还须指定新的外部资料目录。");
                if (options.ContainsKey("--profile-root")) options["--profile-root"] = ProfileRoot(options["--profile-root"]);
                Install(options["--install-to"],options.ContainsKey("--profile-root")?options["--profile-root"]:null);
            } catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
            try { if (options.ContainsKey("--shortcut-to")) CreateShortcut(options["--install-to"], options["--shortcut-to"], options.ContainsKey("--profile-root") ? options["--profile-root"] : null); }
            catch { Console.Error.WriteLine("程序已安装，但快捷方式未创建；请从安装目录启动并保留原快捷方式。"); return 2; }
            return 0;
        }
        Application.EnableVisualStyles();
        var form = new Form { Text = "Desket · 便携安装", ClientSize = new Size(600, StableLayout?460:380), FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, StartPosition = FormStartPosition.CenterScreen };
        var heading = new Label { Text = "选择 Desket 安装位置", Left = 25, Top = 22, Width = 550, Height = 30, Font = new Font("Microsoft YaHei UI", 12) };
        var credit = new Label { Text = Attribution, Left = 25, Top = 70, Width = 550, Height = 65 };
        var note = new Label { Text = StableLayout?"请选择程序和资料的独立空文件夹。资料保存在下方指定位置。":"请选择新的空文件夹。用户资料位于 %APPDATA%\\Desket。", Left = 25, Top = 142, Width = 550, Height = 45 };
        var location = new TextBox { Left = 25, Top = 202, Width = 435, Text = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Desket") };
        var browse = new Button { Text = "浏览…", Left = 470, Top = 199, Width = 100 };
        var profileLabel=new Label {Text="外部资料目录（新空目录）",Left=25,Top=240,Width=500,Visible=StableLayout};
        var profileBox=new TextBox {Left=25,Top=264,Width=545,Text=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),"Desket-资料"),Visible=StableLayout};
        var shortcut = new CheckBox { Text = "创建桌面启动快捷方式", Left = 25, Top = StableLayout?310:240, Width = 300, Checked = true };
        var start = new Button { Text = "安装", Left = 470, Top = StableLayout?405:325, Width = 100 };
        var status = new Label { Text = "请先完整解压压缩包，再运行本安装程序。", Left = 25, Top = StableLayout?350:282, Width = 435, Height = 65 };
        browse.Click += delegate { using (var dialog = new FolderBrowserDialog()) { dialog.Description = "选择父目录，将在其中创建 Desket 文件夹"; if (dialog.ShowDialog() == DialogResult.OK) location.Text = Path.Combine(dialog.SelectedPath, "Desket"); } };
        bool busy = false, installed = false;
        form.FormClosing += (sender, e) => { if (busy) e.Cancel = true; };
        start.Click += async delegate {
            if (installed) { form.Close(); return; }
            busy = true; start.Enabled = browse.Enabled = location.Enabled = shortcut.Enabled = profileBox.Enabled = false; status.Text = "正在校验并复制完整程序与资源，请稍候…";
            try {
                string target = location.Text,profile=StableLayout?ProfileRoot(profileBox.Text):null; await Task.Run(() => Install(target,profile)); installed = true;
                status.Text = StableLayout?"安装完成。打开 engine\\PlatformLauncher.exe 即可启动。":"安装完成。打开目标文件夹中的 Desket 程序即可启动。";
                if (shortcut.Checked) try { CreateShortcut(target, Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Desket.lnk")); status.Text = "安装完成，已创建桌面快捷方式。"; }
                catch { MessageBox.Show(form, "程序已安装。快捷方式未创建（可能已有同名快捷方式或桌面不可写），可从安装目录启动。", "快捷方式", MessageBoxButtons.OK, MessageBoxIcon.Information); }
                start.Text = "完成"; busy = false; start.Enabled = true; System.Diagnostics.Process.Start("explorer.exe", target);
            }
            catch (Exception e) { MessageBox.Show(form, e.Message, "安装未完成", MessageBoxButtons.OK, MessageBoxIcon.Error); status.Text = "请检查目标目录和文件完整性后重试。"; busy = false; start.Enabled = browse.Enabled = location.Enabled = shortcut.Enabled = profileBox.Enabled = true; }
        };
        form.Controls.AddRange(new Control[] { heading, credit, note, location, browse, profileLabel,profileBox,shortcut, start, status });
        Application.Run(form); return 0;
    }
    static string Hash(string file) { using (var sha = SHA256.Create()) using (var stream = File.OpenRead(file)) return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant(); }
    static void NoLinks(string requested) {
        var full = Path.GetFullPath(requested);
        for (var at = full; !String.IsNullOrEmpty(at); at = Path.GetDirectoryName(at)) {
            // GetAttributes also detects dangling reparse points, unlike Exists.
            try { if ((File.GetAttributes(at) & FileAttributes.ReparsePoint) != 0) throw new Exception("路径不能包含符号链接或目录联接。"); }
            catch (FileNotFoundException) { } catch (DirectoryNotFoundException) { }
        }
    }
    static string ProfileRoot(string requested) {
        bool absolute = requested.StartsWith("\\\\") || (requested.Length >= 3 && Char.IsLetter(requested[0]) && requested[1] == ':' && (requested[2] == '\\' || requested[2] == '/'));
        if (!absolute || requested.IndexOf('"') >= 0 || requested.IndexOfAny(new char[] { '\r', '\n', '\0' }) >= 0) throw new Exception("隔离资料目录须为明确的绝对目录。");
        var full = Path.GetFullPath(requested).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        if (full.Length <= Path.GetPathRoot(full).Length) throw new Exception("不能使用磁盘根目录作为隔离资料目录。");
        NoLinks(full); return full;
    }
    static void CreateShortcut(string target, string shortcutFile, string profileRoot = null) {
        string executable = StableLayout?Path.Combine(Path.GetFullPath(target),"engine","PlatformLauncher.exe"):LegacyExecutable(Path.GetFullPath(target));
        NoLinks(shortcutFile);
        if (!File.Exists(executable) || File.Exists(shortcutFile)) throw new Exception("主程序不存在或已有同名快捷方式。");
        object shell = null, link = null;
        try {
            shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            link = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { Path.GetFullPath(shortcutFile) });
            foreach (var item in new string[][] { new string[] { "TargetPath", executable }, new string[] { "WorkingDirectory", Path.GetDirectoryName(executable) }, new string[] { "IconLocation", executable + ",0" }, new string[] { "Description", "启动 Desket" } }) link.GetType().InvokeMember(item[0], BindingFlags.SetProperty, null, link, new object[] { item[1] });
            // ProfileRoot strips trailing separators and rejects quotes, so this
            // remains one Windows argument even when the directory has spaces.
            if (!StableLayout&&profileRoot != null) link.GetType().InvokeMember("Arguments", BindingFlags.SetProperty, null, link, new object[] { "\"--profile-root=" + profileRoot + "\"" });
            link.GetType().InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
        } finally { if (link != null) Marshal.FinalReleaseComObject(link); if (shell != null) Marshal.FinalReleaseComObject(shell); }
    }
    static void Install(string requested,string profileRoot=null) {
        string target = Path.GetFullPath(requested).TrimEnd(Path.DirectorySeparatorChar);
        string source = Path.GetFullPath(Source).TrimEnd(Path.DirectorySeparatorChar);
        NoLinks(source); NoLinks(target);
        if(StableLayout){if(profileRoot==null)throw new Exception("请选择新的外部资料目录。");profileRoot=ProfileRoot(profileRoot);if(profileRoot.Equals(target,StringComparison.OrdinalIgnoreCase)||profileRoot.StartsWith(target+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)||target.StartsWith(profileRoot+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)||profileRoot.Equals(source,StringComparison.OrdinalIgnoreCase)||profileRoot.StartsWith(source+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)||source.StartsWith(profileRoot+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new Exception("资料目录不能与程序或解压目录重叠。");if(File.Exists(profileRoot)||Directory.Exists(profileRoot)&&Directory.GetFileSystemEntries(profileRoot).Length!=0)throw new Exception("资料目录须为新空目录；不自动接管旧资料。");}
        if (target.Equals(source, StringComparison.OrdinalIgnoreCase) || target.StartsWith(source + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || source.StartsWith(target + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new Exception("安装位置不能与解压目录重叠。");
        if (File.Exists(target) || (Directory.Exists(target) && Directory.GetFileSystemEntries(target).Length != 0)) throw new Exception("请选择新的空文件夹，避免覆盖已有程序或资料。");
        var files = new List<string[]>(); var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (string line in File.ReadAllLines(Path.Combine(source, "安装文件校验.sha256"), Encoding.UTF8)) {
            if (line.Length < 67 || line.Substring(64, 2) != "  ") throw new Exception("安装清单无效，请重新下载完整压缩包。");
            string relative = line.Substring(66); string full = Path.GetFullPath(Path.Combine(source, relative.Replace('/', Path.DirectorySeparatorChar)));
            if (Path.IsPathRooted(relative)) throw new Exception("安装清单路径必须为相对路径。");
            foreach (var segment in relative.Replace('\\', '/').Split('/')) if (segment == "" || segment == "." || segment == ".." || segment.IndexOf(':') >= 0 || segment.TrimEnd(' ', '.') != segment) throw new Exception("安装清单路径无效。");
            if (!full.StartsWith(source + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !seen.Add(full) || (File.GetAttributes(full) & FileAttributes.ReparsePoint) != 0) throw new Exception("安装清单包含不安全的路径。");
            for (var parent = Directory.GetParent(full); parent != null && parent.FullName.Length >= source.Length; parent = parent.Parent) if ((parent.Attributes & FileAttributes.ReparsePoint) != 0) throw new Exception("安装来源不能包含符号链接。");
            if (Hash(full) != line.Substring(0, 64)) throw new Exception("安装文件校验失败，请重新下载完整压缩包。");
            files.Add(new string[] { relative, full, line.Substring(0, 64) });
        }
        if (!seen.Contains(StableLayout?Path.Combine(source,"engine","PlatformLauncher.exe"):LegacyExecutable(source))) throw new Exception("缺少主程序，无法安装。");
        Directory.CreateDirectory(target);
        foreach (var file in files) {
            string destination = Path.Combine(target, file[0].Replace('/', Path.DirectorySeparatorChar));
            NoLinks(destination);
            Directory.CreateDirectory(Path.GetDirectoryName(destination));
            for (var parent = new DirectoryInfo(Path.GetDirectoryName(destination)); parent != null; parent = parent.Parent) if ((parent.Attributes & FileAttributes.ReparsePoint) != 0) throw new Exception("安装目标不能包含符号链接。");
            File.Copy(file[1], destination, false);
            if (Hash(destination) != file[2]) throw new Exception("写入校验失败，请检查磁盘空间并换空目录重试。");
        }
        File.Copy(Path.Combine(source, "安装文件校验.sha256"), Path.Combine(target, "安装文件校验.sha256"), false);
        if(StableLayout){var executable=Path.Combine(target,"engine","PlatformLauncher.exe");using(var process=System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(executable,"--headless \"--initialize-profile="+profileRoot+"\""){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Path.GetDirectoryName(executable)})){process.WaitForExit();if(process.ExitCode!=0)throw new Exception("程序已复制，但资料目录绑定未完成。请保留目录并换新空目录重试。");}}
    }
}
