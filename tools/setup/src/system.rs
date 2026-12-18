use std::{
    env, fs,
    os::windows::{ffi::OsStrExt, process::CommandExt},
    path::{Path, PathBuf},
    process::Command,
    thread,
    time::{Duration, Instant},
};
use windows::{
    core::{w, BOOL, HSTRING, Interface, PCWSTR, PWSTR},
    Win32::{
        Foundation::{CloseHandle, ERROR_FILE_NOT_FOUND, HWND, LPARAM, MAX_PATH, WAIT_OBJECT_0, WPARAM},
        Storage::FileSystem::{
            CreateFileW, GetDiskFreeSpaceExW, MoveFileExW, FILE_ATTRIBUTE_NORMAL,
            FILE_GENERIC_WRITE, FILE_SHARE_MODE, MOVEFILE_DELAY_UNTIL_REBOOT, OPEN_EXISTING,
        },
        System::{
            Com::{
                CoCreateGuid, CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize,
                IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
            },
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
                TH32CS_SNAPPROCESS,
            },
            Registry::{
                RegCloseKey, RegCreateKeyExW, RegDeleteKeyExW, RegDeleteTreeW, RegDeleteValueW,
                RegEnumKeyExW, RegEnumValueW, RegGetValueW, RegOpenKeyExW, RegSetValueExW, HKEY,
                HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY,
                KEY_WRITE, REG_DWORD, REG_OPTION_NON_VOLATILE, REG_SZ, RRF_RT_REG_DWORD,
                RRF_RT_REG_SZ, RRF_SUBKEY_WOW6464KEY,
            },
            Threading::{
                GetCurrentProcessId, OpenProcess, QueryFullProcessImageNameW, WaitForSingleObject,
                PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
            },
        },
        UI::{
            Shell::{
                FOLDERID_Desktop, FOLDERID_LocalAppData, FOLDERID_Programs,
                FOLDERID_RoamingAppData, FileOpenDialog, IFileOpenDialog, IShellLinkW,
                SHChangeNotify, SHGetKnownFolderPath, ShellExecuteW, ShellLink, FOS_FORCEFILESYSTEM,
                FOS_PICKFOLDERS, KF_FLAG_DEFAULT, SHCNE_ASSOCCHANGED, SHCNF_IDLIST,
                SIGDN_FILESYSPATH,
            },
            WindowsAndMessaging::{
                EnumWindows, GetWindowThreadProcessId, PostMessageW, SW_SHOWNORMAL, WM_CLOSE,
            },
        },
    },
};

pub const THUMBNAIL_PROVIDER_CLSID: &str = "{3E90AB9E-0A5A-4F2A-B0DF-3FC66C7F02B7}";
pub const THUMBNAIL_HANDLER_GUID: &str = "ShellEx\\{E357FCCD-A995-4576-B01F-234630154E96}";
pub const WEBVIEW2_DOWNLOAD_URL: &str =
    "https://developer.microsoft.com/microsoft-edge/webview2/#download-section";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone)]
pub struct InstalledState {
    pub version: Option<String>,
    pub install_dir: Option<PathBuf>,
    pub desktop_shortcut: bool,
    pub packages_assoc: bool,
    pub packages_recorded: bool,
}

pub fn new_guid_hex() -> String {
    if let Ok(guid) = unsafe { CoCreateGuid() } {
        return format!(
            "{:08x}{:04x}{:04x}{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
            guid.data1,
            guid.data2,
            guid.data3,
            guid.data4[0],
            guid.data4[1],
            guid.data4[2],
            guid.data4[3],
            guid.data4[4],
            guid.data4[5],
            guid.data4[6],
            guid.data4[7],
        );
    }
    let pid = unsafe { GetCurrentProcessId() };
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("{pid:08x}{nanos:016x}")
}

fn known_folder(id: &windows_core::GUID) -> Option<PathBuf> {
    unsafe {
        let ptr = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).ok()?;
        let s = ptr.to_string().ok();
        CoTaskMemFree(Some(ptr.0.cast()));
        s.map(PathBuf::from)
    }
}

pub fn default_install_dir(install_id: &str) -> PathBuf {
    let base = known_folder(&FOLDERID_LocalAppData)
        .or_else(|| env::var_os("LOCALAPPDATA").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from(r"C:\Users\Public"));
    base.join("Programs").join(install_id)
}

pub fn desktop_dir() -> Option<PathBuf> {
    known_folder(&FOLDERID_Desktop)
}

pub fn start_menu_programs_dir() -> Option<PathBuf> {
    known_folder(&FOLDERID_Programs)
}

pub fn user_profile_dir() -> Option<PathBuf> {
    known_folder(&FOLDERID_RoamingAppData)
        .or_else(|| env::var_os("APPDATA").map(PathBuf::from))
        .map(|base| base.join("Desket").join("profile-v5"))
}

pub fn normalize_path_key(path: &Path) -> String {
    let s = path.to_string_lossy().replace('/', "\\");
    s.trim_end_matches('\\').to_ascii_lowercase()
}

pub fn free_disk_bytes(path: &Path) -> Option<u64> {
    let mut cursor = path;
    while !cursor.exists() {
        cursor = cursor.parent()?;
    }
    let wide = HSTRING::from(cursor.as_os_str());
    let mut free_available = 0u64;
    unsafe {
        GetDiskFreeSpaceExW(&wide, Some(&mut free_available), None, None).ok()?;
    }
    Some(free_available)
}

pub fn format_bytes(bytes: u64) -> String {
    const KB: f64 = 1024.0;
    const MB: f64 = KB * 1024.0;
    const GB: f64 = MB * 1024.0;
    let b = bytes as f64;
    if b >= GB {
        format!("{:.1} GB", b / GB)
    } else if b >= MB {
        format!("{:.0} MB", b / MB)
    } else {
        format!("{:.0} KB", (b / KB).max(1.0))
    }
}

pub fn uninstall_reg_path(install_id: &str) -> String {
    format!(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\{install_id}")
}

pub fn classes_root(install_id: &str) -> String {
    if install_id == "Desket" {
        r"Software\Classes".to_string()
    } else {
        format!(r"Software\{install_id}\Classes")
    }
}

pub fn prog_id(install_id: &str) -> String {
    format!("{install_id}.PetPackage")
}

fn reg_get_string(root: HKEY, subkey: &str, name: &str) -> Option<String> {
    let key = HSTRING::from(subkey);
    let value = HSTRING::from(name);
    let mut size = 0u32;
    unsafe {
        let status = RegGetValueW(
            root,
            &key,
            &value,
            RRF_RT_REG_SZ | RRF_SUBKEY_WOW6464KEY,
            None,
            None,
            Some(&mut size),
        );
        if status.is_err() || size < 2 {
            return None;
        }
        let mut buf = vec![0u16; (size as usize).div_ceil(2)];
        let status = RegGetValueW(
            root,
            &key,
            &value,
            RRF_RT_REG_SZ | RRF_SUBKEY_WOW6464KEY,
            None,
            Some(buf.as_mut_ptr().cast()),
            Some(&mut size),
        );
        if status.is_err() {
            return None;
        }
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        Some(String::from_utf16_lossy(&buf[..len]))
    }
}

fn reg_get_dword(root: HKEY, subkey: &str, name: &str) -> Option<u32> {
    let key = HSTRING::from(subkey);
    let value = HSTRING::from(name);
    let mut out = 0u32;
    let mut size = 4u32;
    unsafe {
        let status = RegGetValueW(
            root,
            &key,
            &value,
            RRF_RT_REG_DWORD | RRF_SUBKEY_WOW6464KEY,
            None,
            Some((&raw mut out).cast()),
            Some(&mut size),
        );
        if status.is_ok() {
            Some(out)
        } else {
            None
        }
    }
}

fn reg_set_string(root: HKEY, subkey: &str, name: &str, data: &str) -> Result<(), String> {
    let key_h = HSTRING::from(subkey);
    let val_h = HSTRING::from(name);
    let mut hkey = HKEY::default();
    unsafe {
        RegCreateKeyExW(
            root,
            &key_h,
            None,
            None,
            REG_OPTION_NON_VOLATILE,
            KEY_WRITE | KEY_WOW64_64KEY,
            None,
            &mut hkey,
            None,
        )
        .ok()
        .map_err(|e| format!("RegCreateKeyExW({subkey}): {e}"))?;

        let mut wide: Vec<u16> = data.encode_utf16().collect();
        wide.push(0);
        let bytes = std::slice::from_raw_parts(wide.as_ptr().cast::<u8>(), wide.len() * 2);
        let res = RegSetValueExW(hkey, &val_h, None, REG_SZ, Some(bytes));
        let _ = RegCloseKey(hkey);
        res.ok()
            .map_err(|e| format!("RegSetValueExW({subkey}\\{name}): {e}"))
    }
}

fn reg_set_dword(root: HKEY, subkey: &str, name: &str, data: u32) -> Result<(), String> {
    let key_h = HSTRING::from(subkey);
    let val_h = HSTRING::from(name);
    let mut hkey = HKEY::default();
    unsafe {
        RegCreateKeyExW(
            root,
            &key_h,
            None,
            None,
            REG_OPTION_NON_VOLATILE,
            KEY_WRITE | KEY_WOW64_64KEY,
            None,
            &mut hkey,
            None,
        )
        .ok()
        .map_err(|e| format!("RegCreateKeyExW({subkey}): {e}"))?;

        let bytes = data.to_le_bytes();
        let res = RegSetValueExW(hkey, &val_h, None, REG_DWORD, Some(&bytes));
        let _ = RegCloseKey(hkey);
        res.ok()
            .map_err(|e| format!("RegSetValueExW({subkey}\\{name}): {e}"))
    }
}

fn reg_delete_value(root: HKEY, subkey: &str, name: &str) {
    let key_h = HSTRING::from(subkey);
    let val_h = HSTRING::from(name);
    let mut hkey = HKEY::default();
    unsafe {
        if RegOpenKeyExW(root, &key_h, None, KEY_WRITE | KEY_WOW64_64KEY, &mut hkey).is_ok() {
            let _ = RegDeleteValueW(hkey, &val_h);
            let _ = RegCloseKey(hkey);
        }
    }
}

fn reg_delete_tree(root: HKEY, subkey: &str) {
    let key_h = HSTRING::from(subkey);
    let mut hkey = HKEY::default();
    unsafe {
        if RegOpenKeyExW(root, &key_h, None, KEY_WRITE | KEY_WOW64_64KEY, &mut hkey).is_ok() {
            let _ = RegDeleteTreeW(hkey, None);
            let _ = RegCloseKey(hkey);
        }
        let _ = RegDeleteKeyExW(root, &key_h, KEY_WOW64_64KEY.0, None);
    }
}

fn reg_delete_if_empty(root: HKEY, subkey: &str) {
    let key_h = HSTRING::from(subkey);
    let mut hkey = HKEY::default();
    unsafe {
        if RegOpenKeyExW(
            root,
            &key_h,
            None,
            KEY_READ | KEY_WRITE | KEY_WOW64_64KEY,
            &mut hkey,
        )
        .is_err()
        {
            return;
        }
        let mut sub_buf = [0u16; 256];
        let mut sub_len = sub_buf.len() as u32;
        let has_subkey = RegEnumKeyExW(
            hkey,
            0,
            Some(PWSTR(sub_buf.as_mut_ptr())),
            &mut sub_len,
            None,
            None,
            None,
            None,
        )
        .is_ok();

        let mut val_buf = [0u16; 256];
        let mut val_len = val_buf.len() as u32;
        let has_value = RegEnumValueW(
            hkey,
            0,
            Some(PWSTR(val_buf.as_mut_ptr())),
            &mut val_len,
            None,
            None,
            None,
            None,
        )
        .is_ok();
        let _ = RegCloseKey(hkey);

        if !has_subkey && !has_value {
            let _ = RegDeleteKeyExW(root, &key_h, KEY_WOW64_64KEY.0, None);
        }
    }
}

pub fn read_installed_state(install_id: &str) -> InstalledState {
    let key = uninstall_reg_path(install_id);
    let version = reg_get_string(HKEY_CURRENT_USER, &key, "DisplayVersion")
        .filter(|s| !s.trim().is_empty());
    let install_dir = reg_get_string(HKEY_CURRENT_USER, &key, "InstallLocation")
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from);
    let desktop_val = reg_get_dword(HKEY_CURRENT_USER, &key, "Desktop");
    let packages_val = reg_get_dword(HKEY_CURRENT_USER, &key, "Packages");

    InstalledState {
        version,
        install_dir,
        desktop_shortcut: desktop_val.map(|v| v == 1).unwrap_or(false),
        packages_assoc: packages_val.map(|v| v == 1).unwrap_or(true),
        packages_recorded: packages_val.is_some(),
    }
}

pub fn write_uninstall_entry(
    install_id: &str,
    version: &str,
    publisher: &str,
    install_dir: &Path,
    estimated_kb: u32,
    desktop: bool,
    packages: bool,
) -> Result<(), String> {
    let key = uninstall_reg_path(install_id);
    let dir_str = install_dir.to_string_lossy().to_string();
    let exe_str = install_dir.join("desket.exe").to_string_lossy().to_string();
    let uninst_str = install_dir.join("uninstall.exe").to_string_lossy().to_string();

    reg_set_string(HKEY_CURRENT_USER, &key, "DisplayName", install_id)?;
    reg_set_string(HKEY_CURRENT_USER, &key, "DisplayVersion", version)?;
    reg_set_string(HKEY_CURRENT_USER, &key, "Publisher", publisher)?;
    reg_set_string(HKEY_CURRENT_USER, &key, "DisplayIcon", &format!("{exe_str},0"))?;
    reg_set_string(HKEY_CURRENT_USER, &key, "InstallLocation", &dir_str)?;
    reg_set_string(HKEY_CURRENT_USER, &key, "UninstallString", &format!("\"{uninst_str}\""))?;
    reg_set_string(
        HKEY_CURRENT_USER,
        &key,
        "QuietUninstallString",
        &format!("\"{uninst_str}\" /S"),
    )?;
    reg_set_dword(HKEY_CURRENT_USER, &key, "NoModify", 1)?;
    reg_set_dword(HKEY_CURRENT_USER, &key, "NoRepair", 1)?;
    reg_set_dword(HKEY_CURRENT_USER, &key, "EstimatedSize", estimated_kb)?;
    reg_set_dword(HKEY_CURRENT_USER, &key, "Desktop", u32::from(desktop))?;
    reg_set_dword(HKEY_CURRENT_USER, &key, "Packages", u32::from(packages))?;
    Ok(())
}

pub fn delete_uninstall_entry(install_id: &str) {
    reg_delete_tree(HKEY_CURRENT_USER, &uninstall_reg_path(install_id));
}

pub fn remove_old_thumbnail_provider(install_id: &str, install_dir: &Path, keep_dll: Option<&str>) {
    let classes = classes_root(install_id);
    let provider_key = format!(r"{classes}\CLSID\{THUMBNAIL_PROVIDER_CLSID}\InprocServer32");
    if let Some(old_path_str) = reg_get_string(HKEY_CURRENT_USER, &provider_key, "") {
        let old_path = PathBuf::from(&old_path_str);
        let should_keep = keep_dll
            .map(|name| normalize_path_key(&install_dir.join(name)) == normalize_path_key(&old_path))
            .unwrap_or(false);
        if !should_keep {
            if let Some(file_name) = old_path.file_name().and_then(|n| n.to_str()) {
                if file_name.starts_with("desket-thumbnail-") && file_name.ends_with(".dll") {
                    if old_path.exists() && fs::remove_file(&old_path).is_err() {
                        schedule_delete_on_reboot(&old_path);
                    }
                }
            }
        }
    }
}

pub fn register_packages_association(
    install_id: &str,
    install_dir: &Path,
    thumbnail_dll: &str,
) -> Result<(), String> {
    remove_old_thumbnail_provider(install_id, install_dir, Some(thumbnail_dll));

    let classes = classes_root(install_id);
    let ext = format!(r"{classes}\.petpkg");
    let progid = prog_id(install_id);
    let progid_key = format!(r"{classes}\{progid}");
    let dll_path = install_dir.join(thumbnail_dll).to_string_lossy().to_string();
    let exe_path = install_dir.join("desket.exe").to_string_lossy().to_string();

    let inproc = format!(r"{classes}\CLSID\{THUMBNAIL_PROVIDER_CLSID}\InprocServer32");
    reg_set_string(HKEY_CURRENT_USER, &inproc, "", &dll_path)?;
    reg_set_string(HKEY_CURRENT_USER, &inproc, "ThreadingModel", "Apartment")?;

    reg_set_string(HKEY_CURRENT_USER, &progid_key, "", "Desket 资源包")?;
    reg_set_string(HKEY_CURRENT_USER, &progid_key, "TypeOverlay", "")?;
    reg_set_dword(HKEY_CURRENT_USER, &progid_key, "Treatment", 0)?;
    reg_set_string(
        HKEY_CURRENT_USER,
        &format!(r"{progid_key}\DefaultIcon"),
        "",
        &format!("{exe_path},0"),
    )?;
    reg_set_string(
        HKEY_CURRENT_USER,
        &format!(r"{progid_key}\shell\open\command"),
        "",
        &format!("\"{exe_path}\" --open-petpkg \"%1\""),
    )?;
    reg_set_string(
        HKEY_CURRENT_USER,
        &format!(r"{progid_key}\{THUMBNAIL_HANDLER_GUID}"),
        "",
        THUMBNAIL_PROVIDER_CLSID,
    )?;

    reg_set_string(
        HKEY_CURRENT_USER,
        &format!(r"{ext}\OpenWithProgids"),
        &progid,
        "",
    )?;

    let existing_default = if install_id == "Desket" {
        reg_get_string(HKEY_CLASSES_ROOT, ".petpkg", "")
    } else {
        reg_get_string(HKEY_CURRENT_USER, &ext, "")
    };
    if existing_default.as_deref().unwrap_or("").is_empty() {
        reg_set_string(HKEY_CURRENT_USER, &ext, "", &progid)?;
    }

    let existing_thumb = if install_id == "Desket" {
        reg_get_string(HKEY_CLASSES_ROOT, &format!(r".petpkg\{THUMBNAIL_HANDLER_GUID}"), "")
    } else {
        reg_get_string(HKEY_CURRENT_USER, &format!(r"{ext}\{THUMBNAIL_HANDLER_GUID}"), "")
    };
    if existing_thumb.as_deref().unwrap_or("").is_empty() {
        reg_set_string(
            HKEY_CURRENT_USER,
            &format!(r"{ext}\{THUMBNAIL_HANDLER_GUID}"),
            "",
            THUMBNAIL_PROVIDER_CLSID,
        )?;
    }

    notify_shell_assoc_changed();
    Ok(())
}

pub fn remove_packages_association(install_id: &str, install_dir: &Path, known_dll: Option<&str>) {
    remove_old_thumbnail_provider(install_id, install_dir, None);

    let classes = classes_root(install_id);
    let ext = format!(r"{classes}\.petpkg");
    let progid = prog_id(install_id);

    if reg_get_string(HKEY_CURRENT_USER, &ext, "").as_deref() == Some(progid.as_str()) {
        reg_delete_value(HKEY_CURRENT_USER, &ext, "");
    }
    let ext_thumb = format!(r"{ext}\{THUMBNAIL_HANDLER_GUID}");
    if reg_get_string(HKEY_CURRENT_USER, &ext_thumb, "").as_deref() == Some(THUMBNAIL_PROVIDER_CLSID)
    {
        reg_delete_value(HKEY_CURRENT_USER, &ext_thumb, "");
        reg_delete_if_empty(HKEY_CURRENT_USER, &ext_thumb);
        reg_delete_if_empty(HKEY_CURRENT_USER, &format!(r"{ext}\ShellEx"));
    }
    reg_delete_value(HKEY_CURRENT_USER, &format!(r"{ext}\OpenWithProgids"), &progid);
    reg_delete_if_empty(HKEY_CURRENT_USER, &format!(r"{ext}\OpenWithProgids"));
    reg_delete_if_empty(HKEY_CURRENT_USER, &ext);

    reg_delete_tree(HKEY_CURRENT_USER, &format!(r"{classes}\{progid}"));
    reg_delete_tree(
        HKEY_CURRENT_USER,
        &format!(r"{classes}\CLSID\{THUMBNAIL_PROVIDER_CLSID}"),
    );
    reg_delete_if_empty(HKEY_CURRENT_USER, &format!(r"{classes}\CLSID"));

    if install_id != "Desket" {
        reg_delete_if_empty(HKEY_CURRENT_USER, &classes);
        reg_delete_if_empty(HKEY_CURRENT_USER, &format!(r"Software\{install_id}"));
    }

    if let Some(dll) = known_dll {
        let p = install_dir.join(dll);
        if p.exists() && fs::remove_file(&p).is_err() {
            schedule_delete_on_reboot(&p);
        }
    }
    let notices = install_dir.join("thumbnail-notices.json");
    let _ = fs::remove_file(notices);

    notify_shell_assoc_changed();
}

pub fn notify_shell_assoc_changed() {
    unsafe {
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);
    }
}

pub struct ComGuard {
    should_uninit: bool,
}

impl ComGuard {
    pub fn init() -> Self {
        let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        Self {
            should_uninit: hr.is_ok(),
        }
    }
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.should_uninit {
            unsafe {
                CoUninitialize();
            }
        }
    }
}

pub fn create_shortcut(
    lnk_path: &Path,
    target: &Path,
    working_dir: &Path,
    description: &str,
) -> Result<(), String> {
    let _com = ComGuard::init();
    if let Some(parent) = lnk_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)
            .map_err(|e| format!("CoCreateInstance(ShellLink): {e}"))?;
        link.SetPath(&HSTRING::from(target.as_os_str()))
            .map_err(|e| format!("SetPath: {e}"))?;
        link.SetWorkingDirectory(&HSTRING::from(working_dir.as_os_str()))
            .map_err(|e| format!("SetWorkingDirectory: {e}"))?;
        link.SetDescription(&HSTRING::from(description))
            .map_err(|e| format!("SetDescription: {e}"))?;
        link.SetIconLocation(&HSTRING::from(target.as_os_str()), 0)
            .map_err(|e| format!("SetIconLocation: {e}"))?;
        let persist: IPersistFile = link.cast().map_err(|e| format!("cast IPersistFile: {e}"))?;
        persist
            .Save(&HSTRING::from(lnk_path.as_os_str()), true)
            .map_err(|e| format!("IPersistFile::Save: {e}"))?;
    }
    Ok(())
}

pub fn is_webview2_installed() -> bool {
    const GUID: &str = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
    let candidates = [
        (
            HKEY_LOCAL_MACHINE,
            format!(r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{GUID}"),
        ),
        (
            HKEY_LOCAL_MACHINE,
            format!(r"SOFTWARE\Microsoft\EdgeUpdate\Clients\{GUID}"),
        ),
        (
            HKEY_CURRENT_USER,
            format!(r"Software\Microsoft\EdgeUpdate\Clients\{GUID}"),
        ),
    ];
    for (root, key) in candidates {
        if let Some(pv) = reg_get_string(root, &key, "pv") {
            let trimmed = pv.trim();
            if !trimmed.is_empty() && trimmed != "0.0.0.0" {
                return true;
            }
        }
    }
    false
}

pub fn find_running_desket_pids(install_dir: &Path) -> Vec<u32> {
    let dir_key = normalize_path_key(install_dir);
    let self_pid = unsafe { GetCurrentProcessId() };
    let mut matched = Vec::new();
    let targets = ["desket.exe", "runtime.exe", "desket-go.exe", "desket-runtime.exe"];

    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return matched;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let pid = entry.th32ProcessID;
                if pid != 0 && pid != self_pid {
                    let len = entry
                        .szExeFile
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.szExeFile.len());
                    let exe_name = String::from_utf16_lossy(&entry.szExeFile[..len])
                        .to_ascii_lowercase();
                    if targets.iter().any(|t| *t == exe_name) {
                        if let Ok(proc_handle) =
                            OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
                        {
                            let mut buf = [0u16; MAX_PATH as usize * 4];
                            let mut size = buf.len() as u32;
                            if QueryFullProcessImageNameW(
                                proc_handle,
                                PROCESS_NAME_WIN32,
                                PWSTR(buf.as_mut_ptr()),
                                &mut size,
                            )
                            .is_ok()
                            {
                                let full_path =
                                    PathBuf::from(String::from_utf16_lossy(&buf[..size as usize]));
                                if let Some(parent) = full_path.parent() {
                                    if normalize_path_key(parent) == dir_key {
                                        matched.push(pid);
                                    }
                                }
                            }
                            let _ = CloseHandle(proc_handle);
                        }
                    }
                }
                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snapshot);
    }
    matched
}

pub fn is_binary_locked(install_dir: &Path) -> bool {
    for name in ["desket.exe", "runtime.exe", "desket-go.exe", "desket-runtime.exe"] {
        let path = install_dir.join(name);
        if !path.exists() {
            continue;
        }
        let wide = HSTRING::from(path.as_os_str());
        unsafe {
            match CreateFileW(
                &wide,
                FILE_GENERIC_WRITE.0,
                FILE_SHARE_MODE(0),
                None,
                OPEN_EXISTING,
                FILE_ATTRIBUTE_NORMAL,
                None,
            ) {
                Ok(handle) => {
                    let _ = CloseHandle(handle);
                }
                Err(err) => {
                    if err.code() != ERROR_FILE_NOT_FOUND.to_hresult() {
                        return true;
                    }
                }
            }
        }
    }
    false
}

pub fn wait_for_pid_exit(pid: u32, timeout: Duration) -> bool {
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) else {
            return true;
        };
        let ms = timeout.as_millis().min(u32::MAX as u128) as u32;
        let wait = WaitForSingleObject(handle, ms);
        let _ = CloseHandle(handle);
        wait == WAIT_OBJECT_0
    }
}

unsafe extern "system" fn close_windows_for_pids(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let pids = &*(lparam.0 as *const Vec<u32>);
    let mut win_pid = 0u32;
    GetWindowThreadProcessId(hwnd, Some(&mut win_pid));
    if pids.contains(&win_pid) {
        let _ = PostMessageW(Some(hwnd), WM_CLOSE, WPARAM(0), LPARAM(0));
    }
    BOOL(1)
}

pub fn close_running_desket_gracefully(install_dir: &Path, timeout: Duration) -> bool {
    let pids = find_running_desket_pids(install_dir);
    if pids.is_empty() && !is_binary_locked(install_dir) {
        return true;
    }
    if !pids.is_empty() {
        unsafe {
            let _ = EnumWindows(
                Some(close_windows_for_pids),
                LPARAM((&pids as *const Vec<u32>) as isize),
            );
        }
    }
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if find_running_desket_pids(install_dir).is_empty() && !is_binary_locked(install_dir) {
            return true;
        }
        thread::sleep(Duration::from_millis(120));
    }
    find_running_desket_pids(install_dir).is_empty() && !is_binary_locked(install_dir)
}

pub fn pick_folder(owner: HWND, title: &str, initial: Option<&Path>) -> Option<PathBuf> {
    unsafe {
        let dialog: IFileOpenDialog =
            CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).ok()?;
        let mut opts = dialog.GetOptions().ok()?;
        opts |= FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM;
        dialog.SetOptions(opts).ok()?;
        dialog.SetTitle(&HSTRING::from(title)).ok()?;
        let _ = initial;
        if dialog.Show(Some(owner)).is_err() {
            return None;
        }
        let item = dialog.GetResult().ok()?;
        let display = item.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
        let path_str = display.to_string().ok();
        CoTaskMemFree(Some(display.0.cast()));
        path_str.map(PathBuf::from)
    }
}

pub fn open_shell_target(target: &str) {
    let target_h = HSTRING::from(target);
    unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &target_h,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
    }
}

pub fn schedule_delete_on_reboot(path: &Path) {
    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        let _ = MoveFileExW(
            PCWSTR(wide.as_ptr()),
            PCWSTR::null(),
            MOVEFILE_DELAY_UNTIL_REBOOT,
        );
    }
}

pub fn schedule_self_cleanup(exe_path: &Path, install_dir: &Path) {
    schedule_delete_on_reboot(exe_path);
    schedule_delete_on_reboot(install_dir);
    let exe_str = exe_path.to_string_lossy().replace('"', "");
    let dir_str = install_dir.to_string_lossy().replace('"', "");
    let script = format!(
        "ping 127.0.0.1 -n 2 >nul & del /f /q \"{exe_str}\" >nul 2>&1 & rmdir \"{dir_str}\" >nul 2>&1"
    );
    let _ = Command::new("cmd.exe")
        .args(["/C", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
}

pub fn launch_desket(install_dir: &Path) -> bool {
    let exe = install_dir.join("desket.exe");
    Command::new(&exe).current_dir(install_dir).spawn().is_ok()
}
