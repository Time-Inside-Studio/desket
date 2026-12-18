use windows::Win32::Globalization::GetUserDefaultUILanguage;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lang {
    ZhCn,
    EnUs,
}

impl Lang {
    pub fn detect(override_arg: Option<&str>) -> Self {
        if let Some(code) = override_arg {
            let lower = code.to_ascii_lowercase();
            if lower.starts_with("en") {
                return Self::EnUs;
            }
            if lower.starts_with("zh") {
                return Self::ZhCn;
            }
        }
        let lang_id = unsafe { GetUserDefaultUILanguage() };
        let primary = lang_id & 0x03FF;
        if primary == 0x04 {
            Self::ZhCn
        } else {
            Self::EnUs
        }
    }

    pub fn window_title_install(self) -> &'static str {
        match self {
            Self::ZhCn => "安装 Desket",
            Self::EnUs => "Install Desket",
        }
    }

    pub fn window_title_uninstall(self) -> &'static str {
        match self {
            Self::ZhCn => "卸载 Desket",
            Self::EnUs => "Uninstall Desket",
        }
    }

    pub fn heading_install(self) -> &'static str {
        match self {
            Self::ZhCn => "安装 Desket",
            Self::EnUs => "Install Desket",
        }
    }

    pub fn heading_upgrade(self) -> &'static str {
        match self {
            Self::ZhCn => "升级 Desket",
            Self::EnUs => "Upgrade Desket",
        }
    }

    pub fn heading_repair(self) -> &'static str {
        match self {
            Self::ZhCn => "修复或重装 Desket",
            Self::EnUs => "Repair or Reinstall",
        }
    }

    pub fn heading_installing(self) -> &'static str {
        match self {
            Self::ZhCn => "正在安装 Desket…",
            Self::EnUs => "Installing Desket…",
        }
    }

    pub fn heading_done(self) -> &'static str {
        match self {
            Self::ZhCn => "已准备就绪",
            Self::EnUs => "Ready to Go",
        }
    }

    pub fn heading_failed(self) -> &'static str {
        match self {
            Self::ZhCn => "安装未能完成",
            Self::EnUs => "Installation Interrupted",
        }
    }

    pub fn heading_uninstall(self) -> &'static str {
        match self {
            Self::ZhCn => "卸载 Desket",
            Self::EnUs => "Uninstall Desket",
        }
    }

    pub fn heading_uninstalling(self) -> &'static str {
        match self {
            Self::ZhCn => "正在卸载 Desket…",
            Self::EnUs => "Uninstalling Desket…",
        }
    }

    pub fn heading_uninstalled(self) -> &'static str {
        match self {
            Self::ZhCn => "已完成卸载",
            Self::EnUs => "Uninstalled",
        }
    }

    pub fn subtitle_install(self) -> &'static str {
        match self {
            Self::ZhCn => "让喜欢的角色陪在桌面上。已有角色和聊天记录会自动保留。",
            Self::EnUs => "Keep your favorite companions on your desktop. Existing profiles are preserved.",
        }
    }

    pub fn subtitle_upgrade(self, current: &str, target: &str) -> String {
        match self {
            Self::ZhCn => format!("将从 {current} 升级到 {target}，角色档案与聊天记录不受影响。"),
            Self::EnUs => format!("Upgrading from {current} to {target}. Your characters and chat history stay intact."),
        }
    }

    pub fn subtitle_repair(self, current: &str) -> String {
        match self {
            Self::ZhCn => format!("当前已安装 {current}。重新安装可修复程序文件或更新组件偏好。"),
            Self::EnUs => format!("Version {current} is already installed. Reinstall to repair files or adjust options."),
        }
    }

    pub fn subtitle_done(self) -> &'static str {
        match self {
            Self::ZhCn => "Desket 已安装到当前用户目录，现在就可以开始桌面陪伴。",
            Self::EnUs => "Desket is installed for your user account and ready to launch.",
        }
    }

    pub fn subtitle_uninstall(self) -> &'static str {
        match self {
            Self::ZhCn => "将移除 Desket 程序文件、快捷方式和系统关联。本地角色与聊天记录默认保留。",
            Self::EnUs => "Removes Desket application files, shortcuts, and file associations. Local profiles are kept by default.",
        }
    }

    pub fn subtitle_uninstalled(self, purged_profile: bool) -> &'static str {
        match (self, purged_profile) {
            (Self::ZhCn, false) => "Desket 已从这台电脑移除。你的角色与聊天档案仍保存在用户数据目录中。",
            (Self::ZhCn, true) => "Desket 及本地角色与聊天档案已从这台电脑移除。",
            (Self::EnUs, false) => "Desket has been removed. Your character and chat profiles remain safely stored.",
            (Self::EnUs, true) => "Desket and its local profile data have been removed from this PC.",
        }
    }

    pub fn opt_desktop(self) -> &'static str {
        match self {
            Self::ZhCn => "创建桌面快捷方式",
            Self::EnUs => "Create desktop shortcut",
        }
    }

    pub fn opt_packages(self) -> &'static str {
        match self {
            Self::ZhCn => "关联 .petpkg 并显示资源包缩略图",
            Self::EnUs => "Associate .petpkg files & thumbnails",
        }
    }

    pub fn opt_launch(self) -> &'static str {
        match self {
            Self::ZhCn => "完成后打开 Desket",
            Self::EnUs => "Launch Desket when finished",
        }
    }

    pub fn opt_purge_profile(self) -> &'static str {
        match self {
            Self::ZhCn => "同时删除本地角色与聊天档案（不可恢复）",
            Self::EnUs => "Also delete local characters & chat data (irreversible)",
        }
    }

    pub fn drawer_toggle(self) -> &'static str {
        match self {
            Self::ZhCn => "安装位置与高级选项",
            Self::EnUs => "Install location & advanced options",
        }
    }

    pub fn label_install_dir(self) -> &'static str {
        match self {
            Self::ZhCn => "安装目录",
            Self::EnUs => "Destination",
        }
    }

    pub fn btn_browse(self) -> &'static str {
        match self {
            Self::ZhCn => "更改…",
            Self::EnUs => "Browse…",
        }
    }

    pub fn btn_licenses(self) -> &'static str {
        match self {
            Self::ZhCn => "开源许可",
            Self::EnUs => "Notices",
        }
    }

    pub fn btn_install(self) -> &'static str {
        match self {
            Self::ZhCn => "立即安装",
            Self::EnUs => "Install",
        }
    }

    pub fn btn_upgrade(self) -> &'static str {
        match self {
            Self::ZhCn => "立即升级",
            Self::EnUs => "Upgrade",
        }
    }

    pub fn btn_repair(self) -> &'static str {
        match self {
            Self::ZhCn => "重新安装",
            Self::EnUs => "Reinstall",
        }
    }

    pub fn btn_uninstall(self) -> &'static str {
        match self {
            Self::ZhCn => "卸载",
            Self::EnUs => "Uninstall",
        }
    }

    pub fn btn_cancel(self) -> &'static str {
        match self {
            Self::ZhCn => "取消",
            Self::EnUs => "Cancel",
        }
    }

    pub fn btn_canceling(self) -> &'static str {
        match self {
            Self::ZhCn => "正在取消…",
            Self::EnUs => "Canceling…",
        }
    }

    pub fn btn_finish_open(self) -> &'static str {
        match self {
            Self::ZhCn => "打开 Desket",
            Self::EnUs => "Launch Desket",
        }
    }

    pub fn btn_done(self) -> &'static str {
        match self {
            Self::ZhCn => "完成",
            Self::EnUs => "Done",
        }
    }

    pub fn btn_retry(self) -> &'static str {
        match self {
            Self::ZhCn => "重试",
            Self::EnUs => "Retry",
        }
    }

    pub fn btn_back(self) -> &'static str {
        match self {
            Self::ZhCn => "返回",
            Self::EnUs => "Back",
        }
    }

    pub fn btn_close_running(self) -> &'static str {
        match self {
            Self::ZhCn => "关闭 Desket 并继续",
            Self::EnUs => "Close Desket & Continue",
        }
    }

    pub fn btn_open_profile(self) -> &'static str {
        match self {
            Self::ZhCn => "打开档案目录",
            Self::EnUs => "Open Profile Folder",
        }
    }

    pub fn btn_download_webview2(self) -> &'static str {
        match self {
            Self::ZhCn => "获取 WebView2 运行时",
            Self::EnUs => "Get WebView2 Runtime",
        }
    }

    pub fn running_notice_title(self) -> &'static str {
        match self {
            Self::ZhCn => "检测到 Desket 正在运行",
            Self::EnUs => "Desket is currently running",
        }
    }

    pub fn running_notice_body(self) -> &'static str {
        match self {
            Self::ZhCn => "需要先安全退出正在运行的 Desket 才能更新或移除程序文件。",
            Self::EnUs => "Desket needs to close cleanly before files can be updated or removed.",
        }
    }

    pub fn webview2_missing_notice(self) -> &'static str {
        match self {
            Self::ZhCn => "未检测到 Microsoft Edge WebView2 运行时，启动主窗口前需先安装它。",
            Self::EnUs => "Microsoft Edge WebView2 Runtime was not detected. Install it to open Desket.",
        }
    }

    pub fn disk_space_line(self, needed_mb: u64, free_text: Option<String>) -> String {
        match (self, free_text) {
            (Self::ZhCn, Some(free)) => format!("预计占用约 {needed_mb} MB · 可用空间 {free}"),
            (Self::ZhCn, None) => format!("预计占用约 {needed_mb} MB"),
            (Self::EnUs, Some(free)) => format!("Requires ~{needed_mb} MB · {free} available"),
            (Self::EnUs, None) => format!("Requires ~{needed_mb} MB"),
        }
    }

    pub fn stage_preparing(self) -> &'static str {
        match self {
            Self::ZhCn => "正在校验安装环境与归档…",
            Self::EnUs => "Verifying environment and archive…",
        }
    }

    pub fn stage_closing(self) -> &'static str {
        match self {
            Self::ZhCn => "正在安全关闭运行中的 Desket…",
            Self::EnUs => "Closing running Desket cleanly…",
        }
    }

    pub fn stage_extracting(self, percent: u32) -> String {
        match self {
            Self::ZhCn => format!("正在释放程序与运行环境… {percent}%"),
            Self::EnUs => format!("Extracting application files… {percent}%"),
        }
    }

    pub fn stage_swapping(self) -> &'static str {
        match self {
            Self::ZhCn => "正在原子切换安装目录…",
            Self::EnUs => "Finalizing installation directory…",
        }
    }

    pub fn stage_integrating(self) -> &'static str {
        match self {
            Self::ZhCn => "正在配置快捷方式与资源包缩略图…",
            Self::EnUs => "Configuring shortcuts and .petpkg integration…",
        }
    }

    pub fn stage_removing(self, percent: u32) -> String {
        match self {
            Self::ZhCn => format!("正在清理程序文件与登记项… {percent}%"),
            Self::EnUs => format!("Removing files and registrations… {percent}%"),
        }
    }

    pub fn err_running(self) -> &'static str {
        match self {
            Self::ZhCn => "Desket 仍在运行或文件被占用，请先完全退出后再试。",
            Self::EnUs => "Desket is still running or files are locked. Please exit it and try again.",
        }
    }

    pub fn err_unmanaged_dir(self) -> &'static str {
        match self {
            Self::ZhCn => "所选目录已存在其他文件，为避免误删已中止。请选择空目录或专属子目录。",
            Self::EnUs => "The selected folder already contains unmanaged files. Choose an empty folder or subfolder.",
        }
    }

    pub fn err_archive_corrupt(self) -> &'static str {
        match self {
            Self::ZhCn => "安装包校验未通过或已损坏，请重新下载安装包。",
            Self::EnUs => "Installer payload integrity check failed. Please re-download the installer.",
        }
    }

    pub fn err_disk_space(self) -> &'static str {
        match self {
            Self::ZhCn => "目标磁盘可用空间不足，请清理空间或更换安装目录。",
            Self::EnUs => "Not enough free disk space on the target drive.",
        }
    }

    pub fn err_canceled(self) -> &'static str {
        match self {
            Self::ZhCn => "已取消操作，原有文件未受影响。",
            Self::EnUs => "Operation canceled. Existing files were left untouched.",
        }
    }

    pub fn err_generic(self, detail: &str) -> String {
        match self {
            Self::ZhCn => format!("操作未能完成，已自动恢复原状（{detail}）。"),
            Self::EnUs => format!("Operation failed and rolled back cleanly ({detail})."),
        }
    }

    pub fn licenses_heading(self) -> &'static str {
        match self {
            Self::ZhCn => "随附组件与开源许可",
            Self::EnUs => "Bundled Components & Notices",
        }
    }

    pub fn licenses_subtitle(self) -> &'static str {
        match self {
            Self::ZhCn => "完整第三方许可文件位于安装目录的 dist/vendor 与 thumbnail-notices.json。",
            Self::EnUs => "Full notices are installed in dist/vendor and thumbnail-notices.json.",
        }
    }

    pub fn brand_tagline(self) -> &'static str {
        match self {
            Self::ZhCn => "TIME INSIDE STUDIO",
            Self::EnUs => "TIME INSIDE STUDIO",
        }
    }

    pub fn brand_caption(self) -> &'static str {
        match self {
            Self::ZhCn => "桌面陪伴引擎",
            Self::EnUs => "Desktop Companion",
        }
    }

    pub fn pick_folder_title(self) -> &'static str {
        match self {
            Self::ZhCn => "选择 Desket 安装目录",
            Self::EnUs => "Choose Desket Install Folder",
        }
    }
}
