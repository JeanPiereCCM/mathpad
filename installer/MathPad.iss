; Instalador de MathPad (Inno Setup 6). Compilar con installer\build.ps1
#define AppName "MathPad"
#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\dist-installer"
#endif

[Setup]
AppId={{6F1E2B8A-3C47-4D5E-9B0A-7A1D2C3E4F50}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=MathPad
AppPublisherURL=https://github.com/JeanPiereCCM/mathpad
AppSupportURL=https://github.com/JeanPiereCCM/mathpad/issues
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
UninstallDisplayIcon={app}\MathPad.exe
SetupIconFile=..\app\wwwroot\icon.ico
LicenseFile=..\LICENSE
OutputDir=..\installer\out
OutputBaseFilename=MathPad-{#AppVersion}-setup
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
WizardStyle=modern
ChangesAssociations=yes

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "desktopicon"; Description: "Crear un acceso directo en el escritorio"; GroupDescription: "Accesos directos:"
Name: "assoc"; Description: "Asociar los archivos .mpad con MathPad"; GroupDescription: "Archivos:"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\MathPad"; Filename: "{app}\MathPad.exe"
Name: "{group}\Desinstalar MathPad"; Filename: "{uninstallexe}"
Name: "{autodesktop}\MathPad"; Filename: "{app}\MathPad.exe"; Tasks: desktopicon

[Registry]
Root: HKA; Subkey: "Software\Classes\.mpad"; ValueType: string; ValueData: "MathPad.Hoja"; Flags: uninsdeletevalue; Tasks: assoc
Root: HKA; Subkey: "Software\Classes\MathPad.Hoja"; ValueType: string; ValueData: "Hoja de MathPad"; Flags: uninsdeletekey; Tasks: assoc
Root: HKA; Subkey: "Software\Classes\MathPad.Hoja\DefaultIcon"; ValueType: string; ValueData: "{app}\MathPad.exe,0"; Tasks: assoc
Root: HKA; Subkey: "Software\Classes\MathPad.Hoja\shell\open\command"; ValueType: string; ValueData: """{app}\MathPad.exe"" ""%1"""; Tasks: assoc

[Run]
Filename: "{app}\MathPad.exe"; Description: "Abrir MathPad"; Flags: nowait postinstall skipifsilent
