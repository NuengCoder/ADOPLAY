; ADOPLAY Windows 安装包（Inno Setup 6）
; 由 scripts/release.ts 调用：
;   ISCC.exe /DMyAppVersion=<version> installer.iss
; 前置产物：release\win-unpacked\（electron-builder --win --dir）

#ifndef MyAppVersion
  #define MyAppVersion "0.1.0"
#endif

#ifndef WinUnpackedDir
  #define WinUnpackedDir "release\win-unpacked"
#endif

#define MyAppName "ADOPLAY"
#define MyAppPublisher "NuengCoder"
#define MyAppExeName "ADOPLAY.exe"
#define MyAppIcon "assets\app.ico"

[Setup]
; AppId 固定不变，升级安装时才会识别为同一个应用。
AppId={{9C3F1E7A-5B2D-4C8E-9F61-2A7B4D8C0E53}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
OutputDir=release
OutputBaseFilename=ADOPLAY-{#MyAppVersion}-setup
SetupIconFile={#MyAppIcon}
UninstallDisplayIcon={app}\{#MyAppExeName}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
; 默认按当前用户安装（无需管理员），用户也可以选择为所有用户安装。
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog

[Languages]
Name: "chinesesimplified"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "lao"; MessagesFile: "installer\Lao.isl"
Name: "vietnamese"; MessagesFile: "installer\Vietnamese.isl"
Name: "thai"; MessagesFile: "compiler:Languages\Thai.isl"

[CustomMessages]
chinesesimplified.CreateDesktopIcon=创建桌面快捷方式
chinesesimplified.AdditionalIcons=附加任务：
english.CreateDesktopIcon=Create a desktop shortcut
english.AdditionalIcons=Additional tasks:
lao.CreateDesktopIcon=ສ້າງທາງລັດເທິງໜ້າຈໍ
lao.AdditionalIcons=ວຽກເພີ່ມເຕີມ:
lao.NameAndVersion=%1 ເວີຊັນ %2
lao.CreateQuickLaunchIcon=ສ້າງທາງລັດ Quick Launch
lao.ProgramOnTheWeb=ເວັບໄຊຂອງ %1
lao.UninstallProgram=ຖອນການຕິດຕັ້ງ %1
lao.LaunchProgram=ເປີດ %1
lao.AssocFileExtension=ເຊື່ອມໂຍງ %1 ກັບນາມສະກຸນໄຟລ໌ %2
lao.AssocingFileExtension=ກຳລັງເຊື່ອມໂຍງ %1 ກັບນາມສະກຸນໄຟລ໌ %2...
lao.AutoStartProgramGroupDescription=ເລີ່ມຕົ້ນ
lao.AutoStartProgram=ເລີ່ມ %1 ອັດຕະໂນມັດ
lao.AddonHostProgramNotFound=%1 ບໍ່ພົບໃນໂຟນເດີທີ່ທ່ານເລືອກ.
vietnamese.CreateDesktopIcon=Tạo lối tắt trên màn hình
vietnamese.AdditionalIcons=Tác vụ bổ sung:
vietnamese.NameAndVersion=%1 phiên bản %2
vietnamese.CreateQuickLaunchIcon=Tạo lối tắt Quick Launch
vietnamese.ProgramOnTheWeb=Trang web của %1
vietnamese.UninstallProgram=Gỡ cài đặt %1
vietnamese.LaunchProgram=Mở %1
vietnamese.AssocFileExtension=Liên kết %1 với phần mở rộng tệp %2
vietnamese.AssocingFileExtension=Đang liên kết %1 với phần mở rộng tệp %2...
vietnamese.AutoStartProgramGroupDescription=Khởi động
vietnamese.AutoStartProgram=Tự động khởi động %1
vietnamese.AddonHostProgramNotFound=Không tìm thấy %1 trong thư mục bạn đã chọn.
thai.CreateDesktopIcon=สร้างทางลัดบนเดสก์ท็อป
thai.AdditionalIcons=งานเพิ่มเติม:
thai.NameAndVersion=%1 เวอร์ชัน %2
thai.CreateQuickLaunchIcon=สร้างทางลัด Quick Launch
thai.ProgramOnTheWeb=เว็บไซต์ของ %1
thai.UninstallProgram=ถอนการติดตั้ง %1
thai.LaunchProgram=เปิด %1
thai.AssocFileExtension=เชื่อมโยง %1 กับนามสกุลไฟล์ %2
thai.AssocingFileExtension=กำลังเชื่อมโยง %1 กับนามสกุลไฟล์ %2...
thai.AutoStartProgramGroupDescription=เริ่มต้น
thai.AutoStartProgram=เริ่ม %1 อัตโนมัติ
thai.AddonHostProgramNotFound=ไม่พบ %1 ในโฟลเดอร์ที่คุณเลือก

[Tasks]
; 桌面快捷方式是可选项，默认勾选；用户可在安装向导里取消。
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: checkedonce

[Files]
Source: "{#WinUnpackedDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\卸载 {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#MyAppName}}"; Flags: nowait postinstall skipifsilent

[Code]
// 把安装时选择的语言写入 %APPDATA%\ADOPLAY\install-language.txt，
// 应用首次启动时读取它作为默认语言（之后以应用内设置为准）。
procedure CurStepChanged(CurStep: TSetupStep);
var
  LangFile: String;
begin
  if CurStep = ssPostInstall then
  begin
    LangFile := ExpandConstant('{userappdata}\ADOPLAY\install-language.txt');
    ForceDirectories(ExtractFileDir(LangFile));
    SaveStringToFile(LangFile, ExpandConstant('{language}'), False);
  end;
end;
