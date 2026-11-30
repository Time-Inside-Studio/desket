// Stable Windows supervisor. The trusted initial engine supplies the update
// protocol; this binary owns install exclusion, checked process/job lifetimes,
// inherited private pipes and FlushFileBuffers/ReplaceFile selection commit.
using System;
using System.IO;
using System.Text;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

internal static class PlatformLauncher {
    static JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength=8*1024*1024, RecursionLimit=64 };
    static string Root;
    static Process Service;
    static AuthPipe ServicePipe;
    static string Runtime;
    static bool SoftwareRendering;
    static NamedPipeClientStream RecoveryFeedback;
    static string RecoveryToken;
    static bool RecoveryResultSent;
    static Dictionary<string,object> Probe;
    static object OutputLock=new object();
    static Dictionary<int,Child> Children=new Dictionary<int,Child>();
    static List<IDisposable> Pinned=new List<IDisposable>();
    static HashSet<string> PinnedDirectories=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    static List<IntPtr> Jobs=new List<IntPtr>();
    class Child { public Process Process; public IntPtr Job; public AuthPipe Pipe; }
    class AuthPipe : IDisposable {
        public string Name="PetPlatform-"+Guid.NewGuid().ToString();
        public NamedPipeServerStream Server;public StreamReader Reader;public StreamWriter Writer;
        public AuthPipe(bool retain=true){var sid=WindowsIdentity.GetCurrent().User;var security=new PipeSecurity();security.SetAccessRuleProtection(true,false);security.SetOwner(sid);security.AddAccessRule(new PipeAccessRule(sid,PipeAccessRights.FullControl,AccessControlType.Allow));Server=new NamedPipeServerStream(Name,PipeDirection.InOut,1,PipeTransmissionMode.Byte,PipeOptions.Asynchronous,65536,65536,security);if(retain)Pinned.Add(this);}
        public string Argument {get{return "--supervisor-pipe=\\\\.\\pipe\\"+Name;}}
        public void Connect(int pid){var pending=Server.BeginWaitForConnection(null,null);Need(pending.AsyncWaitHandle.WaitOne(15000));Server.EndWaitForConnection(pending);uint client;Need(GetNamedPipeClientProcessId(Server.SafePipeHandle,out client)&&client==(uint)pid);Reader=new StreamReader(Server,new UTF8Encoding(false,true),false,65536,true);Writer=new StreamWriter(Server,new UTF8Encoding(false),65536,true){AutoFlush=true};}
        public void Write(string line){lock(this){Writer.WriteLine(line);Writer.Flush();}}
        public void Dispose(){if(Writer!=null)Writer.Dispose();if(Reader!=null)Reader.Dispose();Server.Dispose();}
    }
    [StructLayout(LayoutKind.Sequential)] struct FileInfo { public uint Attributes; public System.Runtime.InteropServices.ComTypes.FILETIME Creation,Access,Write; public uint Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow; }
    [StructLayout(LayoutKind.Sequential)] struct BasicLimits { public long ProcessTime,JobTime; public uint Flags; public UIntPtr MinWorkingSet,MaxWorkingSet; public uint ActiveProcessLimit; public UIntPtr Affinity; public uint PriorityClass,SchedulingClass; }
    [StructLayout(LayoutKind.Sequential)] struct IoCounters { public ulong ReadOperations,WriteOperations,OtherOperations,ReadBytes,WriteBytes,OtherBytes; }
    [StructLayout(LayoutKind.Sequential)] struct ExtendedLimits { public BasicLimits Basic; public IoCounters Io; public UIntPtr ProcessMemory,JobMemory,PeakProcess,PeakJob; }
    [StructLayout(LayoutKind.Sequential)] struct Accounting { public long UserTime,KernelTime,PeriodUserTime,PeriodKernelTime; public uint PageFaults,TotalProcesses,ActiveProcesses,TerminatedProcesses; }
    [StructLayout(LayoutKind.Sequential)] struct SecurityAttributes {public int Length;public IntPtr Descriptor;public int Inherit;}
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct StartupInfo {public int Size;public string Reserved,Desktop,Title;public int X,Y,XSize,YSize,XChars,YChars,Fill,Flags;public short Show,ReservedSize;public IntPtr ReservedBytes,Input,Output,Error;}
    [StructLayout(LayoutKind.Sequential)] struct StartupInfoEx {public StartupInfo Info;public IntPtr Attributes;}
    [StructLayout(LayoutKind.Sequential)] struct ProcessInfo {public IntPtr Process,Thread;public int Pid,Tid;}
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string name,uint access,uint share,IntPtr security,uint creation,uint flags,IntPtr template);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandle(SafeFileHandle handle,out FileInfo info);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetFinalPathNameByHandle(SafeFileHandle handle,StringBuilder buffer,uint length,uint flags);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr security,string name);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int kind,ref ExtendedLimits value,int bytes);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int kind,out Accounting value,int bytes,IntPtr returned);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe,out uint pid);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetNamedPipeServerProcessId(SafePipeHandle pipe,out uint pid);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateJobObject(IntPtr handle,uint code);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool CreatePipe(out IntPtr read,out IntPtr write,ref SecurityAttributes security,uint size);
    [DllImport("kernel32.dll",EntryPoint="CreateFileW",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr InheritedFile(string file,uint access,uint share,ref SecurityAttributes security,uint creation,uint flags,IntPtr template);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref IntPtr size);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr attribute,IntPtr value,IntPtr size,IntPtr previous,IntPtr returned);
    [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string application,StringBuilder command,IntPtr processSecurity,IntPtr threadSecurity,bool inherit,uint flags,IntPtr environment,string directory,ref StartupInfoEx startup,out ProcessInfo info);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateProcess(IntPtr process,uint code);
    static void Need(bool ok){if(!ok)throw new Exception("更新入口检查未通过，程序和资料已保留。");}
    static string Hash(byte[] bytes){using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();}
    static bool Hex(string text){return text!=null&&System.Text.RegularExpressions.Regex.IsMatch(text,"^[a-f0-9]{64}$");}
    static string Text(Dictionary<string,object> v,string key){object x;Need(v.TryGetValue(key,out x)&&x is string);return (string)x;}
    static string Canonical(string file){var full=Path.GetFullPath(file).TrimEnd('\\','/');Need(full.Length>3&&!full.StartsWith("\\\\")&&full.IndexOfAny(new char[]{'\0','\r','\n','"'})<0);return full;}
    static bool Within(string root,string file){return file.StartsWith(root+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase);}
    static void PinDirectory(string requested){
        string full=Path.GetFullPath(requested);if(PinnedDirectories.Contains(full))return;string parent=Path.GetDirectoryName(full);if(parent!=null&&parent!=full)PinDirectory(parent);
        var h=CreateFile(full,0x80,3,IntPtr.Zero,3,0x02200000,IntPtr.Zero);Need(!h.IsInvalid);
        FileInfo info;Need(GetFileInformationByHandle(h,out info)&&(info.Attributes&0x400)==0&&(info.Attributes&0x10)!=0);
        var name=new StringBuilder(32768);Need(GetFinalPathNameByHandle(h,name,(uint)name.Capacity,0)>0);
        string final=name.ToString();if(final.StartsWith("\\\\?\\"))final=final.Substring(4);
        Need(String.Equals(final.TrimEnd('\\'),full.TrimEnd('\\'),StringComparison.OrdinalIgnoreCase));Pinned.Add(h);PinnedDirectories.Add(full);
    }
    static byte[] Read(string requested){
        string file=Canonical(requested);PinDirectory(Path.GetDirectoryName(file));
        var h=CreateFile(file,0x80000000,1,IntPtr.Zero,3,0x00200000,IntPtr.Zero);Need(!h.IsInvalid);FileInfo info;Need(GetFileInformationByHandle(h,out info)&&(info.Attributes&0x410)==0&&info.Links==1);
        using(var stream=new FileStream(h,FileAccess.Read)){Need(stream.Length<=8*1024*1024);byte[] bytes=new byte[(int)stream.Length];int at=0;while(at<bytes.Length){int n=stream.Read(bytes,at,bytes.Length-at);Need(n>0);at+=n;}return bytes;}
    }
    static void PinProgram(string file,string digest){PinDirectory(Path.GetDirectoryName(file));var h=CreateFile(file,0x80000000,1,IntPtr.Zero,3,0x00200000,IntPtr.Zero);Need(!h.IsInvalid);FileInfo stat;Need(GetFileInformationByHandle(h,out stat)&&(stat.Attributes&0x410)==0&&stat.Links==1);var stream=new FileStream(h,FileAccess.Read);using(var sha=SHA256.Create())Need(BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant()==digest);stream.Position=0;Pinned.Add(stream);}
    static void Skip(string s,ref int at){while(at<s.Length&&Char.IsWhiteSpace(s[at]))at++;}
    static string StringToken(string s,ref int at){Need(at<s.Length&&s[at]=='"');int start=at++;while(at<s.Length){char c=s[at++];if(c=='\\'){Need(at<s.Length);at++;}else if(c=='"')return Json.Deserialize<string>(s.Substring(start,at-start));}throw new Exception("无效更新JSON");}
    static void CheckValue(string s,ref int at,int depth){
        Need(depth<=64);Skip(s,ref at);Need(at<s.Length);char c=s[at];
        if(c=='"'){StringToken(s,ref at);return;}
        if(c=='{'||c=='['){bool obj=c=='{';char end=obj?'}':']';at++;Skip(s,ref at);var keys=new HashSet<string>(StringComparer.Ordinal);if(at<s.Length&&s[at]==end){at++;return;}
            while(true){if(obj){Skip(s,ref at);Need(keys.Add(StringToken(s,ref at)));Skip(s,ref at);Need(at<s.Length&&s[at++]==':');}CheckValue(s,ref at,depth+1);Skip(s,ref at);Need(at<s.Length);char next=s[at++];if(next==end)return;Need(next==',');}
        }int begin=at;while(at<s.Length&&",]} \r\n\t".IndexOf(s[at])<0)at++;Need(at>begin);
    }
    static Dictionary<string,object> Parse(string text){Need(text.Length<=8*1024*1024&&text.Length>0&&text[0]!='\ufeff');int at=0;CheckValue(text,ref at,0);Skip(text,ref at);Need(at==text.Length);return Json.Deserialize<Dictionary<string,object>>(text);}
    static Dictionary<string,object> ObjectFile(string file){return Parse(new UTF8Encoding(false,true).GetString(Read(file)));}
    static string Quote(string s){Need(s.IndexOfAny(new char[]{'\0','\r','\n'})<0);var b=new StringBuilder("\"");int slashes=0;foreach(char c in s){if(c=='\\'){slashes++;continue;}if(c=='"'){b.Append('\\',slashes*2+1).Append(c);slashes=0;continue;}b.Append('\\',slashes).Append(c);slashes=0;}return b.Append('\\',slashes*2).Append('"').ToString();}
    static IntPtr Job(){IntPtr job=CreateJobObject(IntPtr.Zero,null);Need(job!=IntPtr.Zero);var limits=new ExtendedLimits();limits.Basic.Flags=0x2000;Need(SetInformationJobObject(job,9,ref limits,Marshal.SizeOf(typeof(ExtendedLimits))));Jobs.Add(job);return job;}
    static Process StartManaged(ProcessStartInfo requested,IntPtr job){
        // Start SUSPENDED with an explicit inherited-handle allowlist. Attach
        // the job before the first instruction; Process.Start then Assign has
        // a race in which Chromium descendants can escape executor ownership.
        var security=new SecurityAttributes{Length=Marshal.SizeOf(typeof(SecurityAttributes)),Inherit=1};IntPtr read=IntPtr.Zero,write=IntPtr.Zero,nul=IntPtr.Zero,attributes=IntPtr.Zero,handles=IntPtr.Zero,environment=IntPtr.Zero;var created=new ProcessInfo();bool started=false,resumed=false,listReady=false;
        try{
            Need(CreatePipe(out read,out write,ref security,65536));nul=InheritedFile("NUL",0x80000000,3,ref security,3,0x80,IntPtr.Zero);Need(nul!=new IntPtr(-1));
            IntPtr size=IntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref size);Need(size.ToInt64()>0);attributes=Marshal.AllocHGlobal(size);Need(InitializeProcThreadAttributeList(attributes,1,0,ref size));listReady=true;
            handles=Marshal.AllocHGlobal(IntPtr.Size*2);Marshal.WriteIntPtr(handles,write);Marshal.WriteIntPtr(handles,IntPtr.Size,nul);Need(UpdateProcThreadAttribute(attributes,0,new IntPtr(0x20002),handles,new IntPtr(IntPtr.Size*2),IntPtr.Zero,IntPtr.Zero));
            var variables=new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase);foreach(System.Collections.DictionaryEntry e in requested.EnvironmentVariables)variables[(string)e.Key]=(string)e.Value;variables.Remove("ELECTRON_RUN_AS_NODE");variables.Remove("ELECTRON_NO_ASAR");var block=new StringBuilder();foreach(var e in variables)block.Append(e.Key).Append('=').Append(e.Value).Append('\0');block.Append('\0');environment=Marshal.StringToHGlobalUni(block.ToString());
            var startup=new StartupInfoEx{Info=new StartupInfo{Size=Marshal.SizeOf(typeof(StartupInfoEx)),Flags=0x100,Input=nul,Output=write,Error=write},Attributes=attributes};
            Need(CreateProcess(requested.FileName,new StringBuilder(Quote(requested.FileName)+" "+requested.Arguments),IntPtr.Zero,IntPtr.Zero,true,0x08080404,environment,requested.WorkingDirectory,ref startup,out created));started=true;
            Need(AssignProcessToJobObject(job,created.Process));var process=Process.GetProcessById(created.Pid);IntPtr retained=process.Handle;Need(ResumeThread(created.Thread)!=0xffffffff);resumed=true;
            var readerHandle=new SafeFileHandle(read,true);read=IntPtr.Zero;Task.Run(()=>{using(var stream=new FileStream(readerHandle,FileAccess.Read))using(var reader=new StreamReader(stream,new UTF8Encoding(false))){string line;while((line=reader.ReadLine())!=null)Diagnostic(line);}});
            return process;
        }finally{if(started&&!resumed)TerminateProcess(created.Process,4);if(created.Thread!=IntPtr.Zero)CloseHandle(created.Thread);if(created.Process!=IntPtr.Zero)CloseHandle(created.Process);if(read!=IntPtr.Zero)CloseHandle(read);if(write!=IntPtr.Zero)CloseHandle(write);if(nul!=IntPtr.Zero&&nul!=new IntPtr(-1))CloseHandle(nul);if(listReady)DeleteProcThreadAttributeList(attributes);if(attributes!=IntPtr.Zero)Marshal.FreeHGlobal(attributes);if(handles!=IntPtr.Zero)Marshal.FreeHGlobal(handles);if(environment!=IntPtr.Zero)Marshal.FreeHGlobal(environment);}
    }
    static string VerifyBuild(string id){return VerifyBuildReceipt(id,ObjectFile(Path.Combine(Root,"update-state","builds",id+".json")));}
    static string VerifyBuildReceipt(string id,Dictionary<string,object> receipt){
        Need(Hex(id));Need(Text(receipt,"format")=="pet-platform-update-build");byte[] raw=Convert.FromBase64String(Text(receipt,"indexBase64"));Need(Hash(raw)==id);
        var index=Json.Deserialize<List<Dictionary<string,object>>>(new UTF8Encoding(false,true).GetString(raw));Need(index.Count>0&&index.Count<=10000);string versionRoot=Path.Combine(Root,"versions",id);PinDirectory(versionRoot);var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach(var row in index){string relative=Text(row,"path");Need(relative.StartsWith("payload/"));relative=relative.Substring(8);Need(relative.Length>0&&relative.IndexOf(':')<0&&!Path.IsPathRooted(relative));string file=Canonical(Path.Combine(versionRoot,relative));Need(Within(versionRoot,file)&&names.Add(file));PinDirectory(Path.GetDirectoryName(file));
            var h=CreateFile(file,0x80000000,1,IntPtr.Zero,3,0x00200000,IntPtr.Zero);Need(!h.IsInvalid);FileInfo info;Need(GetFileInformationByHandle(h,out info)&&(info.Attributes&0x410)==0&&info.Links==1);var stream=new FileStream(h,FileAccess.Read);Need(stream.Length==Convert.ToInt64(row["bytes"]));using(var sha=SHA256.Create())Need(BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant()==Text(row,"sha256"));stream.Position=0;Pinned.Add(stream);
        }
        CheckInventory(versionRoot,names);string entry=Canonical(Path.Combine(versionRoot,Text(receipt,"entrypoint")));Need(Within(versionRoot,entry)&&names.Contains(entry)&&entry.EndsWith(".exe",StringComparison.OrdinalIgnoreCase));return entry;
    }
    static void CheckInventory(string directory,HashSet<string> expected){PinDirectory(directory);foreach(string file in Directory.GetFileSystemEntries(directory)){var attributes=File.GetAttributes(file);Need((attributes&FileAttributes.ReparsePoint)==0);if((attributes&FileAttributes.Directory)!=0)CheckInventory(file,expected);else Need(expected.Contains(Canonical(file)));}}
    static void Send(object value){lock(OutputLock){if(Service!=null&&!Service.HasExited&&ServicePipe!=null&&ServicePipe.Writer!=null)ServicePipe.Write(Json.Serialize(value));}}
    static void Diagnostic(string line){if(line==null||Runtime==null)return;try{lock(OutputLock){string file=Path.Combine(Runtime,"executor-stderr.log");if(!File.Exists(file)||new System.IO.FileInfo(file).Length<262144)File.AppendAllText(file,line+"\n",new UTF8Encoding(false));}}catch{}}
    static void WriteNew(string file,object value){byte[] bytes=new UTF8Encoding(false).GetBytes(Json.Serialize(value)+"\n");using(var stream=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None)){stream.Write(bytes,0,bytes.Length);stream.Flush(true);}}
    static void ConnectRecovery(string argument){
        var parts=argument.Split(',');Need(parts.Length==3&&System.Text.RegularExpressions.Regex.IsMatch(parts[0],"^PetPlatform-[a-f0-9-]{36}$")&&Hex(parts[1]));int parent;Need(Int32.TryParse(parts[2],out parent)&&parent>0);
        // Feedback is optional: closing the prompt never cancels the updater.
        var pipe=new NamedPipeClientStream(".",parts[0],PipeDirection.Out,PipeOptions.Asynchronous);
        try{pipe.Connect(3000);uint server;Need(GetNamedPipeServerProcessId(pipe.SafePipeHandle,out server)&&server==(uint)parent);RecoveryFeedback=pipe;RecoveryToken=parts[1];}catch{pipe.Dispose();}
    }
    static void StartupResult(string state,string reason){
        Need((state=="ready"&&reason=="")||(state=="failed"&&System.Text.RegularExpressions.Regex.IsMatch(reason,"^update-[a-z-]+$")));
        if(RecoveryResultSent)return;RecoveryResultSent=true;
        if(RecoveryFeedback==null)return;
        try{using(var writer=new StreamWriter(RecoveryFeedback,new UTF8Encoding(false),4096,true)){writer.WriteLine(Json.Serialize(new {token=RecoveryToken,state=state,reason=reason}));writer.Flush();}}catch(IOException){}catch(ObjectDisposedException){}
        finally{RecoveryFeedback.Dispose();RecoveryFeedback=null;RecoveryToken=null;}
    }
    sealed class RecoveryAttempt : IDisposable {
        public bool Busy;public int Count;public string State="idle",Reason;public Action Changed;
        AuthPipe pipe;bool detached;readonly int timeoutMs;
        public RecoveryAttempt(string initial,int timeoutMs=90000){Reason=initial;this.timeoutMs=timeoutMs;}
        void Publish(string state,string reason){if(detached)return;State=state;Reason=reason;Busy=state=="starting";if(Changed!=null)Changed();}
        static async Task<string> ReadResult(StreamReader reader){var value=new StringBuilder();var one=new char[1];while(value.Length<=2048){if(await reader.ReadAsync(one,0,1)==0)return null;if(one[0]=='\n')return value.ToString();value.Append(one[0]);}throw new IOException("oversized startup result");}
        public async Task Retry(){
            if(Busy||detached||State=="ready")return;Busy=true;Count++;Publish("starting","");Process child=null;AuthPipe attempt=null;
            try{
                var boot=ObjectFile(Path.Combine(Root,"update-state","bootstrap.json"));string runner=Path.Combine(Root,"updater","PlatformUpdater.exe");PinProgram(runner,Text(boot,"updaterSha256"));
                attempt=new AuthPipe(false);pipe=attempt;string token;using(var random=RandomNumberGenerator.Create()){byte[] bytes=new byte[32];random.GetBytes(bytes);token=BitConverter.ToString(bytes).Replace("-","").ToLowerInvariant();}
                var connected=Task.Factory.FromAsync(attempt.Server.BeginWaitForConnection,attempt.Server.EndWaitForConnection,null);
                string modes=(SoftwareRendering?" --software-rendering":"")+(CreativeStudio?" --creative-studio":StoryAuthor?" --story-author":StoryLibrary?" --story-library":"");
                // Deliberately outside a parent-owned kill-on-close job.
                child=Process.Start(new ProcessStartInfo(runner,"--headless "+Quote("--recovery-feedback="+attempt.Name+","+token+","+Process.GetCurrentProcess().Id)+modes){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Root});
                var deadline=Stopwatch.StartNew();
                while(!connected.IsCompleted){if(detached)return;if(child.HasExited){Publish("failed","update-start-exited");return;}if(deadline.ElapsedMilliseconds>=timeoutMs){Publish("failed","update-start-timeout");return;}await Task.Delay(100);}
                await connected;uint peer;Need(GetNamedPipeClientProcessId(attempt.Server.SafePipeHandle,out peer)&&peer==(uint)child.Id);
                using(var reader=new StreamReader(attempt.Server,new UTF8Encoding(false,true),false,4096,true)){
                    var read=ReadResult(reader);
                    while(!read.IsCompleted){if(detached)return;if(deadline.ElapsedMilliseconds>=timeoutMs){Publish("failed","update-start-timeout");return;}await Task.Delay(100);}
                    string line=await read;Need(line!=null);var result=Parse(line);Need(result.Count==3&&Text(result,"token")==token);string state=Text(result,"state"),reason=Text(result,"reason");Need(state=="ready"&&reason==""||state=="failed"&&System.Text.RegularExpressions.Regex.IsMatch(reason,"^update-[a-z-]+$"));Publish(state,reason);
                }
            }catch{Publish("failed","update-start-check-failed");}
            finally{if(attempt!=null)attempt.Dispose();if(pipe==attempt)pipe=null;if(child!=null)child.Dispose();}
        }
        public void Dispose(){detached=true;Changed=null;if(pipe!=null){pipe.Dispose();pipe=null;}}
    }
    static int Recovery(bool headless){
        // Recovery never guesses a version or restores profile snapshots. It
        // exposes durable diagnostic codes and retries the same checked entry.
        string status="选择记录无法读取。请保留原件，停止自动运行。",reason="update-recovery-unknown";
        try{var selected=ObjectFile(Path.Combine(Root,"update-state","selection.json"));string id=Text(selected,"buildId");if(Hex(id))status="选择记录指向构建 "+id.Substring(0,12)+"；启动时仍须通过完整提交检查。";}catch{}
        try{var runtime=Path.Combine(Root,"update-state","runtime");string latest=null;DateTime time=DateTime.MinValue;foreach(string directory in Directory.GetDirectories(runtime)){PinDirectory(directory);string file=Path.Combine(directory,"failure.json");if(File.Exists(file)&&File.GetLastWriteTimeUtc(file)>time){latest=file;time=File.GetLastWriteTimeUtc(file);}}if(latest!=null){string code=Text(ObjectFile(latest),"reasonCode");if(System.Text.RegularExpressions.Regex.IsMatch(code,"^update-[a-z-]+$"))reason=code;}}catch{}
        if(headless){Console.Error.WriteLine(reason);return 1;}
        Application.EnableVisualStyles();using(var attempt=new RecoveryAttempt(reason))using(var closeTimer=new System.Windows.Forms.Timer{Interval=900})using(var form=new Form{Text="示例角色桌宠 · 安全恢复",Width=700,Height=460,AutoScaleMode=AutoScaleMode.Dpi,StartPosition=FormStartPosition.CenterScreen,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog}){
            var heading=new Label{Left=28,Top=24,Width=630,Height=38};var text=new Label{Left=28,Top=74,Width=630,Height=106};var code=new Label{Left=28,Top=184,Width=630,Height=32};
            var detail=new Label{Left=28,Top=226,Width=630,Height=58,Text="重试会重新核对身份、租约和持久化依据。\r\n提交状态不明时仍会停止；请保留程序、资料与恢复记录。"};
            var records=new Button{Text="查看恢复记录",Left=28,Top=300,Width=168,Height=42};var close=new Button{Text="关闭提示",Left=326,Top=300,Width=132,Height=42};var retry=new Button{Text="重试安全启动",Left=474,Top=300,Width=178,Height=42};
            var footer=new Label{Left=28,Top=364,Width=630,Height=32,Text="关闭提示只结束此窗口；已开始的安全启动会继续运行。"};
            attempt.Changed=delegate{retry.Enabled=!attempt.Busy&&attempt.State!="ready";retry.Text=attempt.Busy?"正在重试…":"重试安全启动";code.Text="诊断："+(attempt.Reason==""?"无":attempt.Reason)+" · 重试 "+attempt.Count+" 次";
                if(attempt.State=="starting"){heading.Text="正在重试安全启动…";text.Text="正在等待本次平台窗口的就绪结果。\r\n请稍候，无需重复点击。你也可以关闭此提示。";}
                else if(attempt.State=="ready"){heading.Text="平台已就绪";text.Text="已收到本次平台窗口的就绪回执。\r\n此提示将自动关闭；平台会继续运行。";closeTimer.Start();}
                else{heading.Text=attempt.State=="idle"?"安全启动需要检查":"本次重试未能确认就绪";text.Text=attempt.State=="idle"?status:"本次启动尚未通过就绪确认，程序和资料保留。\r\n你可以查看记录、再次重试或关闭提示。";}};
            retry.Click+=async delegate{await attempt.Retry();};close.Click+=delegate{form.Close();};closeTimer.Tick+=delegate{closeTimer.Stop();form.Close();};
            records.Click+=delegate{MessageBox.Show(form,"本次恢复会话\r\n重试次数："+attempt.Count+"\r\n状态："+attempt.State+"\r\n诊断："+(attempt.Reason==""?"无":attempt.Reason)+"\r\n\r\n事务记录目录：\r\n"+Path.Combine(Root,"update-transactions")+"\r\n\r\n历史诊断仅供检查，不作为本次成功依据。","恢复记录");};
            form.FormClosed+=delegate{attempt.Dispose();closeTimer.Stop();};form.Controls.AddRange(new Control[]{heading,text,code,detail,records,close,retry,footer});attempt.Changed();Application.Run(form);
        }return 0;
    }
    static void Initialize(string requested){
        // Public distribution receipts have no install IDs, profile paths,
        // transactions or user encryption context. Bind a NEW root only here.
        Need(!Directory.Exists(Path.Combine(Root,"update-state"))&&!File.Exists(Path.Combine(Root,"update-install.json")));
        var recipe=ObjectFile(Path.Combine(Root,"engine-distribution.json"));Need(recipe.Count==6&&Text(recipe,"format")=="pet-platform-engine-distribution"&&Text(recipe,"platform")=="win32-x64"&&Convert.ToInt32(recipe["schemaVersion"])==1);
        var receipt=(Dictionary<string,object>)recipe["build"];Need(receipt.Count==3&&!receipt.ContainsKey("format")&&!receipt.ContainsKey("schemaVersion"));receipt.Add("format","pet-platform-update-build");receipt.Add("schemaVersion",1);
        var source=(Dictionary<string,object>)receipt["source"];Need(source.Count==8&&!source.ContainsKey("format")&&!source.ContainsKey("schemaVersion"));source.Add("format","pet-platform-update-source");source.Add("schemaVersion",1);string id=Text(source,"buildId");
        Need(Hash(Read(Path.Combine(Root,"PlatformLauncher.exe")))==Text(recipe,"launcherSha256")&&Hash(Read(Path.Combine(Root,"updater","PlatformUpdater.exe")))==Text(recipe,"updaterSha256"));
        VerifyBuildReceipt(id,receipt);string profile=Canonical(requested);Need(!Within(Root,profile)&&!Within(profile,Root)&&!String.Equals(Root,profile,StringComparison.OrdinalIgnoreCase));
        Need(new DriveInfo(Path.GetPathRoot(Root)).DriveFormat=="NTFS"&&new DriveInfo(Path.GetPathRoot(profile)).DriveFormat=="NTFS");
        if(Directory.Exists(profile)){PinDirectory(profile);Need(Directory.GetFileSystemEntries(profile).Length==0);}else{PinDirectory(Path.GetDirectoryName(profile));Directory.CreateDirectory(profile);PinDirectory(profile);}
        string state=Path.Combine(Root,"update-state");Directory.CreateDirectory(Path.Combine(state,"builds"));string installId=Guid.NewGuid().ToString();
        WriteNew(Path.Combine(state,"builds",id+".json"),receipt);
        var selection=new Dictionary<string,object>{{"format","pet-platform-update-selection"},{"schemaVersion",1},{"installId",installId},{"generation",0},{"buildId",id},{"previousBuildId",null},{"transactionId",null}};
        selection.Add("checksum",Hash(new UTF8Encoding(false).GetBytes(Json.Serialize(selection))));WriteNew(Path.Combine(state,"selection.json"),selection);
        WriteNew(Path.Combine(Root,"update-install.json"),new {format="pet-platform-update-install",schemaVersion=1,installId=installId,profileRootHash=Hash(Encoding.UTF8.GetBytes(profile.ToLowerInvariant()))});
        WriteNew(Path.Combine(state,"bootstrap.json"),new {format="pet-platform-update-bootstrap",schemaVersion=1,installId=installId,profileRoot=profile,sourceBuildId=id,launcherSha256=Text(recipe,"launcherSha256"),updaterSha256=Text(recipe,"updaterSha256")});
    }
    static void ReplaceSelection(Dictionary<string,object> request){
        string file=Path.Combine(Root,"update-state","selection.json");byte[] before=Read(file);Need(Hash(before)==Text(request,"expectedSha256"));byte[] bytes=Convert.FromBase64String(Text(request,"bytesBase64"));var v=Parse(new UTF8Encoding(false,true).GetString(bytes));Need(Text(v,"format")=="pet-platform-update-selection");
        string temporary=file+".tmp-"+Guid.NewGuid().ToString(),backup=Path.Combine(Root,"update-state","selection.prev."+Guid.NewGuid().ToString()+".json");
        using(var f=new FileStream(backup,FileMode.CreateNew,FileAccess.Write,FileShare.None)){f.Write(before,0,before.Length);f.Flush(true);}
        using(var f=new FileStream(temporary,FileMode.CreateNew,FileAccess.Write,FileShare.None)){f.Write(bytes,0,bytes.Length);f.Flush(true);}
        File.Replace(temporary,file,null);Need(Hash(Read(file))==Hash(bytes));
    }
    static bool CreativeStudio=false, StoryAuthor=false, StoryLibrary=false;
    static object Command(Dictionary<string,object> request){
        string command=Text(request,"command");
        if(command=="startup-result"){StartupResult(Text(request,"state"),Text(request,"reason"));return new {ok=true};}
        if(command=="replace-selection"){ReplaceSelection(request);return new {ok=true};}
        int id=Convert.ToInt32(request["childId"]);
        if(command=="spawn"){
            string buildId=Text(request,"buildId"),exe=VerifyBuild(buildId),purpose=Text(request,"purpose");Need(purpose=="host"||purpose=="health");var args=(IEnumerable)request["args"];var joined=new List<string>();foreach(object item in args)joined.Add(Quote((string)item));
            if(purpose=="host"){if(CreativeStudio)joined.Add(Quote("--creative-studio"));else if(StoryAuthor)joined.Add(Quote("--story-author"));else if(StoryLibrary)joined.Add(Quote("--story-library"));}
            if(SoftwareRendering&&purpose=="host")joined.Add(Quote("--software-rendering"));
            var pipe=new AuthPipe();joined.Add(Quote(pipe.Argument));
            if(Probe!=null&&purpose=="host"){int render=Convert.ToInt32(Probe["renderPort"]),inspect=Convert.ToInt32(Probe["inspectPort"]);Need(render>=1024&&render<=65535&&inspect>=1024&&inspect<=65535&&render!=inspect);joined.Add(Quote("--remote-debugging-port="+render));joined.Add(Quote("--inspect=127.0.0.1:"+inspect));}
            var info=new ProcessStartInfo(exe,String.Join(" ",joined)){UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=new UTF8Encoding(false),StandardErrorEncoding=new UTF8Encoding(false),WorkingDirectory=Path.GetDirectoryName(exe)};
            info.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");info.EnvironmentVariables.Remove("ELECTRON_NO_ASAR");
            IntPtr job=Job();var p=StartManaged(info,job);
            var child=new Child{Process=p,Job=job,Pipe=pipe};Children.Add(id,child);
            try{pipe.Connect(p.Id);}catch{TerminateJobObject(job,4);throw;}
            var pipeRead=Task.Run(()=>{try{string line;while((line=pipe.Reader.ReadLine())!=null)Send(new {@event="output",childId=id,line=line});}catch(IOException){} });
            Task.Run(()=>{p.WaitForExit();pipeRead.Wait(2000);Accounting accounting;for(int i=0;i<200;i++){Need(QueryInformationJobObject(job,1,out accounting,Marshal.SizeOf(typeof(Accounting)),IntPtr.Zero));if(accounting.ActiveProcesses==0){Send(new { @event="exit",childId=id,code=p.ExitCode,treeExited=true});return;}Thread.Sleep(50);}Send(new {@event="exit",childId=id,code=p.ExitCode,treeExited=false});});
            return new {ok=true,pid=p.Id};
        }
        Need(Children.ContainsKey(id));var c=Children[id];
        if(command=="send"){c.Pipe.Write(Text(request,"line"));return new {ok=true};}
        if(command=="stop-owned"){Need(TerminateJobObject(c.Job,4));return new {ok=true};}
        throw new Exception("未知更新命令");
    }
    [STAThread] static int Main(string[] args){
        Mutex mutex=null;bool held=false;
        try{
            bool probe=false,headless=false,recovery=false;string initialize=null,feedback=null;foreach(string arg in args){if(arg=="--creative-studio"&&!CreativeStudio)CreativeStudio=true;else if(arg=="--story-author"&&!StoryAuthor)StoryAuthor=true;else if(arg=="--story-library"&&!StoryLibrary)StoryLibrary=true;else if(arg=="--probe"&&!probe)probe=true;else if(arg=="--headless"&&!headless)headless=true;else if(arg=="--software-rendering"&&!SoftwareRendering)SoftwareRendering=true;else if(arg=="--recovery"&&!recovery)recovery=true;else if(arg.StartsWith("--initialize-profile=")&&initialize==null)initialize=arg.Substring(21);else if(arg.StartsWith("--recovery-feedback=")&&feedback==null)feedback=arg.Substring(20);else Need(false);}Need((CreativeStudio?1:0)+(StoryAuthor?1:0)+(StoryLibrary?1:0)<=1);bool updater=String.Equals(Path.GetFileName(System.Reflection.Assembly.GetExecutingAssembly().Location),"PlatformUpdater.exe",StringComparison.OrdinalIgnoreCase);
            if(feedback!=null){Need(updater&&!recovery&&!probe&&initialize==null&&headless);ConnectRecovery(feedback);}
            Root=Canonical(updater?Path.Combine(AppDomain.CurrentDomain.BaseDirectory,".."):AppDomain.CurrentDomain.BaseDirectory);PinDirectory(Root);
            if(recovery){Need(!updater&&!probe&&initialize==null);return Recovery(headless);}
            if(initialize!=null){Need(!updater&&!probe);mutex=new Mutex(false,"Global\\PetPlatformInstall_"+Hash(Encoding.UTF8.GetBytes(Root.ToUpperInvariant())));try{held=mutex.WaitOne(0);}catch(AbandonedMutexException){held=true;throw;}Need(held);Initialize(initialize);return 0;}
            if(!updater){var initial=ObjectFile(Path.Combine(Root,"update-state","bootstrap.json"));string runner=Path.Combine(Root,"updater","PlatformUpdater.exe");PinProgram(runner,Text(initial,"updaterSha256"));var forwarded=new List<string>();foreach(string arg in args)forwarded.Add(Quote(arg));using(var p=Process.Start(new ProcessStartInfo(runner,String.Join(" ",forwarded)){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Root})){p.WaitForExit();return p.ExitCode;}}
            if(probe){Probe=ObjectFile(Path.Combine(Root,"update-state","probe-request.json"));Need(Text(Probe,"format")=="pet-platform-update-probe"&&(Probe.Count==4||Probe.Count==5&&Probe.ContainsKey("supervisorPort"))&&Convert.ToInt32(Probe["schemaVersion"])==1);}
            mutex=new Mutex(false,"Global\\PetPlatformInstall_"+Hash(Encoding.UTF8.GetBytes(Root.ToUpperInvariant())));try{held=mutex.WaitOne(0);}catch(AbandonedMutexException){held=true;throw new Exception("启动器曾异常退出，请保留事务记录并检查恢复状态。");}
            if(!held){
                if(feedback!=null){StartupResult("failed","update-already-running");return 1;}
                // The running Electron host owns the profile. A short-lived
                // activation-only entry may forward its intent, never write it.
                var activeBoot=ObjectFile(Path.Combine(Root,"update-state","bootstrap.json"));PinProgram(Path.Combine(Root,"PlatformLauncher.exe"),Text(activeBoot,"launcherSha256"));PinProgram(Path.Combine(Root,"updater","PlatformUpdater.exe"),Text(activeBoot,"updaterSha256"));
                var active=ObjectFile(Path.Combine(Root,"update-state","selection.json"));string activeExe=VerifyBuild(Text(active,"buildId"));string activeProfile=Canonical(Text(activeBoot,"profileRoot"));
                string mode=CreativeStudio?" --creative-studio":StoryAuthor?" --story-author":StoryLibrary?" --story-library":"";
                for(int attempt=0;attempt<20;attempt++){
                    var activation=new ProcessStartInfo(activeExe,"--activate-existing "+Quote("--profile-root="+activeProfile)+mode){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Path.GetDirectoryName(activeExe)};activation.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");activation.EnvironmentVariables.Remove("ELECTRON_NO_ASAR");
                    using(var process=Process.Start(activation)){if(process.WaitForExit(5000)&&process.ExitCode==0)return 0;}
                    Thread.Sleep(250);
                }
                throw new Exception("现有平台尚未就绪，请稍后重试打开。");
            }
            var boot=ObjectFile(Path.Combine(Root,"update-state","bootstrap.json"));Need(Text(boot,"format")=="pet-platform-update-bootstrap");PinProgram(Path.Combine(Root,"PlatformLauncher.exe"),Text(boot,"launcherSha256"));PinProgram(Path.Combine(Root,"updater","PlatformUpdater.exe"),Text(boot,"updaterSha256"));
            string profile=Canonical(Text(boot,"profileRoot"));Need(!Within(Root,profile)&&!Within(profile,Root)&&!String.Equals(profile,Root,StringComparison.OrdinalIgnoreCase));Directory.CreateDirectory(profile);PinDirectory(profile);
            var marker=ObjectFile(Path.Combine(Root,"update-install.json"));Need(Text(marker,"installId")==Text(boot,"installId")&&Text(marker,"profileRootHash")==Hash(Encoding.UTF8.GetBytes(profile.ToLowerInvariant())));
            string source=VerifyBuild(Text(boot,"sourceBuildId")),runtime=Path.Combine(Root,"update-state","runtime",Guid.NewGuid().ToString());Directory.CreateDirectory(runtime);Runtime=runtime;
            ServicePipe=new AuthPipe();var info=new ProcessStartInfo(source,"--engine-update-supervisor "+Quote("--profile-root="+runtime)+" "+Quote(ServicePipe.Argument)){UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=new UTF8Encoding(false),StandardErrorEncoding=new UTF8Encoding(false),WorkingDirectory=Path.GetDirectoryName(source)};
            if(Probe!=null&&Probe.ContainsKey("supervisorPort")){int port=Convert.ToInt32(Probe["supervisorPort"]);Need(port>=1024&&port<=65535&&port!=Convert.ToInt32(Probe["renderPort"])&&port!=Convert.ToInt32(Probe["inspectPort"]));info.Arguments+=" "+Quote("--inspect=127.0.0.1:"+port);}
            info.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");info.EnvironmentVariables.Remove("ELECTRON_NO_ASAR");IntPtr serviceJob=Job();Service=StartManaged(info,serviceJob);ServicePipe.Connect(Service.Id);Send(new {@event="bootstrap",installRoot=Root,profileRoot=profile,runtimeRoot=runtime,recovering=RecoveryFeedback!=null});
            while(true){string line;try{line=ServicePipe.Reader.ReadLine();}catch(IOException){break;}if(line==null)break;Dictionary<string,object> request;try{request=Parse(line);if(!request.ContainsKey("command"))continue;}catch{continue;}object result=null;string error=null;try{result=Command(request);}catch{error="稳定启动器操作未完成；原程序、资料和事务依据保留。";}Send(new {@event="reply",id=request["id"],result=result,error=error});}
            Service.WaitForExit();return Service.ExitCode;
        }catch(Exception error){StartupResult("failed","update-start-check-failed");if(Array.IndexOf(args,"--headless")<0)System.Windows.Forms.MessageBox.Show(error.Message,"示例角色桌宠 · 安全启动",System.Windows.Forms.MessageBoxButtons.OK,System.Windows.Forms.MessageBoxIcon.Information);return 1;}
        finally{if(RecoveryFeedback!=null)RecoveryFeedback.Dispose();for(int i=Jobs.Count-1;i>=0;i--)CloseHandle(Jobs[i]);for(int i=Pinned.Count-1;i>=0;i--)try{Pinned[i].Dispose();}catch{}if(held&&mutex!=null)mutex.ReleaseMutex();if(mutex!=null)mutex.Dispose();}
    }
}
