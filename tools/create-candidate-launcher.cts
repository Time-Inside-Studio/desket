// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path');
function create(folder,{softwareRendering=false}={}){
  const root=path.resolve(folder);
  const app=fs.existsSync(path.join(root,'Desket-win32-x64','Desket.exe'))
    ? ['Desket-win32-x64','Desket.exe']
    : ['ExampleCharacterPet-win32-x64','ExampleCharacterPet.exe'];
  const exe=path.join(root,...app);
  if(!fs.statSync(exe).isFile())throw Error('候选 EXE 不存在');
  const executable=app.join('\\');
  const file=path.join(root,softwareRendering?'启动显示兼容模式.cmd':'启动精简宿主体验.cmd');
  const lines=['@echo off','setlocal','set "APPDATA=%~dp0local-profile\\appdata"','set "LOCALAPPDATA=%~dp0local-profile\\localappdata"','set "TEMP=%~dp0local-profile\\temp"','set "TMP=%TEMP%"','set "ELECTRON_RUN_AS_NODE="','set "ELECTRON_NO_ASAR="','if not exist "%APPDATA%" mkdir "%APPDATA%"','if not exist "%LOCALAPPDATA%" mkdir "%LOCALAPPDATA%"','if not exist "%TEMP%" mkdir "%TEMP%"',`"%~dp0${executable}" "--profile-root=%~dp0local-profile"`,'endlocal',''];
  if(softwareRendering)lines[lines.length-3]+=' "--software-rendering"';
  fs.writeFileSync(file,lines.join('\r\n'),{encoding:'utf8',flag:'wx'});return file;
}
if(require.main===module)console.log(create(process.argv[2]));
module.exports={create};
