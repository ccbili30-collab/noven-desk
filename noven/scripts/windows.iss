[Setup]
AppId=studio.noven.desktop
AppName=Noven
AppVersion={#AppVersion}
DefaultDirName={localappdata}\Programs\Noven
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\release
OutputBaseFilename=Noven-Setup-win-x64
Compression=lzma2
SolidCompression=yes
UninstallDisplayIcon={app}\Noven.exe

[Files]
Source: "..\release\Noven\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Noven"; Filename: "{app}\Noven.exe"
