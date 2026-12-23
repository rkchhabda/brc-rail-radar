; BRC Rail Radar - Windows installer (Inno Setup 6). Built by .github/workflows/windows-installer.yml:
;   ISCC /DAppVersion=2.0.N /DSrc=<folder with BRCRailRadar.exe and app.ico> installer\BRCRailRadar.iss
; Installs for the current Windows user only: no administrator rights needed.

#ifndef AppVersion
  #define AppVersion "2.0.0"
#endif
#ifndef Src
  #define Src "..\dist"
#endif

[Setup]
AppId={{923D8819-3CD2-4DF6-B380-C12EA4B2F952}
AppName=BRC Rail Radar
AppVersion={#AppVersion}
AppVerName=BRC Rail Radar {#AppVersion}
AppPublisher=BRC Rail Radar (unofficial)
AppComments=Vadodara Division train punctuality monitor. Unofficial - not for train control.
DefaultDirName={localappdata}\Programs\BRC Rail Radar
DefaultGroupName=BRC Rail Radar
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64ModeOnly=x64compatible
OutputBaseFilename=BRCRailRadar-Setup
SetupIconFile={#Src}\app.ico
UninstallDisplayIcon={app}\BRCRailRadar.exe
UninstallDisplayName=BRC Rail Radar
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no

[Tasks]
Name: "desktopicon"; Description: "Create a desktop icon"; GroupDescription: "Shortcuts:"
Name: "screensaver"; Description: "Use BRC Rail Radar as the Windows screen saver (live train map when the PC is idle)"; GroupDescription: "Screen saver:"; Flags: unchecked
Name: "screensaver\m5"; Description: "Start after 5 minutes"; Flags: exclusive
Name: "screensaver\m10"; Description: "Start after 10 minutes"; Flags: exclusive unchecked
Name: "screensaver\m15"; Description: "Start after 15 minutes"; Flags: exclusive unchecked
Name: "wallstart"; Description: "Open the wall display (full screen) when Windows starts - for a wall-display PC"; GroupDescription: "Wall display:"; Flags: unchecked

[Files]
Source: "{#Src}\BRCRailRadar.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\BRC Rail Radar"; Filename: "{app}\BRCRailRadar.exe"; Parameters: "--open"; Comment: "Live train map and Supervisor"
Name: "{group}\BRC Rail Radar - Four boards"; Filename: "{app}\BRCRailRadar.exe"; Parameters: "--boards"; Comment: "Four control boards, full screen"
Name: "{group}\BRC Rail Radar - Wall display"; Filename: "{app}\BRCRailRadar.exe"; Parameters: "--wall"; Comment: "Full screen; Alt+F4 to close"
Name: "{group}\BRC Rail Radar - Settings and screen saver"; Filename: "{app}\BRCRailRadar.exe"; Comment: "Launcher menu"
Name: "{group}\Uninstall BRC Rail Radar"; Filename: "{uninstallexe}"
Name: "{userdesktop}\BRC Rail Radar"; Filename: "{app}\BRCRailRadar.exe"; Parameters: "--open"; Tasks: desktopicon
Name: "{userstartup}\BRC Rail Radar - Wall display"; Filename: "{app}\BRCRailRadar.exe"; Parameters: "--wall"; Tasks: wallstart

[Run]
; An already installed screen saver gets the new version; then the one chosen now, if any.
Filename: "{app}\BRCRailRadar.exe"; Parameters: "--refresh-screensaver"; Flags: runhidden waituntilterminated
Filename: "{app}\BRCRailRadar.exe"; Parameters: "--install-screensaver --minutes 5"; Tasks: screensaver\m5; Flags: runhidden waituntilterminated; StatusMsg: "Setting the screen saver..."
Filename: "{app}\BRCRailRadar.exe"; Parameters: "--install-screensaver --minutes 10"; Tasks: screensaver\m10; Flags: runhidden waituntilterminated; StatusMsg: "Setting the screen saver..."
Filename: "{app}\BRCRailRadar.exe"; Parameters: "--install-screensaver --minutes 15"; Tasks: screensaver\m15; Flags: runhidden waituntilterminated; StatusMsg: "Setting the screen saver..."
Filename: "{app}\BRCRailRadar.exe"; Parameters: "--open"; Description: "Open BRC Rail Radar now"; Flags: postinstall nowait skipifsilent

[UninstallRun]
; Puts back the screen saver this PC had before.
Filename: "{app}\BRCRailRadar.exe"; Parameters: "--remove-screensaver"; Flags: runhidden waituntilterminated; RunOnceId: "RemoveSaver"

[Messages]
WelcomeLabel2=This installs [name/ver] for your Windows user (no administrator rights needed).%n%nThe live map, four control boards, Supervisor, NLT and EA/TR are the same as on the website; live NTES delays need an internet connection.%n%nUnofficial - not for train control.
