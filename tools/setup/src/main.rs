#![windows_subsystem = "windows"]

use std::{
    env, fs, io,
    path::PathBuf,
    process::{self, Command},
    thread,
};
use windows::{
    core::{w, HSTRING, PCWSTR},
    Win32::{
        Foundation::*,
        Graphics::Gdi::*,
        System::{Com::CoCreateGuid, LibraryLoader::*, Registry::*},
        UI::{Controls::*, Input::KeyboardAndMouse::EnableWindow, WindowsAndMessaging::*},
    },
};

const PRODUCT: &str = env!("DESKET_SETUP_ID");
const VERSION: &str = env!("DESKET_SETUP_VERSION");
const STAGE: u32 = WM_APP + 1;
const FINISHED: u32 = WM_APP + 2;
const RUNNING: isize = 1;
const INSTALLED: isize = 2;

fn resource(id: usize) -> PCWSTR {
    PCWSTR(id as *const u16)
}

fn preference(name: &str, default: bool) -> bool {
    let key = format!(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\{PRODUCT}");
    let mut value = 0u32;
    let mut size = 4;
    unsafe {
        let status = RegGetValueW(
            HKEY_CURRENT_USER, &HSTRING::from(key), &HSTRING::from(name),
            RRF_RT_REG_DWORD | RRF_SUBKEY_WOW6464KEY, None,
            Some((&raw mut value).cast()), Some(&mut size),
        );
        if status == ERROR_SUCCESS { value == 1 } else { default }
    }
}

fn kernel() -> io::Result<&'static [u8]> {
    unsafe {
        let handle = FindResourceW(None, resource(102), resource(10));
        let size = SizeofResource(None, handle);
        if size == 0 { return Err(io::Error::last_os_error()); }
        let data = LoadResource(None, handle).map_err(io::Error::other)?;
        let bytes = LockResource(data);
        if bytes.is_null() { return Err(io::Error::last_os_error()); }
        Ok(std::slice::from_raw_parts(bytes.cast(), size as usize))
    }
}

fn install(window: usize, desktop: bool, packages: bool) -> io::Result<i32> {
    let guid = unsafe { CoCreateGuid() }.map_err(io::Error::other)?;
    let directory = env::temp_dir().join(format!("desket-setup-{guid:?}"));
    fs::create_dir(&directory)?;
    let executable = directory.join("install.exe");
    let run = || {
        fs::write(&executable, kernel()?)?;
        let status = Command::new(&executable)
            .arg("/S")
            .current_dir(&directory)
            .env("DESKET_SETUP_DESKTOP", u8::from(desktop).to_string())
            .env("DESKET_SETUP_PACKAGES", u8::from(packages).to_string())
            .env("DESKET_SETUP_WINDOW", window.to_string())
            .status()?;
        Ok(status.code().unwrap_or(2))
    };
    let result = run();
    let _ = fs::remove_file(executable);
    let _ = fs::remove_dir(directory);
    result
}

unsafe fn artwork(item: &DRAWITEMSTRUCT) {
    let Ok(module) = GetModuleHandleW(None) else { return };
    let image = LoadBitmapW(Some(module.into()), resource(101));
    let source = CreateCompatibleDC(Some(item.hDC));
    let previous = SelectObject(source, image.into());
    let rect = item.rcItem;
    let mode = SetStretchBltMode(item.hDC, HALFTONE);
    let _ = StretchBlt(item.hDC, rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top,
        Some(source), 0, 0, 328, 628, SRCCOPY);
    SetStretchBltMode(item.hDC, STRETCH_BLT_MODE(mode));
    SelectObject(source, previous);
    let _ = DeleteDC(source);
    let _ = DeleteObject(image.into());
}

unsafe fn enable(window: HWND, enabled: bool) {
    for control in [1, 2, 13, 14, 15] {
        if let Ok(handle) = GetDlgItem(Some(window), control) {
            let _ = EnableWindow(handle, enabled);
        }
    }
}

unsafe fn progress(window: HWND, step: usize) {
    let text = match step {
        1 => w!("正在准备安装文件…"),
        2 => w!("正在检查已安装版本…"),
        3 => w!("正在释放 Desket 和运行环境…"),
        4 => w!("正在配置快捷方式和资源包…"),
        5 => w!("安装完成"),
        _ => return,
    };
    let _ = SetDlgItemTextW(window, 16, text);
    SendDlgItemMessageW(window, 17, PBM_SETPOS, WPARAM(step * 20), LPARAM(0));
}

unsafe extern "system" fn dialog(window: HWND, message: u32, param: WPARAM, data: LPARAM) -> isize {
    let state = GetWindowLongPtrW(window, GWLP_USERDATA);
    match message {
        WM_INITDIALOG => {
            if let Ok(module) = GetModuleHandleW(None) {
                if let Ok(icon) = LoadIconW(Some(module.into()), resource(1)) {
                    SendMessageW(window, WM_SETICON, Some(WPARAM(1)), Some(LPARAM(icon.0 as isize)));
                }
            }
            let _ = SetDlgItemTextW(window, 11, &HSTRING::from(format!("Desket    /    {VERSION}")));
            for (id, value) in [(13, preference("Desktop", false)), (14, preference("Packages", true)), (15, true)] {
                let _ = CheckDlgButton(window, id, if value { BST_CHECKED } else { BST_UNCHECKED });
            }
        }
        WM_DRAWITEM if param.0 == 10 => artwork(&*(data.0 as *const DRAWITEMSTRUCT)),
        WM_COMMAND if param.0 == 1 && state == 0 => {
            SetWindowLongPtrW(window, GWLP_USERDATA, RUNNING);
            enable(window, false);
            progress(window, 1);
            let desktop = IsDlgButtonChecked(window, 13) == 1;
            let packages = IsDlgButtonChecked(window, 14) == 1;
            let handle = window.0 as usize;
            thread::spawn(move || {
                let result = install(handle, desktop, packages).unwrap_or(12);
                let _ = PostMessageW(Some(HWND(handle as _)), FINISHED, WPARAM(result as usize), LPARAM(0));
            });
        }
        STAGE if state == RUNNING => progress(window, param.0),
        FINISHED if state == RUNNING => {
            if param.0 == 0 {
                SetWindowLongPtrW(window, GWLP_USERDATA, INSTALLED);
                progress(window, 5);
                let _ = SetDlgItemTextW(window, 1, w!("完成"));
                for id in [1, 15] {
                    if let Ok(control) = GetDlgItem(Some(window), id) { let _ = EnableWindow(control, true); }
                }
            } else {
                SetWindowLongPtrW(window, GWLP_USERDATA, 0);
                enable(window, true);
                let error = match param.0 {
                    10 => w!("请先退出正在运行的 Desket，然后重试。"),
                    11 => w!("安装目录已被其他文件占用，请移走该目录后重试。"),
                    12 => w!("请检查临时目录权限和磁盘空间，然后重试。"),
                    _ => w!("请检查安装目录权限、磁盘空间或重新获取安装包。"),
                };
                let _ = SetDlgItemTextW(window, 16, w!("安装中断"));
                let _ = SetDlgItemTextW(window, 1, w!("重试"));
                MessageBoxW(Some(window), error, w!("Desket"), MB_ICONERROR);
            }
        }
        WM_COMMAND if param.0 == 1 && state == INSTALLED => {
            if IsDlgButtonChecked(window, 15) == 1 {
                let started = env::var_os("LOCALAPPDATA").map(PathBuf::from).is_some_and(|base| {
                    let folder = base.join("Programs").join(PRODUCT);
                    Command::new(folder.join("desket.exe")).current_dir(folder).spawn().is_ok()
                });
                if !started { MessageBoxW(Some(window), w!("请从开始菜单启动 Desket。"), w!("Desket"), MB_ICONINFORMATION); }
            }
            let _ = EndDialog(window, 0);
        }
        WM_CLOSE | WM_COMMAND if message == WM_CLOSE || param.0 == 2 => {
            if state != RUNNING { let _ = EndDialog(window, isize::from(state != INSTALLED)); }
        }
        _ => return 0,
    }
    1
}

fn main() {
    if env::args_os().skip(1).any(|arg| arg == "/S") {
        let result = install(0, preference("Desktop", false), preference("Packages", true));
        process::exit(result.unwrap_or(12));
    }
    unsafe {
        InitCommonControls();
        let module = GetModuleHandleW(None).ok().map(Into::into);
        let result = DialogBoxParamW(module, resource(100), None, Some(dialog), LPARAM(0));
        if result == -1 { MessageBoxW(None, w!("安装界面初始化失败。"), w!("Desket"), MB_ICONERROR); }
        process::exit(result as i32);
    }
}
