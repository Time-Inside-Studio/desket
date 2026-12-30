#![windows_subsystem = "windows"]

mod archive;
mod engine;
mod i18n;
mod system;
mod theme;
mod ui;

#[cfg(test)]
mod tests;

use crate::{
    archive::{inspect_overlay, ArchiveError},
    engine::{run_install, run_uninstall, InstallRequest, UninstallRequest},
    i18n::Lang,
    system::{default_install_dir, launch_desket, read_installed_state},
    ui::{run_gui, UiConfig},
};
use std::{
    env,
    path::PathBuf,
    process,
    sync::atomic::AtomicBool,
};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};

const COMPILED_INSTALL_ID: &str = match option_env!("DESKET_SETUP_ID") {
    Some(v) => v,
    None => "Desket",
};
const COMPILED_VERSION: &str = match option_env!("DESKET_SETUP_VERSION") {
    Some(v) => v,
        None => "0.2.0-beta",
};

#[derive(Debug, Default)]
struct CliOptions {
    silent: bool,
    uninstall: bool,
    purge_profile: bool,
    dir: Option<PathBuf>,
    desktop: Option<bool>,
    packages: Option<bool>,
    launch: Option<bool>,
    wait_pid: Option<u32>,
    lang: Option<String>,
}

fn parse_bool_flag(raw: &str) -> Option<bool> {
    match raw.to_ascii_lowercase().as_str() {
        "1" | "true" | "yes" | "on" => Some(true),
        "0" | "false" | "no" | "off" => Some(false),
        _ => None,
    }
}

fn parse_cli() -> CliOptions {
    let mut opts = CliOptions::default();
    let args: Vec<String> = env::args().skip(1).collect();
    let mut i = 0;
    while i < args.len() {
        let arg = &args[i];
        let upper = arg.to_ascii_uppercase();
        if upper == "/S" || upper == "--SILENT" {
            opts.silent = true;
        } else if upper == "/UNINSTALL" || upper == "--UNINSTALL" {
            opts.uninstall = true;
        } else if upper == "--PURGE-PROFILE" || upper == "/PURGE-PROFILE" {
            opts.purge_profile = true;
        } else if let Some(rest) = arg.strip_prefix("/DIR=").or_else(|| arg.strip_prefix("/dir=")).or_else(|| arg.strip_prefix("--dir=")) {
            let cleaned = rest.trim_matches('"');
            if !cleaned.is_empty() {
                opts.dir = Some(PathBuf::from(cleaned));
            }
        } else if let Some(rest) = arg.strip_prefix("/DESKTOP=").or_else(|| arg.strip_prefix("/desktop=")).or_else(|| arg.strip_prefix("--desktop=")) {
            opts.desktop = parse_bool_flag(rest);
        } else if let Some(rest) = arg.strip_prefix("/PACKAGES=").or_else(|| arg.strip_prefix("/packages=")).or_else(|| arg.strip_prefix("--packages=")) {
            opts.packages = parse_bool_flag(rest);
        } else if let Some(rest) = arg.strip_prefix("/LAUNCH=").or_else(|| arg.strip_prefix("/launch=")).or_else(|| arg.strip_prefix("--launch=")) {
            opts.launch = parse_bool_flag(rest);
        } else if upper == "/NO-LAUNCH" || upper == "--NO-LAUNCH" {
            opts.launch = Some(false);
        } else if let Some(rest) = arg.strip_prefix("/WAIT-PID=").or_else(|| arg.strip_prefix("/wait-pid=")).or_else(|| arg.strip_prefix("--wait-pid=")) {
            opts.wait_pid = rest.parse::<u32>().ok();
        } else if let Some(rest) = arg.strip_prefix("--lang=").or_else(|| arg.strip_prefix("/LANG=")) {
            opts.lang = Some(rest.to_string());
        }
        i += 1;
    }
    opts
}

fn main() {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
    }
    let code = run_app();
    unsafe {
        CoUninitialize();
    }
    process::exit(code);
}

fn run_app() -> i32 {
    let cli = parse_cli();
    let lang = Lang::detect(cli.lang.as_deref());
    let exe_path = match env::current_exe() {
        Ok(p) => p,
        Err(_) => return 12,
    };

    let exe_is_uninstaller = exe_path
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.to_ascii_lowercase().contains("uninstall"))
        .unwrap_or(false);

    let archive = match inspect_overlay(&exe_path) {
        Ok(a) => Some(a),
        Err(ArchiveError::NotPresent) => None,
        Err(_) => {
            if cli.silent {
                return 12;
            }
            None
        }
    };

    let uninstall_mode = cli.uninstall || exe_is_uninstaller || archive.is_none();

    let install_id = archive
        .as_ref()
        .map(|a| a.manifest.install_id.clone())
        .unwrap_or_else(|| COMPILED_INSTALL_ID.to_string());

    let installed = read_installed_state(&install_id);

    let version = archive
        .as_ref()
        .map(|a| a.manifest.version.clone())
        .or_else(|| installed.version.clone())
        .unwrap_or_else(|| COMPILED_VERSION.to_string());

    let initial_dir = cli
        .dir
        .clone()
        .or_else(|| installed.install_dir.clone())
        .or_else(|| {
            if uninstall_mode {
                exe_path.parent().map(PathBuf::from)
            } else {
                None
            }
        })
        .unwrap_or_else(|| default_install_dir(&install_id));

    let desktop_shortcut = cli.desktop.unwrap_or(installed.desktop_shortcut);
    let packages_assoc = cli.packages.unwrap_or(installed.packages_assoc);
    let launch_after = cli.launch.unwrap_or(!cli.silent);

    if cli.silent {
        if uninstall_mode {
            let req = UninstallRequest {
                install_id,
                install_dir: initial_dir,
                purge_profile: cli.purge_profile,
                close_running: cli.wait_pid.is_some(),
                wait_pid: cli.wait_pid,
                self_cleanup: true,
            };
            return match run_uninstall(&req, |_, _| {}) {
                Ok(()) => 0,
                Err(err) => err.exit_code(),
            };
        }

        let Some(archive) = archive else {
            return 12;
        };
        let cancel = AtomicBool::new(false);
        let req = InstallRequest {
            install_dir: initial_dir.clone(),
            desktop_shortcut,
            packages_assoc,
            close_running: cli.wait_pid.is_some(),
            wait_pid: cli.wait_pid,
        };
        return match run_install(&archive, &req, &cancel, |_, _| {}) {
            Ok(()) => {
                if launch_after {
                    let _ = launch_desket(&initial_dir);
                }
                0
            }
            Err(err) => err.exit_code(),
        };
    }

    run_gui(UiConfig {
        lang,
        archive,
        install_id,
        version,
        initial_dir,
        desktop_shortcut,
        packages_assoc,
        launch_after,
        wait_pid: cli.wait_pid,
        uninstall_mode,
    })
}
