import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
if(process.platform==='win32') {
  const home=resolve('.qa/dotnet-home');mkdirSync(home,{recursive:true});
  const intermediate=resolve('.qa/dotnet-obj')+'/';
  const r=spawnSync('dotnet',['build','runtime/windows/UahJob.csproj','--configuration','Release','--output','dist/native','--configfile','runtime/windows/NuGet.Config','--verbosity','quiet','--disable-build-servers','-p:UseSharedCompilation=false','-nodeReuse:false',`-p:BaseIntermediateOutputPath=${intermediate}`,`-p:MSBuildProjectExtensionsPath=${intermediate}`],{env:{...process.env,DOTNET_CLI_HOME:home,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_SKIP_FIRST_TIME_EXPERIENCE:'1',DOTNET_NOLOGO:'1'},encoding:'utf8',windowsHide:true,timeout:120_000});
  if(r.status!==0){process.stderr.write(r.stderr||r.stdout||'Installed .NET 9 SDK required for Windows containment host');process.exit(1);}
  console.log('Windows containment host built locally (offline package sources).');
}
