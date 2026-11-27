using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.ComponentModel;
using System.Threading;
public static class UahJob {
  [StructLayout(LayoutKind.Sequential)] struct Security { public int length; public IntPtr descriptor; public int inherit; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct Startup {
    public int cb; public string reserved, desktop, title; public int x,y,xSize,ySize,xChars,yChars,fill,flags;
    public short show, reserved2; public IntPtr bytes, input, output, error;
  }
  [StructLayout(LayoutKind.Sequential)] struct Info { public IntPtr process,thread; public uint pid,tid; }
  [StructLayout(LayoutKind.Sequential)] struct BasicLimits { public long processTime,jobTime; public uint flags; public UIntPtr min,max; public uint active; public UIntPtr affinity; public uint priority,scheduling; }
  [StructLayout(LayoutKind.Sequential)] struct IoCounters { public ulong a,b,c,d,e,f; }
  [StructLayout(LayoutKind.Sequential)] struct Extended { public BasicLimits basic; public IoCounters io; public UIntPtr processMemory,jobMemory,peakProcess,peakJob; }
  [StructLayout(LayoutKind.Sequential)] struct Accounting { public long a,b,c,d; public uint faults,total,active,terminated; }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr sa,string name);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int type,ref Extended data,int length);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int type,out Accounting data,int length,IntPtr returned);
  [DllImport("kernel32.dll", SetLastError=true, EntryPoint="QueryInformationJobObject")] static extern bool QueryExtendedJob(IntPtr job,int type,out Extended data,int length,IntPtr returned);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateJobObject(IntPtr job,uint code);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateProcess(IntPtr process,uint code);
  [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle,uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateFile(string name,uint access,uint share,ref Security sa,uint create,uint flags,IntPtr template);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string app,StringBuilder command,IntPtr processSecurity,IntPtr threadSecurity,bool inherit,uint flags,IntPtr env,string cwd,ref Startup startup,out Info info);
  public sealed class Result { public string token {get;set;} public uint pid {get;set;} public int exitCode {get;set;} public string reason {get;set;} public bool allExited {get;set;} public uint remaining {get;set;} public string error {get;set;} public double? cpuMs {get;set;} public ulong? peakJobCommittedBytes {get;set;} public long? wallMs {get;set;} public uint? totalProcesses {get;set;} }
  static string Quote(string value) {
    var s=new StringBuilder("\""); int slashes=0;
    foreach(char c in value) { if(c=='\\'){slashes++;continue;} if(c=='\"'){s.Append('\\',slashes*2+1);s.Append(c);}else{s.Append('\\',slashes);s.Append(c);}slashes=0; }
    return s.Append('\\',slashes*2).Append('"').ToString();
  }
  static void Check(bool ok) { if(!ok)throw new Win32Exception(Marshal.GetLastWin32Error()); }
  public static Result Run(string executable,string[] args,string cwd,string dir,int ownerPid,long ownerStartMs,int timeout,int limit,string token) {
    var result=new Result{token=token,exitCode=-1,reason="host_error",allExited=false};
    IntPtr job=IntPtr.Zero, input=IntPtr.Zero, output=IntPtr.Zero, error=IntPtr.Zero; Info child=new Info();
    Process owner=null;
    try {
      owner=Process.GetProcessById(ownerPid);
      long started=new DateTimeOffset(owner.StartTime.ToUniversalTime()).ToUnixTimeMilliseconds();
      if(Math.Abs(started-ownerStartMs)>5000)throw new Exception("owner process identity mismatch");
      var ownerHandle=owner.Handle; // retained handle remains bound to this process instance
      if(File.Exists(Path.Combine(dir,"cancel"))){result.reason="cancelled";result.allExited=true;return result;}
      job=CreateJobObject(IntPtr.Zero,null);Check(job!=IntPtr.Zero);
      var limits=new Extended();limits.basic.flags=0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE; breakaway disabled
      Check(SetInformationJobObject(job,9,ref limits,Marshal.SizeOf<Extended>()));
      var sa=new Security{length=Marshal.SizeOf<Security>(),inherit=1};
      input=CreateFile(Path.Combine(dir,"stdin.txt"),0x80000000,1,ref sa,3,0,IntPtr.Zero);
      output=CreateFile(Path.Combine(dir,"stdout.txt"),0x40000000,3,ref sa,2,0,IntPtr.Zero);
      error=CreateFile(Path.Combine(dir,"stderr.txt"),0x40000000,3,ref sa,2,0,IntPtr.Zero);
      Check(input!=new IntPtr(-1)&&output!=new IntPtr(-1)&&error!=new IntPtr(-1));
      var startup=new Startup{cb=Marshal.SizeOf<Startup>(),flags=0x100,input=input,output=output,error=error};
      var command=new StringBuilder(Quote(executable));foreach(var arg in args)command.Append(' ').Append(Quote(arg));
      Check(CreateProcess(executable,command,IntPtr.Zero,IntPtr.Zero,true,0x08000004,IntPtr.Zero,cwd,ref startup,out child));
      // Never allow the target to execute before containment is established.
      Check(AssignProcessToJobObject(job,child.process));
      result.pid=child.pid;
      File.WriteAllText(Path.Combine(dir,"started.txt"),token+"\n"+child.pid);
      Check(ResumeThread(child.thread)!=0xffffffff);
      var watch=Stopwatch.StartNew();
      while(true) {
        if(WaitForSingleObject(ownerHandle,0)==0){result.reason="owner_exit";break;}
        if(File.Exists(Path.Combine(dir,"cancel"))){result.reason="cancelled";break;}
        if(watch.ElapsedMilliseconds>=timeout){result.reason="timeout";break;}
        if(new FileInfo(Path.Combine(dir,"stdout.txt")).Length+new FileInfo(Path.Combine(dir,"stderr.txt")).Length>limit){result.reason="output_limit";break;}
        if(WaitForSingleObject(child.process,25)==0){result.reason="exit";break;}
      }
      uint exitCode;GetExitCodeProcess(child.process,out exitCode);result.exitCode=exitCode==259?-1:unchecked((int)exitCode);
      if(result.reason=="exit"&&new FileInfo(Path.Combine(dir,"stdout.txt")).Length+new FileInfo(Path.Combine(dir,"stderr.txt")).Length>limit)result.reason="output_limit";
      Check(TerminateJobObject(job,1)); // includes descendants surviving a normal root exit
      for(int i=0;i<200;i++){Accounting accounting;Check(QueryInformationJobObject(job,1,out accounting,Marshal.SizeOf<Accounting>(),IntPtr.Zero));result.remaining=accounting.active;if(accounting.active==0){result.allExited=true;break;}Thread.Sleep(25);}
      result.wallMs=watch.ElapsedMilliseconds;
      Accounting totals;if(QueryInformationJobObject(job,1,out totals,Marshal.SizeOf<Accounting>(),IntPtr.Zero)){result.cpuMs=(totals.a+totals.b)/10000.0;result.totalProcesses=totals.total;}
      Extended peak;if(QueryExtendedJob(job,9,out peak,Marshal.SizeOf<Extended>(),IntPtr.Zero))result.peakJobCommittedBytes=peak.peakJob.ToUInt64();
    } catch(Exception ex){result.error=ex.GetType().Name+": "+ex.Message;if(child.process==IntPtr.Zero)result.allExited=true;}
    finally {
      if(child.process!=IntPtr.Zero&&!result.allExited)TerminateProcess(child.process,1); // suspended/failed assignment also cannot escape
      if(job!=IntPtr.Zero)CloseHandle(job);
      foreach(var handle in new[]{child.thread,child.process,input,output,error})if(handle!=IntPtr.Zero&&handle!=new IntPtr(-1))CloseHandle(handle);
      if(owner!=null)owner.Dispose();
    }
    return result;
  }
}
public static class Program {
  public static int Main(string[] args) {
    using var json=System.Text.Json.JsonDocument.Parse(File.ReadAllText(args[0]));
    var c=json.RootElement;
    var argv=new System.Collections.Generic.List<string>();
    foreach(var item in c.GetProperty("args").EnumerateArray())argv.Add(item.GetString());
    string dir=c.GetProperty("directory").GetString();
    var result=UahJob.Run(c.GetProperty("executable").GetString(),argv.ToArray(),c.GetProperty("cwd").GetString(),dir,c.GetProperty("ownerPid").GetInt32(),c.GetProperty("ownerStartMs").GetInt64(),c.GetProperty("timeoutMs").GetInt32(),c.GetProperty("maxBytes").GetInt32(),c.GetProperty("token").GetString());
    string temp=Path.Combine(dir,"result.pending");
    File.WriteAllText(temp,System.Text.Json.JsonSerializer.Serialize(result));
    File.Move(temp,Path.Combine(dir,"result.json"),true);
    return result.allExited?0:2;
  }
}
