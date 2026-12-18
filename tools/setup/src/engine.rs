use crate::{
    archive::{extract_to_staging, validate_relative_path, ArchiveError, EmbeddedArchive},
    system::{
        close_running_desket_gracefully, create_shortcut, delete_uninstall_entry, desktop_dir,
        find_running_desket_pids, free_disk_bytes, is_binary_locked, new_guid_hex,
        normalize_path_key, read_installed_state, register_packages_association,
        remove_packages_association, schedule_delete_on_reboot, schedule_self_cleanup,
        start_menu_programs_dir, user_profile_dir, wait_for_pid_exit, write_uninstall_entry,
    },
};
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Component, Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

pub const MANIFEST_FILENAME: &str = ".desket-install-manifest.json";
const SPACE_MARGIN_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallRecord {
    pub install_id: String,
    pub version: String,
    pub publisher: String,
    pub thumbnail_dll: Option<String>,
    pub files: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngineErrorKind {
    Canceled,
    RunningProcess,
    UnmanagedDir,
    ArchiveCorrupt,
    DiskSpace,
    Io,
}

#[derive(Debug, Clone)]
pub struct EngineError {
    pub kind: EngineErrorKind,
    pub detail: String,
}

impl EngineError {
    pub fn exit_code(&self) -> i32 {
        match self.kind {
            EngineErrorKind::Canceled => 1,
            EngineErrorKind::RunningProcess => 10,
            EngineErrorKind::UnmanagedDir => 11,
            EngineErrorKind::ArchiveCorrupt
            | EngineErrorKind::DiskSpace
            | EngineErrorKind::Io => 12,
        }
    }

    fn new(kind: EngineErrorKind, detail: impl Into<String>) -> Self {
        Self {
            kind,
            detail: detail.into(),
        }
    }
}

#[derive(Debug, Clone)]
pub enum ProgressStage {
    Preparing,
    ClosingRunning,
    Extracting(u32),
    Swapping,
    Integrating,
    Removing(u32),
}

#[derive(Debug, Clone)]
pub struct InstallRequest {
    pub install_dir: PathBuf,
    pub desktop_shortcut: bool,
    pub packages_assoc: bool,
    pub close_running: bool,
    pub wait_pid: Option<u32>,
}

#[derive(Debug, Clone)]
pub struct UninstallRequest {
    pub install_id: String,
    pub install_dir: PathBuf,
    pub purge_profile: bool,
    pub close_running: bool,
    pub wait_pid: Option<u32>,
    pub self_cleanup: bool,
}

pub fn is_valid_install_dir(path: &Path) -> bool {
    if !path.is_absolute() {
        return false;
    }
    let mut normals = 0usize;
    for comp in path.components() {
        match comp {
            Component::Prefix(_) | Component::RootDir => {}
            Component::Normal(_) => normals += 1,
            Component::CurDir | Component::ParentDir => return false,
        }
    }
    normals >= 1
}

pub fn check_directory_managed(install_id: &str, target_dir: &Path) -> Result<bool, EngineError> {
    if !target_dir.exists() {
        return Ok(false);
    }
    let mut entries = fs::read_dir(target_dir)
        .map_err(|e| EngineError::new(EngineErrorKind::Io, format!("read_dir: {e}")))?;
    if entries.next().is_none() {
        return Ok(false);
    }
    if target_dir.join(MANIFEST_FILENAME).exists() {
        return Ok(true);
    }
    let installed = read_installed_state(install_id);
    if let Some(prev) = installed.install_dir {
        if normalize_path_key(&prev) == normalize_path_key(target_dir) {
            return Ok(true);
        }
    }
    Err(EngineError::new(
        EngineErrorKind::UnmanagedDir,
        "target directory contains unmanaged files",
    ))
}

pub fn is_desket_running_in(install_dir: &Path) -> bool {
    !find_running_desket_pids(install_dir).is_empty() || is_binary_locked(install_dir)
}

fn copy_or_move_dir_contents(src: &Path, dst: &Path) -> io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            if fs::rename(&from, &to).is_err() {
                copy_or_move_dir_contents(&from, &to)?;
                let _ = fs::remove_dir_all(&from);
            }
        } else {
            if to.exists() {
                let _ = fs::remove_file(&to);
            }
            if fs::rename(&from, &to).is_err() {
                fs::copy(&from, &to)?;
                let _ = fs::remove_file(&from);
            }
        }
    }
    Ok(())
}

fn is_thumbnail_dll(name: &std::ffi::OsStr) -> bool {
    let s = name.to_string_lossy().to_ascii_lowercase();
    s.starts_with("desket-thumbnail-") && s.ends_with(".dll")
}

/// Moves existing directory entries out into `backup_dir`.
/// Returns `Ok(true)` if the entire directory was moved atomically, or `Ok(false)` if
/// a locked Explorer thumbnail DLL remained in-place and was scheduled for reboot deletion.
fn move_existing_to_backup(target_dir: &Path, backup_dir: &Path) -> io::Result<bool> {
    if fs::rename(target_dir, backup_dir).is_ok() {
        return Ok(true);
    }
    // Fallback when Explorer holds an open handle to an older desket-thumbnail-*.dll:
    fs::create_dir_all(backup_dir)?;
    let mut moved_entries = Vec::new();
    for entry in fs::read_dir(target_dir)? {
        let entry = entry?;
        let name = entry.file_name();
        let from = entry.path();
        let to = backup_dir.join(&name);
        match fs::rename(&from, &to) {
            Ok(()) => moved_entries.push((from, to)),
            Err(_err) if is_thumbnail_dll(&name) => {
                // Explorer holds this hash-versioned DLL; schedule reboot cleanup and keep going.
                schedule_delete_on_reboot(&from);
            }
            Err(err) => {
                // Roll back partial moves before returning error.
                for (orig, backed) in moved_entries.into_iter().rev() {
                    let _ = fs::rename(backed, orig);
                }
                let _ = fs::remove_dir_all(backup_dir);
                return Err(err);
            }
        }
    }
    Ok(false)
}

fn restore_from_backup(
    target_dir: &Path,
    backup_dir: &Path,
    atomic_moved: bool,
) {
    if !backup_dir.exists() {
        return;
    }
    if atomic_moved {
        let _ = fs::remove_dir_all(target_dir);
        let _ = fs::rename(backup_dir, target_dir);
    } else {
        if let Ok(entries) = fs::read_dir(target_dir) {
            for entry in entries.flatten() {
                if !is_thumbnail_dll(&entry.file_name()) {
                    let p = entry.path();
                    if p.is_dir() {
                        let _ = fs::remove_dir_all(&p);
                    } else {
                        let _ = fs::remove_file(&p);
                    }
                }
            }
        }
        let _ = copy_or_move_dir_contents(backup_dir, target_dir);
        let _ = fs::remove_dir_all(backup_dir);
    }
}

fn remove_dir_best_effort(dir: &Path) {
    if !dir.exists() {
        return;
    }
    if fs::remove_dir_all(dir).is_ok() {
        return;
    }
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                remove_dir_best_effort(&p);
            } else if fs::remove_file(&p).is_err() {
                schedule_delete_on_reboot(&p);
            }
        }
    }
    if fs::remove_dir(dir).is_err() {
        schedule_delete_on_reboot(dir);
    }
}

pub fn run_install<F>(
    archive: &EmbeddedArchive,
    req: &InstallRequest,
    cancel: &AtomicBool,
    mut on_progress: F,
) -> Result<(), EngineError>
where
    F: FnMut(f32, ProgressStage),
{
    on_progress(0.02, ProgressStage::Preparing);

    if !is_valid_install_dir(&req.install_dir) {
        return Err(EngineError::new(
            EngineErrorKind::UnmanagedDir,
            "invalid install directory path",
        ));
    }

    let install_id = &archive.manifest.install_id;
    let existing_managed = check_directory_managed(install_id, &req.install_dir)?;

    let required = archive
        .manifest
        .total_uncompressed_bytes
        .saturating_add(SPACE_MARGIN_BYTES);
    if let Some(free) = free_disk_bytes(&req.install_dir) {
        if free < required {
            return Err(EngineError::new(
                EngineErrorKind::DiskSpace,
                format!("need {required} bytes, free {free} bytes"),
            ));
        }
    }

    if let Some(pid) = req.wait_pid {
        on_progress(0.04, ProgressStage::ClosingRunning);
        if !wait_for_pid_exit(pid, Duration::from_secs(15)) {
            return Err(EngineError::new(
                EngineErrorKind::RunningProcess,
                "previous process did not exit in time",
            ));
        }
    }

    if existing_managed && is_desket_running_in(&req.install_dir) {
        if req.close_running {
            on_progress(0.05, ProgressStage::ClosingRunning);
            if !close_running_desket_gracefully(&req.install_dir, Duration::from_secs(6)) {
                return Err(EngineError::new(
                    EngineErrorKind::RunningProcess,
                    "desket is still running",
                ));
            }
        } else {
            return Err(EngineError::new(
                EngineErrorKind::RunningProcess,
                "desket is running",
            ));
        }
    }

    if cancel.load(Ordering::Relaxed) {
        return Err(EngineError::new(EngineErrorKind::Canceled, "canceled"));
    }

    let parent = req.install_dir.parent().ok_or_else(|| {
        EngineError::new(EngineErrorKind::UnmanagedDir, "missing parent directory")
    })?;
    fs::create_dir_all(parent)
        .map_err(|e| EngineError::new(EngineErrorKind::Io, format!("create parent dir: {e}")))?;

    let token = new_guid_hex();
    let staging_dir = parent.join(format!(".desket-staging-{token}"));
    let backup_dir = parent.join(format!(".desket-backup-{token}"));

    let mut last_percent = 999u32;
    let extracted_files = match extract_to_staging(
        archive,
        &staging_dir,
        req.packages_assoc,
        cancel,
        |done, total, _path| {
            let ratio = (done as f64 / total.max(1) as f64).clamp(0.0, 1.0);
            let pct = (ratio * 100.0).round() as u32;
            if pct != last_percent {
                last_percent = pct;
                on_progress(0.06 + (ratio as f32) * 0.78, ProgressStage::Extracting(pct));
            }
        },
    ) {
        Ok(files) => files,
        Err(ArchiveError::Canceled) => {
            remove_dir_best_effort(&staging_dir);
            return Err(EngineError::new(EngineErrorKind::Canceled, "canceled"));
        }
        Err(ArchiveError::Corrupt(msg)) => {
            remove_dir_best_effort(&staging_dir);
            return Err(EngineError::new(EngineErrorKind::ArchiveCorrupt, msg));
        }
        Err(ArchiveError::NotPresent) => {
            remove_dir_best_effort(&staging_dir);
            return Err(EngineError::new(
                EngineErrorKind::ArchiveCorrupt,
                "missing embedded payload",
            ));
        }
        Err(ArchiveError::Io(err)) => {
            remove_dir_best_effort(&staging_dir);
            return Err(EngineError::new(EngineErrorKind::Io, format!("extract io: {err}")));
        }
    };

    // Write install manifest inside staging directory so uninstall knows exact owned files.
    let record = InstallRecord {
        install_id: install_id.clone(),
        version: archive.manifest.version.clone(),
        publisher: archive.manifest.publisher.clone(),
        thumbnail_dll: if req.packages_assoc {
            Some(archive.manifest.thumbnail_dll.clone())
        } else {
            None
        },
        files: extracted_files,
    };
    if let Ok(json) = serde_json::to_vec_pretty(&record) {
        if let Err(err) = fs::write(staging_dir.join(MANIFEST_FILENAME), json) {
            remove_dir_best_effort(&staging_dir);
            return Err(EngineError::new(
                EngineErrorKind::Io,
                format!("write install manifest: {err}"),
            ));
        }
    }

    // Commit phase (no longer cancelable to guarantee atomicity).
    on_progress(0.87, ProgressStage::Swapping);
    let previous_state = read_installed_state(install_id);
    let mut had_backup = false;
    let mut atomic_moved = false;

    if req.install_dir.exists() {
        match move_existing_to_backup(&req.install_dir, &backup_dir) {
            Ok(atomic) => {
                had_backup = true;
                atomic_moved = atomic;
            }
            Err(err) => {
                remove_dir_best_effort(&staging_dir);
                return Err(EngineError::new(
                    EngineErrorKind::RunningProcess,
                    format!("cannot replace existing installation: {err}"),
                ));
            }
        }
    }

    let swap_result = if atomic_moved || !req.install_dir.exists() {
        fs::rename(&staging_dir, &req.install_dir)
    } else {
        copy_or_move_dir_contents(&staging_dir, &req.install_dir).map(|()| {
            remove_dir_best_effort(&staging_dir);
        })
    };

    if let Err(err) = swap_result {
        if had_backup {
            restore_from_backup(&req.install_dir, &backup_dir, atomic_moved);
        }
        remove_dir_best_effort(&staging_dir);
        return Err(EngineError::new(
            EngineErrorKind::Io,
            format!("commit staging failed: {err}"),
        ));
    }

    // System integration phase (rolls back directory on fatal error).
    on_progress(0.93, ProgressStage::Integrating);
    let integrate = || -> Result<(), String> {
        let exe_path = req.install_dir.join("desket.exe");
        if let Some(programs) = start_menu_programs_dir() {
            create_shortcut(
                &programs.join(format!("{install_id}.lnk")),
                &exe_path,
                &req.install_dir,
                "Desket",
            )?;
        }

        if let Some(desktop) = desktop_dir() {
            let desktop_lnk = desktop.join(format!("{install_id}.lnk"));
            if req.desktop_shortcut {
                create_shortcut(&desktop_lnk, &exe_path, &req.install_dir, "Desket")?;
            } else if previous_state.desktop_shortcut {
                let _ = fs::remove_file(&desktop_lnk);
            }
        }

        if req.packages_assoc {
            register_packages_association(
                install_id,
                &req.install_dir,
                &archive.manifest.thumbnail_dll,
            )?;
        } else if previous_state.packages_assoc && previous_state.packages_recorded {
            remove_packages_association(
                install_id,
                &req.install_dir,
                Some(&archive.manifest.thumbnail_dll),
            );
        }

        let estimated_kb = (archive.manifest.total_uncompressed_bytes / 1024)
            .min(u32::MAX as u64) as u32;
        write_uninstall_entry(
            install_id,
            &archive.manifest.version,
            &archive.manifest.publisher,
            &req.install_dir,
            estimated_kb,
            req.desktop_shortcut,
            req.packages_assoc,
        )?;
        Ok(())
    };

    if let Err(err) = integrate() {
        if had_backup {
            restore_from_backup(&req.install_dir, &backup_dir, atomic_moved);
        } else {
            remove_dir_best_effort(&req.install_dir);
        }
        return Err(EngineError::new(EngineErrorKind::Io, err));
    }

    if had_backup {
        remove_dir_best_effort(&backup_dir);
    }

    on_progress(1.0, ProgressStage::Integrating);
    Ok(())
}

pub fn run_uninstall<F>(
    req: &UninstallRequest,
    mut on_progress: F,
) -> Result<(), EngineError>
where
    F: FnMut(f32, ProgressStage),
{
    on_progress(0.05, ProgressStage::Preparing);

    if let Some(pid) = req.wait_pid {
        on_progress(0.08, ProgressStage::ClosingRunning);
        if !wait_for_pid_exit(pid, Duration::from_secs(15)) {
            return Err(EngineError::new(
                EngineErrorKind::RunningProcess,
                "process did not exit in time",
            ));
        }
    }

    if req.install_dir.exists() && is_desket_running_in(&req.install_dir) {
        if req.close_running {
            on_progress(0.10, ProgressStage::ClosingRunning);
            if !close_running_desket_gracefully(&req.install_dir, Duration::from_secs(6)) {
                return Err(EngineError::new(
                    EngineErrorKind::RunningProcess,
                    "desket is still running",
                ));
            }
        } else {
            return Err(EngineError::new(
                EngineErrorKind::RunningProcess,
                "desket is running",
            ));
        }
    }

    let manifest_path = req.install_dir.join(MANIFEST_FILENAME);
    let record: Option<InstallRecord> = fs::read(&manifest_path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok());

    let state = read_installed_state(&req.install_id);
    if state.packages_assoc || !state.packages_recorded {
        remove_packages_association(
            &req.install_id,
            &req.install_dir,
            record.as_ref().and_then(|r| r.thumbnail_dll.as_deref()),
        );
    }

    if let Some(programs) = start_menu_programs_dir() {
        let _ = fs::remove_file(programs.join(format!("{}.lnk", req.install_id)));
    }
    if state.desktop_shortcut {
        if let Some(desktop) = desktop_dir() {
            let _ = fs::remove_file(desktop.join(format!("{}.lnk", req.install_id)));
        }
    }

    let self_exe = std::env::current_exe().ok();
    let self_key = self_exe.as_deref().map(normalize_path_key);

    if let Some(rec) = record {
        let total = rec.files.len().max(1);
        let mut dirs_to_prune = std::collections::BTreeSet::<PathBuf>::new();
        for (idx, rel) in rec.files.iter().enumerate() {
            let pct = (((idx + 1) as f64 / total as f64) * 100.0).round() as u32;
            on_progress(0.15 + ((idx + 1) as f32 / total as f32) * 0.75, ProgressStage::Removing(pct));
            let Ok(rel_path) = validate_relative_path(rel) else {
                continue;
            };
            let full = req.install_dir.join(&rel_path);
            if self_key.as_deref() == Some(normalize_path_key(&full).as_str()) {
                continue;
            }
            if full.exists() && fs::remove_file(&full).is_err() {
                schedule_delete_on_reboot(&full);
            }
            let mut ancestor = full.parent();
            while let Some(dir) = ancestor {
                if normalize_path_key(dir) == normalize_path_key(&req.install_dir) {
                    break;
                }
                dirs_to_prune.insert(dir.to_path_buf());
                ancestor = dir.parent();
            }
        }
        let mut sorted_dirs: Vec<PathBuf> = dirs_to_prune.into_iter().collect();
        sorted_dirs.sort_by(|a, b| b.as_os_str().len().cmp(&a.as_os_str().len()));
        for dir in sorted_dirs {
            let _ = fs::remove_dir(&dir);
        }
    }

    let _ = fs::remove_file(&manifest_path);
    delete_uninstall_entry(&req.install_id);

    // Only allow profile purge for production install ID (never touch real profile during test ID runs).
    if req.purge_profile && req.install_id == "Desket" {
        if let Some(profile) = user_profile_dir() {
            if profile.exists() {
                let _ = fs::remove_dir_all(&profile);
            }
        }
    }

    if let Some(exe) = self_exe {
        let running_from_install_dir = exe
            .parent()
            .map(|p| normalize_path_key(p) == normalize_path_key(&req.install_dir))
            .unwrap_or(false);
        if req.self_cleanup && running_from_install_dir {
            schedule_self_cleanup(&exe, &req.install_dir);
        } else {
            let _ = fs::remove_file(req.install_dir.join("uninstall.exe"));
            let _ = fs::remove_dir(&req.install_dir);
        }
    }

    on_progress(1.0, ProgressStage::Removing(100));
    Ok(())
}
