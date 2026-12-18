use crate::{
    archive::EmbeddedArchive,
    engine::{
        is_desket_running_in, run_install, run_uninstall, EngineError, EngineErrorKind,
        InstallRequest, ProgressStage, UninstallRequest,
    },
    i18n::Lang,
    system::{
        default_install_dir, format_bytes, free_disk_bytes, is_webview2_installed, launch_desket,
        open_shell_target, pick_folder, read_installed_state, user_profile_dir, ComGuard,
        WEBVIEW2_DOWNLOAD_URL,
    },
    theme::{animations_enabled, Color, Theme},
};
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::Instant,
};
use windows::{
    core::{w, BOOL, HSTRING, PCWSTR},
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, SIZE, WPARAM},
        Graphics::{
            Direct2D::{
                Common::{D2D1_ALPHA_MODE_PREMULTIPLIED, D2D1_PIXEL_FORMAT, D2D_RECT_F, D2D_SIZE_U},
                D2D1CreateFactory, ID2D1Bitmap, ID2D1Factory, ID2D1HwndRenderTarget,
                D2D1_BITMAP_INTERPOLATION_MODE_LINEAR, D2D1_CAP_STYLE_ROUND, D2D1_DRAW_TEXT_OPTIONS_CLIP,
                D2D1_ELLIPSE, D2D1_FACTORY_TYPE_SINGLE_THREADED, D2D1_HWND_RENDER_TARGET_PROPERTIES,
                D2D1_PRESENT_OPTIONS_NONE, D2D1_RENDER_TARGET_PROPERTIES, D2D1_ROUNDED_RECT,
                D2D1_STROKE_STYLE_PROPERTIES,
            },
            DirectWrite::{
                DWriteCreateFactory, IDWriteFactory, IDWriteTextFormat, DWRITE_FACTORY_TYPE_SHARED,
                DWRITE_FONT_STRETCH_NORMAL, DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_WEIGHT_BOLD,
                DWRITE_FONT_WEIGHT_MEDIUM, DWRITE_FONT_WEIGHT_NORMAL, DWRITE_FONT_WEIGHT_SEMI_BOLD,
                DWRITE_PARAGRAPH_ALIGNMENT_CENTER, DWRITE_PARAGRAPH_ALIGNMENT_NEAR,
                DWRITE_TEXT_ALIGNMENT_CENTER, DWRITE_TEXT_ALIGNMENT_LEADING,
                DWRITE_TEXT_ALIGNMENT_TRAILING, DWRITE_TRIMMING, DWRITE_TRIMMING_GRANULARITY_CHARACTER,
                DWRITE_WORD_WRAPPING_NO_WRAP, DWRITE_WORD_WRAPPING_WRAP,
            },
            Dwm::{
                DwmSetWindowAttribute, DWMWA_USE_IMMERSIVE_DARK_MODE,
                DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
            },
            Dxgi::Common::DXGI_FORMAT_B8G8R8A8_UNORM,
            Gdi::{BeginPaint, EndPaint, InvalidateRect, PAINTSTRUCT},
            Imaging::{
                CLSID_WICImagingFactory, GUID_WICPixelFormat32bppPBGRA, IWICImagingFactory,
                WICBitmapDitherTypeNone, WICBitmapPaletteTypeCustom, WICDecodeMetadataCacheOnLoad,
            },
        },
        System::{
            Com::{CoCreateInstance, CLSCTX_INPROC_SERVER},
            LibraryLoader::GetModuleHandleW,
        },
        UI::{
            HiDpi::GetDpiForWindow,
            Input::KeyboardAndMouse::{
                GetKeyState, ReleaseCapture, SetCapture, TrackMouseEvent, TME_LEAVE,
                TRACKMOUSEEVENT, VK_ESCAPE, VK_RETURN, VK_SHIFT, VK_SPACE, VK_TAB,
            },
            Shell::SHCreateMemStream,
            Controls::WM_MOUSELEAVE,
            WindowsAndMessaging::{
                CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetClientRect,
                GetMessageW, GetSystemMetrics, GetWindowLongPtrW, KillTimer,
                LoadCursorW, LoadIconW, PostMessageW, PostQuitMessage, RegisterClassExW,
                SendMessageW, SetCursor, SetTimer, SetWindowLongPtrW, SetWindowPos, ShowWindow,
                TranslateMessage, CS_HREDRAW, CS_VREDRAW, GWLP_USERDATA, HTCAPTION, IDC_ARROW,
                IDC_HAND, MSG, SM_CXSCREEN, SM_CYSCREEN, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOZORDER,
                SW_MINIMIZE, SW_SHOW, WM_APP, WM_CLOSE, WM_DESTROY, WM_DPICHANGED, WM_ERASEBKGND,
                WM_KEYDOWN, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MOUSEMOVE,
                WM_MOUSEWHEEL, WM_NCLBUTTONDOWN, WM_PAINT, WM_SETCURSOR, WM_SETTINGCHANGE,
                WM_SIZE, WM_TIMER, WNDCLASSEXW, WS_CLIPCHILDREN, WS_EX_APPWINDOW, WS_MINIMIZEBOX,
                WS_POPUP, WS_SYSMENU,
            },
        },
    },
};

use windows_numerics::Vector2 as D2D_POINT_2F;

const ICON_PNG: &[u8] = include_bytes!("../../../assets/icon.png");

const WIN_WIDTH: f32 = 640.0;
const WIN_HEIGHT_COMPACT: f32 = 416.0;
const WIN_HEIGHT_EXPANDED: f32 = 504.0;
const LEFT_PANEL_WIDTH: f32 = 232.0;

const WM_WORKER_PROGRESS: u32 = WM_APP + 10;
const WM_WORKER_DONE: u32 = WM_APP + 11;
const ANIM_TIMER_ID: usize = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppMode {
    Install,
    Upgrade,
    Repair,
    Uninstall,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Screen {
    Ready,
    Licenses,
    Working,
    Done,
    Error,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ControlId {
    Minimize,
    Close,
    CheckDesktop,
    CheckPackages,
    CheckLaunch,
    CheckPurgeProfile,
    ToggleDrawer,
    BrowseDir,
    OpenLicenses,
    OpenProfile,
    DownloadWebView2,
    PrimaryAction,
    SecondaryAction,
}

struct HitBox {
    id: ControlId,
    rect: D2D_RECT_F,
    focusable: bool,
    hand_cursor: bool,
}

#[derive(Default)]
struct SharedWorkerState {
    progress: f32,
    stage: Option<ProgressStage>,
    result: Option<Result<(), EngineError>>,
}

pub struct UiConfig {
    pub lang: Lang,
    pub archive: Option<EmbeddedArchive>,
    pub install_id: String,
    pub version: String,
    pub initial_dir: PathBuf,
    pub desktop_shortcut: bool,
    pub packages_assoc: bool,
    pub launch_after: bool,
    pub wait_pid: Option<u32>,
    pub uninstall_mode: bool,
}

struct Gfx {
    d2d: ID2D1Factory,
    dwrite: IDWriteFactory,
    rt: Option<ID2D1HwndRenderTarget>,
    icon: Option<ID2D1Bitmap>,
    fmt_brand_title: IDWriteTextFormat,
    fmt_brand_sub: IDWriteTextFormat,
    fmt_brand_footer: IDWriteTextFormat,
    fmt_heading: IDWriteTextFormat,
    fmt_pill: IDWriteTextFormat,
    fmt_body: IDWriteTextFormat,
    fmt_body_bold: IDWriteTextFormat,
    fmt_caption: IDWriteTextFormat,
    fmt_caption_right: IDWriteTextFormat,
    fmt_btn: IDWriteTextFormat,
    fmt_btn_sm: IDWriteTextFormat,
    fmt_mono: IDWriteTextFormat,
}

impl Gfx {
    fn new() -> Result<Self, String> {
        unsafe {
            let d2d: ID2D1Factory = D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, None)
                .map_err(|e| format!("D2D1CreateFactory: {e}"))?;
            let dwrite: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)
                .map_err(|e| format!("DWriteCreateFactory: {e}"))?;

            let make_fmt = |family: PCWSTR,
                            weight: windows::Win32::Graphics::DirectWrite::DWRITE_FONT_WEIGHT,
                            size: f32,
                            align: windows::Win32::Graphics::DirectWrite::DWRITE_TEXT_ALIGNMENT,
                            valign: windows::Win32::Graphics::DirectWrite::DWRITE_PARAGRAPH_ALIGNMENT,
                            wrap: bool|
             -> Result<IDWriteTextFormat, String> {
                let fmt = dwrite
                    .CreateTextFormat(
                        family,
                        None,
                        weight,
                        DWRITE_FONT_STYLE_NORMAL,
                        DWRITE_FONT_STRETCH_NORMAL,
                        size,
                        w!("zh-CN"),
                    )
                    .map_err(|e| format!("CreateTextFormat: {e}"))?;
                let _ = fmt.SetTextAlignment(align);
                let _ = fmt.SetParagraphAlignment(valign);
                let _ = fmt.SetWordWrapping(if wrap {
                    DWRITE_WORD_WRAPPING_WRAP
                } else {
                    DWRITE_WORD_WRAPPING_NO_WRAP
                });
                if !wrap {
                    let trimming = DWRITE_TRIMMING {
                        granularity: DWRITE_TRIMMING_GRANULARITY_CHARACTER,
                        delimiter: 0,
                        delimiterCount: 0,
                    };
                    let _ = fmt.SetTrimming(&trimming, None);
                }
                Ok(fmt)
            };

            let ui_font = w!("Microsoft YaHei UI");
            let brand_font = w!("Segoe UI");

            Ok(Self {
                fmt_brand_title: make_fmt(
                    brand_font,
                    DWRITE_FONT_WEIGHT_BOLD,
                    24.0,
                    DWRITE_TEXT_ALIGNMENT_CENTER,
                    DWRITE_PARAGRAPH_ALIGNMENT_CENTER,
                    false,
                )?,
                fmt_brand_sub: make_fmt(
                    ui_font,
                    DWRITE_FONT_WEIGHT_NORMAL,
                    12.0,
                    DWRITE_TEXT_ALIGNMENT_CENTER,
                    DWRITE_PARAGRAPH_ALIGNMENT_CENTER,
                    false,
                )?,
                fmt_brand_footer: make_fmt(
                    brand_font,
                    DWRITE_FONT_WEIGHT_SEMI_BOLD,
                    10.0,
                    DWRITE_TEXT_ALIGNMENT_CENTER,
                    DWRITE_PARAGRAPH_ALIGNMENT_CENTER,
                    false,
                )?,
                fmt_heading: make_fmt(
                    ui_font,
                    DWRITE_FONT_WEIGHT_SEMI_BOLD,
                    20.0,
                    DWRITE_TEXT_ALIGNMENT_LEADING,
                    DWRITE_PARAGRAPH_ALIGNMENT_CENTER,
                    false,
                )?,
                fmt_pill: make_fmt(
                    brand_font,
                    DWRITE_FONT_WEIGHT_SEMI_BOLD,
                    11.5,
                    DWRITE_TEXT_ALIGNMENT_CENTER,
                    DWRITE_PARAGRAPH_ALIGNMENT_CENTER,
                    false,
                )?,
                fmt_body: make_fmt(
                    ui_font,
                    DWRITE_FONT_WEIGHT_NORMAL,
                    13.0,
                    DWRITE_TEXT_ALIGNMENT_LEADING,
                    DWRITE_PARAGRAPH_ALIGNMENT_NEAR,
                    true,
                )?,
                fmt_body_bold: make_fmt(
                    ui_font,
                    DWRITE_FONT_WEIGHT_SEMI_BOLD,
                    13.0,
                    DWRITE_TEXT_ALIGNMENT_LEADING,
                    DWRITE_PARAGRAPH_ALIGNMENT_CENTER,
                    false,
                )?,
                fmt_caption: make_fmt(
                    ui_font,
                    DWRITE_FONT_WEIGHT_NORMAL,
                    11.5,
                    DWRITE_TEXT_ALIGNMENT_LEADING,
                    DWRITE_PARAGRAPH_ALIGNMENT_CENTER,
                    false,
                )?,
                fmt_caption_right: make_fmt(
                    brand_font,
                    DWRITE_FONT_WEIGHT_MEDIUM,
                    11.5,
                    DWRITE_TEXT_ALIGNMENT_TRAILING,
                    DWRITE_PARAGRAPH_ALIGNMENT_CENTER,
                    false,
                )?,
                fmt_btn: make_fmt(
                    ui_font,
                    DWRITE_FONT_WEIGHT_SEMI_BOLD,
                    13.5,
                    DWRITE_TEXT_ALIGNMENT_CENTER,
                    DWRITE_PARAGRAPH_ALIGNMENT_CENTER,
                    false,
                )?,
                fmt_btn_sm: make_fmt(
                    ui_font,
                    DWRITE_FONT_WEIGHT_MEDIUM,
                    12.0,
                    DWRITE_TEXT_ALIGNMENT_CENTER,
                    DWRITE_PARAGRAPH_ALIGNMENT_CENTER,
                    false,
                )?,
                fmt_mono: make_fmt(
                    w!("Consolas"),
                    DWRITE_FONT_WEIGHT_NORMAL,
                    11.0,
                    DWRITE_TEXT_ALIGNMENT_LEADING,
                    DWRITE_PARAGRAPH_ALIGNMENT_NEAR,
                    true,
                )?,
                d2d,
                dwrite,
                rt: None,
                icon: None,
            })
        }
    }

    fn ensure_target(&mut self, hwnd: HWND, dpi: f32) -> Option<&ID2D1HwndRenderTarget> {
        if self.rt.is_none() {
            unsafe {
                let mut rc = RECT::default();
                let _ = GetClientRect(hwnd, &mut rc);
                let size = D2D_SIZE_U {
                    width: (rc.right - rc.left).max(1) as u32,
                    height: (rc.bottom - rc.top).max(1) as u32,
                };
                let rt_props = D2D1_RENDER_TARGET_PROPERTIES {
                    pixelFormat: D2D1_PIXEL_FORMAT {
                        format: DXGI_FORMAT_B8G8R8A8_UNORM,
                        alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED,
                    },
                    dpiX: dpi,
                    dpiY: dpi,
                    ..Default::default()
                };
                let hwnd_props = D2D1_HWND_RENDER_TARGET_PROPERTIES {
                    hwnd,
                    pixelSize: size,
                    presentOptions: D2D1_PRESENT_OPTIONS_NONE,
                };
                if let Ok(rt) = self.d2d.CreateHwndRenderTarget(&rt_props, &hwnd_props) {
                    self.icon = load_png_bitmap(&rt, ICON_PNG);
                    self.rt = Some(rt);
                }
            }
        }
        self.rt.as_ref()
    }

    fn discard_target(&mut self) {
        self.icon = None;
        self.rt = None;
    }
}

fn load_png_bitmap(rt: &ID2D1HwndRenderTarget, png_bytes: &[u8]) -> Option<ID2D1Bitmap> {
    unsafe {
        let wic: IWICImagingFactory =
            CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER).ok()?;
        let stream = SHCreateMemStream(Some(png_bytes))?;
        let decoder = wic
            .CreateDecoderFromStream(&stream, std::ptr::null(), WICDecodeMetadataCacheOnLoad)
            .ok()?;
        let frame = decoder.GetFrame(0).ok()?;
        let converter = wic.CreateFormatConverter().ok()?;
        converter
            .Initialize(
                &frame,
                &GUID_WICPixelFormat32bppPBGRA,
                WICBitmapDitherTypeNone,
                None,
                0.0,
                WICBitmapPaletteTypeCustom,
            )
            .ok()?;
        rt.CreateBitmapFromWicBitmap(&converter, None).ok()
    }
}

struct AppState {
    hwnd: HWND,
    dpi: f32,
    theme: Theme,
    lang: Lang,
    mode: AppMode,
    screen: Screen,
    archive: Option<EmbeddedArchive>,
    install_id: String,
    target_version: String,
    installed_version: Option<String>,
    install_dir: PathBuf,
    desktop_shortcut: bool,
    packages_assoc: bool,
    launch_after: bool,
    purge_profile: bool,
    wait_pid: Option<u32>,
    drawer_open: bool,
    current_height: f32,
    target_height: f32,
    running_detected: bool,
    webview2_ok: bool,
    display_progress: f32,
    target_progress: f32,
    stage_text: String,
    error: Option<EngineError>,
    cancel_flag: Arc<AtomicBool>,
    canceling: bool,
    shared: Arc<Mutex<SharedWorkerState>>,
    hovered: Option<ControlId>,
    pressed: Option<ControlId>,
    focused: Option<ControlId>,
    tracking_mouse: bool,
    hit_boxes: Vec<HitBox>,
    anim_started: Instant,
    timer_active: bool,
    animations_ok: bool,
    license_scroll: f32,
    exit_code: i32,
    gfx: Gfx,
}

impl AppState {
    fn new(hwnd: HWND, cfg: UiConfig) -> Result<Self, String> {
        let installed = read_installed_state(&cfg.install_id);
        let mode = if cfg.uninstall_mode {
            AppMode::Uninstall
        } else {
            match installed.version.as_deref() {
                None => AppMode::Install,
                Some(v) if v == cfg.version => AppMode::Repair,
                Some(_) => AppMode::Upgrade,
            }
        };
        let dpi = unsafe { GetDpiForWindow(hwnd) }.max(96) as f32;
        let running_detected = is_desket_running_in(&cfg.initial_dir);
        let webview2_ok = if cfg.uninstall_mode {
            true
        } else {
            is_webview2_installed()
        };
        let theme = Theme::current();
        let gfx = Gfx::new()?;

        Ok(Self {
            hwnd,
            dpi,
            theme,
            lang: cfg.lang,
            mode,
            screen: Screen::Ready,
            archive: cfg.archive,
            install_id: cfg.install_id,
            target_version: cfg.version,
            installed_version: installed.version,
            install_dir: cfg.initial_dir,
            desktop_shortcut: cfg.desktop_shortcut,
            packages_assoc: cfg.packages_assoc,
            launch_after: cfg.launch_after,
            purge_profile: false,
            wait_pid: cfg.wait_pid,
            drawer_open: false,
            current_height: WIN_HEIGHT_COMPACT,
            target_height: WIN_HEIGHT_COMPACT,
            running_detected,
            webview2_ok,
            display_progress: 0.0,
            target_progress: 0.0,
            stage_text: String::new(),
            error: None,
            cancel_flag: Arc::new(AtomicBool::new(false)),
            canceling: false,
            shared: Arc::new(Mutex::new(SharedWorkerState::default())),
            hovered: None,
            pressed: None,
            focused: None,
            tracking_mouse: false,
            hit_boxes: Vec::new(),
            anim_started: Instant::now(),
            timer_active: false,
            animations_ok: animations_enabled(),
            license_scroll: 0.0,
            exit_code: 1,
            gfx,
        })
    }

    fn apply_dwm(&self) {
        unsafe {
            let dark = BOOL::from(self.theme.dark);
            let _ = DwmSetWindowAttribute(
                self.hwnd,
                DWMWA_USE_IMMERSIVE_DARK_MODE,
                (&raw const dark).cast(),
                std::mem::size_of::<BOOL>() as u32,
            );
            let corner = DWMWCP_ROUND;
            let _ = DwmSetWindowAttribute(
                self.hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                (&raw const corner).cast(),
                std::mem::size_of_val(&corner) as u32,
            );
        }
    }

    fn scale(&self) -> f32 {
        self.dpi / 96.0
    }

    fn invalidate(&self) {
        unsafe {
            let _ = InvalidateRect(Some(self.hwnd), None, false);
        }
    }

    fn ensure_timer(&mut self) {
        let needs_timer = self.screen == Screen::Working
            || (self.current_height - self.target_height).abs() > 0.4
            || (self.display_progress - self.target_progress).abs() > 0.002;
        if needs_timer && !self.timer_active {
            unsafe {
                SetTimer(Some(self.hwnd), ANIM_TIMER_ID, 16, None);
            }
            self.timer_active = true;
        } else if !needs_timer && self.timer_active {
            unsafe {
                let _ = KillTimer(Some(self.hwnd), ANIM_TIMER_ID);
            }
            self.timer_active = false;
        }
    }

    fn sync_window_height(&mut self) {
        let want = if self.screen == Screen::Ready && self.mode != AppMode::Uninstall && self.drawer_open {
            WIN_HEIGHT_EXPANDED
        } else {
            WIN_HEIGHT_COMPACT
        };
        self.target_height = want;
        if !self.animations_ok {
            self.current_height = want;
            self.apply_window_size();
        }
        self.ensure_timer();
    }

    fn apply_window_size(&mut self) {
        let px_w = (WIN_WIDTH * self.scale()).round() as i32;
        let px_h = (self.current_height * self.scale()).round() as i32;
        unsafe {
            let _ = SetWindowPos(
                self.hwnd,
                None,
                0,
                0,
                px_w,
                px_h,
                SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
    }

    fn tick_animation(&mut self) {
        let mut changed = false;
        if (self.current_height - self.target_height).abs() > 0.4 {
            self.current_height += (self.target_height - self.current_height) * 0.28;
            if (self.current_height - self.target_height).abs() <= 0.4 {
                self.current_height = self.target_height;
            }
            self.apply_window_size();
            changed = true;
        }
        if (self.display_progress - self.target_progress).abs() > 0.002 {
            self.display_progress += (self.target_progress - self.display_progress) * 0.22;
            if (self.display_progress - self.target_progress).abs() <= 0.002 {
                self.display_progress = self.target_progress;
            }
            changed = true;
        }
        if self.screen == Screen::Working && self.animations_ok {
            changed = true;
        }
        if changed {
            self.invalidate();
        }
        self.ensure_timer();
    }

    fn start_work(&mut self, close_running: bool) {
        self.screen = Screen::Working;
        self.error = None;
        self.canceling = false;
        self.cancel_flag.store(false, Ordering::Relaxed);
        self.display_progress = 0.02;
        self.target_progress = 0.02;
        self.stage_text = self.lang.stage_preparing().to_string();
        self.hovered = None;
        self.pressed = None;
        self.focused = None;
        self.sync_window_height();
        self.ensure_timer();
        self.invalidate();

        let hwnd_raw = self.hwnd.0 as usize;
        let cancel = Arc::clone(&self.cancel_flag);
        let shared = Arc::clone(&self.shared);
        if let Ok(mut guard) = shared.lock() {
            guard.progress = 0.02;
            guard.stage = Some(ProgressStage::Preparing);
            guard.result = None;
        }

        if self.mode == AppMode::Uninstall {
            let req = UninstallRequest {
                install_id: self.install_id.clone(),
                install_dir: self.install_dir.clone(),
                purge_profile: self.purge_profile,
                close_running,
                wait_pid: self.wait_pid,
                self_cleanup: true,
            };
            thread::spawn(move || {
                let _com = ComGuard::init();
                let res = run_uninstall(&req, |p, stage| {
                    if let Ok(mut guard) = shared.lock() {
                        guard.progress = p;
                        guard.stage = Some(stage);
                    }
                    unsafe {
                        let _ = PostMessageW(
                            Some(HWND(hwnd_raw as _)),
                            WM_WORKER_PROGRESS,
                            WPARAM(0),
                            LPARAM(0),
                        );
                    }
                });
                if let Ok(mut guard) = shared.lock() {
                    guard.result = Some(res);
                }
                unsafe {
                    let _ = PostMessageW(
                        Some(HWND(hwnd_raw as _)),
                        WM_WORKER_DONE,
                        WPARAM(0),
                        LPARAM(0),
                    );
                }
            });
        } else {
            let Some(archive) = self.archive.clone() else {
                return;
            };
            let req = InstallRequest {
                install_dir: self.install_dir.clone(),
                desktop_shortcut: self.desktop_shortcut,
                packages_assoc: self.packages_assoc,
                close_running,
                wait_pid: self.wait_pid,
            };
            thread::spawn(move || {
                let _com = ComGuard::init();
                let res = run_install(&archive, &req, &cancel, |p, stage| {
                    if let Ok(mut guard) = shared.lock() {
                        guard.progress = p;
                        guard.stage = Some(stage);
                    }
                    unsafe {
                        let _ = PostMessageW(
                            Some(HWND(hwnd_raw as _)),
                            WM_WORKER_PROGRESS,
                            WPARAM(0),
                            LPARAM(0),
                        );
                    }
                });
                if let Ok(mut guard) = shared.lock() {
                    guard.result = Some(res);
                }
                unsafe {
                    let _ = PostMessageW(
                        Some(HWND(hwnd_raw as _)),
                        WM_WORKER_DONE,
                        WPARAM(0),
                        LPARAM(0),
                    );
                }
            });
        }
    }

    fn on_worker_progress(&mut self) {
        if let Ok(guard) = self.shared.lock() {
            self.target_progress = guard.progress;
            if !self.animations_ok {
                self.display_progress = guard.progress;
            }
            if let Some(stage) = &guard.stage {
                self.stage_text = match stage {
                    ProgressStage::Preparing => self.lang.stage_preparing().to_string(),
                    ProgressStage::ClosingRunning => self.lang.stage_closing().to_string(),
                    ProgressStage::Extracting(pct) => self.lang.stage_extracting(*pct),
                    ProgressStage::Swapping => self.lang.stage_swapping().to_string(),
                    ProgressStage::Integrating => self.lang.stage_integrating().to_string(),
                    ProgressStage::Removing(pct) => self.lang.stage_removing(*pct),
                };
            }
        }
        self.ensure_timer();
        self.invalidate();
    }

    fn on_worker_done(&mut self) {
        let outcome = self.shared.lock().ok().and_then(|mut g| g.result.take());
        match outcome {
            Some(Ok(())) => {
                self.screen = Screen::Done;
                self.display_progress = 1.0;
                self.target_progress = 1.0;
                self.exit_code = 0;
                self.running_detected = false;
                if self.mode != AppMode::Uninstall {
                    self.webview2_ok = is_webview2_installed();
                }
            }
            Some(Err(err)) => {
                if err.kind == EngineErrorKind::Canceled {
                    self.screen = Screen::Ready;
                    self.error = None;
                    self.canceling = false;
                    self.running_detected = is_desket_running_in(&self.install_dir);
                } else {
                    self.exit_code = err.exit_code();
                    self.running_detected = err.kind == EngineErrorKind::RunningProcess;
                    self.error = Some(err);
                    self.screen = Screen::Error;
                }
            }
            None => {}
        }
        self.hovered = None;
        self.pressed = None;
        self.focused = None;
        self.sync_window_height();
        self.ensure_timer();
        self.invalidate();
    }

    fn activate_control(&mut self, id: ControlId) {
        match id {
            ControlId::Minimize => unsafe {
                let _ = ShowWindow(self.hwnd, SW_MINIMIZE);
            },
            ControlId::Close => {
                self.request_close();
            }
            ControlId::CheckDesktop => {
                self.desktop_shortcut = !self.desktop_shortcut;
                self.invalidate();
            }
            ControlId::CheckPackages => {
                self.packages_assoc = !self.packages_assoc;
                self.invalidate();
            }
            ControlId::CheckLaunch => {
                self.launch_after = !self.launch_after;
                self.invalidate();
            }
            ControlId::CheckPurgeProfile => {
                self.purge_profile = !self.purge_profile;
                self.invalidate();
            }
            ControlId::ToggleDrawer => {
                self.drawer_open = !self.drawer_open;
                self.sync_window_height();
                self.invalidate();
            }
            ControlId::BrowseDir => {
                let title = self.lang.pick_folder_title();
                if let Some(chosen) = pick_folder(self.hwnd, title, Some(&self.install_dir)) {
                    let chosen = if chosen
                        .file_name()
                        .map(|n| n.to_string_lossy().eq_ignore_ascii_case(&self.install_id))
                        .unwrap_or(false)
                    {
                        chosen
                    } else if chosen.exists()
                        && std::fs::read_dir(&chosen)
                            .map(|mut it| it.next().is_some())
                            .unwrap_or(false)
                    {
                        chosen.join(&self.install_id)
                    } else {
                        chosen
                    };
                    self.install_dir = chosen;
                    self.running_detected = is_desket_running_in(&self.install_dir);
                    self.invalidate();
                }
            }
            ControlId::OpenLicenses => {
                self.license_scroll = 0.0;
                self.screen = Screen::Licenses;
                self.sync_window_height();
                self.invalidate();
            }
            ControlId::OpenProfile => {
                if let Some(profile) = user_profile_dir() {
                    let target = if profile.exists() {
                        profile
                    } else {
                        profile.parent().map(Path::to_path_buf).unwrap_or(profile)
                    };
                    open_shell_target(&target.to_string_lossy());
                }
            }
            ControlId::DownloadWebView2 => {
                open_shell_target(WEBVIEW2_DOWNLOAD_URL);
            }
            ControlId::PrimaryAction => match self.screen {
                Screen::Ready => {
                    self.running_detected = is_desket_running_in(&self.install_dir);
                    self.start_work(self.running_detected);
                }
                Screen::Done => {
                    if self.mode != AppMode::Uninstall && self.launch_after {
                        let _ = launch_desket(&self.install_dir);
                    }
                    self.exit_code = 0;
                    unsafe {
                        let _ = DestroyWindow(self.hwnd);
                    }
                }
                Screen::Error => {
                    let close_running = self
                        .error
                        .as_ref()
                        .map(|e| e.kind == EngineErrorKind::RunningProcess)
                        .unwrap_or(false);
                    self.start_work(close_running);
                }
                Screen::Licenses => {
                    self.screen = Screen::Ready;
                    self.sync_window_height();
                    self.invalidate();
                }
                Screen::Working => {}
            },
            ControlId::SecondaryAction => match self.screen {
                Screen::Ready => {
                    self.exit_code = 1;
                    unsafe {
                        let _ = DestroyWindow(self.hwnd);
                    }
                }
                Screen::Working => {
                    if self.mode != AppMode::Uninstall && self.target_progress < 0.86 {
                        self.canceling = true;
                        self.cancel_flag.store(true, Ordering::Relaxed);
                        self.invalidate();
                    }
                }
                Screen::Error | Screen::Licenses => {
                    self.screen = Screen::Ready;
                    self.error = None;
                    self.running_detected = is_desket_running_in(&self.install_dir);
                    self.sync_window_height();
                    self.invalidate();
                }
                Screen::Done => {
                    self.exit_code = 0;
                    unsafe {
                        let _ = DestroyWindow(self.hwnd);
                    }
                }
            },
        }
    }

    fn request_close(&mut self) {
        match self.screen {
            Screen::Working => {
                if self.mode != AppMode::Uninstall && self.target_progress < 0.86 {
                    self.canceling = true;
                    self.cancel_flag.store(true, Ordering::Relaxed);
                    self.invalidate();
                }
            }
            Screen::Done => {
                self.exit_code = 0;
                unsafe {
                    let _ = DestroyWindow(self.hwnd);
                }
            }
            _ => {
                self.exit_code = 1;
                unsafe {
                    let _ = DestroyWindow(self.hwnd);
                }
            }
        }
    }

    fn hit_test(&self, x_dip: f32, y_dip: f32) -> Option<ControlId> {
        for box_item in self.hit_boxes.iter().rev() {
            let r = box_item.rect;
            if x_dip >= r.left && x_dip <= r.right && y_dip >= r.top && y_dip <= r.bottom {
                return Some(box_item.id);
            }
        }
        None
    }

    fn paint(&mut self) {
        let hwnd = self.hwnd;
        let dpi = self.dpi;
        let theme = self.theme;
        let height = self.current_height;

        if self.gfx.ensure_target(hwnd, dpi).is_none() {
            return;
        }
        self.hit_boxes.clear();

        // Snapshot needed immutable info so we can borrow gfx cleanly during drawing.
        let hit_boxes_ptr = &mut self.hit_boxes as *mut Vec<HitBox>;

        let rt = self.gfx.rt.as_ref().unwrap().clone();
        unsafe {
            rt.BeginDraw();
            rt.Clear(Some(&theme.canvas.d2d()));

            // 1. Left Warm-Paper Brand Panel
            draw_brand_panel(
                &rt,
                &self.gfx,
                &theme,
                self.lang,
                height,
                self.screen == Screen::Working && self.animations_ok,
                self.anim_started.elapsed().as_secs_f32(),
            );

            // 2. Window Chrome (Minimize / Close)
            let min_rect = rect(WIN_WIDTH - 76.0, 6.0, WIN_WIDTH - 42.0, 34.0);
            let close_rect = rect(WIN_WIDTH - 40.0, 6.0, WIN_WIDTH - 6.0, 34.0);
            (*hit_boxes_ptr).push(HitBox {
                id: ControlId::Minimize,
                rect: min_rect,
                focusable: false,
                hand_cursor: true,
            });
            (*hit_boxes_ptr).push(HitBox {
                id: ControlId::Close,
                rect: close_rect,
                focusable: false,
                hand_cursor: true,
            });
            draw_chrome_button(
                &rt,
                &theme,
                min_rect,
                false,
                self.hovered == Some(ControlId::Minimize),
                self.pressed == Some(ControlId::Minimize),
                true,
            );
            let close_enabled = self.screen != Screen::Working
                || (self.mode != AppMode::Uninstall && self.target_progress < 0.86);
            draw_chrome_button(
                &rt,
                &theme,
                close_rect,
                true,
                self.hovered == Some(ControlId::Close),
                self.pressed == Some(ControlId::Close),
                close_enabled,
            );

            // 3. Right Content Area
            let rx = LEFT_PANEL_WIDTH + 28.0;
            let rw = WIN_WIDTH - LEFT_PANEL_WIDTH - 56.0;

            let heading = match (self.screen, self.mode) {
                (Screen::Licenses, _) => self.lang.licenses_heading(),
                (Screen::Working, AppMode::Uninstall) => self.lang.heading_uninstalling(),
                (Screen::Working, _) => self.lang.heading_installing(),
                (Screen::Done, AppMode::Uninstall) => self.lang.heading_uninstalled(),
                (Screen::Done, _) => self.lang.heading_done(),
                (Screen::Error, _) => self.lang.heading_failed(),
                (Screen::Ready, AppMode::Install) => self.lang.heading_install(),
                (Screen::Ready, AppMode::Upgrade) => self.lang.heading_upgrade(),
                (Screen::Ready, AppMode::Repair) => self.lang.heading_repair(),
                (Screen::Ready, AppMode::Uninstall) => self.lang.heading_uninstall(),
            };

            let pill_text = if self.screen == Screen::Licenses {
                None
            } else {
                match (self.mode, self.installed_version.as_deref()) {
                    (AppMode::Upgrade, Some(old)) => {
                        let pair = format!("{} → {}", short_ver(old), short_ver(&self.target_version));
                        let pair_w = measure_text_width(&self.gfx.dwrite, &pair, &self.gfx.fmt_pill);
                        if pair_w + 20.0 <= 172.0 {
                            Some(pair)
                        } else {
                            Some(format!("↗ {}", short_ver(&self.target_version)))
                        }
                    }
                    (AppMode::Uninstall, Some(v)) => Some(format!("v{}", short_ver(v))),
                    _ => Some(format!("v{}", short_ver(&self.target_version))),
                }
            };

            let pill_w = pill_text
                .as_ref()
                .map(|s| {
                    let text_w = measure_text_width(&self.gfx.dwrite, s, &self.gfx.fmt_pill);
                    (text_w + 20.0).clamp(58.0, 176.0)
                })
                .unwrap_or(0.0);
            draw_text(
                &rt,
                heading,
                &self.gfx.fmt_heading,
                rect(rx, 42.0, rx + rw - pill_w - 8.0, 72.0),
                theme.text,
            );

            if let Some(pill) = pill_text {
                let pr = rect(rx + rw - pill_w, 46.0, rx + rw, 68.0);
                fill_round_rect(&rt, pr, 11.0, theme.pill_bg);
                draw_text(
                    &rt,
                    &pill,
                    &self.gfx.fmt_pill,
                    rect(pr.left + 8.0, pr.top, pr.right - 8.0, pr.bottom),
                    theme.pill_fg,
                );
            }

            let subtitle = match (self.screen, self.mode) {
                (Screen::Licenses, _) => self.lang.licenses_subtitle().to_string(),
                (Screen::Ready, AppMode::Install) => self.lang.subtitle_install().to_string(),
                (Screen::Ready, AppMode::Upgrade) => self.lang.subtitle_upgrade(
                    self.installed_version.as_deref().unwrap_or(""),
                    &self.target_version,
                ),
                (Screen::Ready, AppMode::Repair) => self
                    .lang
                    .subtitle_repair(self.installed_version.as_deref().unwrap_or(&self.target_version)),
                (Screen::Ready, AppMode::Uninstall) => self.lang.subtitle_uninstall().to_string(),
                (Screen::Done, AppMode::Uninstall) => {
                    self.lang.subtitle_uninstalled(self.purge_profile).to_string()
                }
                (Screen::Done, _) => self.lang.subtitle_done().to_string(),
                (Screen::Working, _) => self.install_dir.to_string_lossy().to_string(),
                (Screen::Error, _) => self.install_dir.to_string_lossy().to_string(),
            };
            draw_text(
                &rt,
                &subtitle,
                &self.gfx.fmt_body,
                rect(rx, 77.0, rx + rw, 118.0),
                theme.text_muted,
            );

            // Body by screen
            let btn_top = height - 60.0;
            let btn_bottom = height - 22.0;

            match self.screen {
                Screen::Ready if self.mode != AppMode::Uninstall => {
                    // Option Card (2 rows)
                    let card_r = rect(rx, 126.0, rx + rw, 206.0);
                    fill_round_rect(&rt, card_r, 10.0, theme.card);
                    stroke_round_rect(&rt, card_r, 10.0, theme.card_border, 1.0);
                    draw_line(
                        &rt,
                        rx + 14.0,
                        166.0,
                        rx + rw - 14.0,
                        166.0,
                        theme.card_border,
                        1.0,
                    );

                    let row1 = rect(rx + 2.0, 127.0, rx + rw - 2.0, 165.0);
                    let row2 = rect(rx + 2.0, 167.0, rx + rw - 2.0, 205.0);
                    (*hit_boxes_ptr).push(HitBox {
                        id: ControlId::CheckDesktop,
                        rect: row1,
                        focusable: true,
                        hand_cursor: true,
                    });
                    (*hit_boxes_ptr).push(HitBox {
                        id: ControlId::CheckPackages,
                        rect: row2,
                        focusable: true,
                        hand_cursor: true,
                    });
                    draw_checkbox_row(
                        &rt,
                        &self.gfx,
                        &theme,
                        row1,
                        self.lang.opt_desktop(),
                        self.desktop_shortcut,
                        self.hovered == Some(ControlId::CheckDesktop),
                        self.focused == Some(ControlId::CheckDesktop),
                        false,
                    );
                    draw_checkbox_row(
                        &rt,
                        &self.gfx,
                        &theme,
                        row2,
                        self.lang.opt_packages(),
                        self.packages_assoc,
                        self.hovered == Some(ControlId::CheckPackages),
                        self.focused == Some(ControlId::CheckPackages),
                        false,
                    );

                    // Collapsible Drawer Toggle + Notices link
                    let toggle_r = rect(rx, 218.0, rx + 230.0, 244.0);
                    let notices_r = rect(rx + rw - 76.0, 218.0, rx + rw, 244.0);
                    (*hit_boxes_ptr).push(HitBox {
                        id: ControlId::ToggleDrawer,
                        rect: toggle_r,
                        focusable: true,
                        hand_cursor: true,
                    });
                    (*hit_boxes_ptr).push(HitBox {
                        id: ControlId::OpenLicenses,
                        rect: notices_r,
                        focusable: true,
                        hand_cursor: true,
                    });
                    let arrow = if self.drawer_open { "▾" } else { "▸" };
                    let toggle_label = format!("{arrow}  {}", self.lang.drawer_toggle());
                    let toggle_color = if self.hovered == Some(ControlId::ToggleDrawer) {
                        theme.primary
                    } else {
                        theme.text_secondary
                    };
                    draw_text(
                        &rt,
                        &toggle_label,
                        &self.gfx.fmt_body_bold,
                        toggle_r,
                        toggle_color,
                    );
                    if self.focused == Some(ControlId::ToggleDrawer) {
                        stroke_round_rect(&rt, toggle_r, 6.0, theme.focus_ring, 1.5);
                    }
                    let notices_color = if self.hovered == Some(ControlId::OpenLicenses) {
                        theme.primary_hover
                    } else {
                        theme.primary
                    };
                    draw_text(
                        &rt,
                        self.lang.btn_licenses(),
                        &self.gfx.fmt_caption_right,
                        notices_r,
                        notices_color,
                    );

                    let needed_mb = self
                        .archive
                        .as_ref()
                        .map(|a| (a.manifest.total_uncompressed_bytes / (1024 * 1024)).max(1))
                        .unwrap_or(150);
                    let free_str = free_disk_bytes(&self.install_dir).map(format_bytes);
                    let space_line = self.lang.disk_space_line(needed_mb, free_str);

                    if self.drawer_open && self.current_height > WIN_HEIGHT_COMPACT + 24.0 {
                        let adv = rect(rx, 250.0, rx + rw, 352.0);
                        fill_round_rect(&rt, adv, 10.0, theme.card);
                        stroke_round_rect(&rt, adv, 10.0, theme.card_border, 1.0);

                        draw_text(
                            &rt,
                            self.lang.label_install_dir(),
                            &self.gfx.fmt_caption,
                            rect(rx + 14.0, 260.0, rx + 110.0, 278.0),
                            theme.text_secondary,
                        );
                        draw_text(
                            &rt,
                            &space_line,
                            &self.gfx.fmt_caption_right,
                            rect(rx + 110.0, 260.0, rx + rw - 14.0, 278.0),
                            theme.text_muted,
                        );

                        let path_box = rect(rx + 14.0, 284.0, rx + rw - 88.0, 316.0);
                        fill_round_rect(&rt, path_box, 7.0, theme.canvas);
                        stroke_round_rect(&rt, path_box, 7.0, theme.input_border, 1.0);
                        let dir_text = self.install_dir.to_string_lossy().to_string();
                        draw_text(
                            &rt,
                            &dir_text,
                            &self.gfx.fmt_caption,
                            rect(path_box.left + 10.0, path_box.top, path_box.right - 8.0, path_box.bottom),
                            theme.text,
                        );

                        let browse_r = rect(rx + rw - 80.0, 284.0, rx + rw - 14.0, 316.0);
                        (*hit_boxes_ptr).push(HitBox {
                            id: ControlId::BrowseDir,
                            rect: browse_r,
                            focusable: true,
                            hand_cursor: true,
                        });
                        draw_button(
                            &rt,
                            &self.gfx.fmt_btn_sm,
                            &theme,
                            browse_r,
                            self.lang.btn_browse(),
                            ButtonKind::Secondary,
                            self.hovered == Some(ControlId::BrowseDir),
                            self.pressed == Some(ControlId::BrowseDir),
                            self.focused == Some(ControlId::BrowseDir),
                            true,
                        );

                        // Launch-after checkbox inside expanded drawer
                        let launch_r = rect(rx + 4.0, 320.0, rx + rw - 4.0, 350.0);
                        (*hit_boxes_ptr).push(HitBox {
                            id: ControlId::CheckLaunch,
                            rect: launch_r,
                            focusable: true,
                            hand_cursor: true,
                        });
                        draw_checkbox_row(
                            &rt,
                            &self.gfx,
                            &theme,
                            launch_r,
                            self.lang.opt_launch(),
                            self.launch_after,
                            self.hovered == Some(ControlId::CheckLaunch),
                            self.focused == Some(ControlId::CheckLaunch),
                            false,
                        );

                        if self.running_detected {
                            draw_inline_banner(
                                &rt,
                                &self.gfx,
                                rect(rx, 362.0, rx + rw, 422.0),
                                theme.warning_soft,
                                theme.warning,
                                self.lang.running_notice_title(),
                                self.lang.running_notice_body(),
                            );
                        } else if !self.webview2_ok {
                            draw_inline_banner(
                                &rt,
                                &self.gfx,
                                rect(rx, 362.0, rx + rw, 422.0),
                                theme.warning_soft,
                                theme.warning,
                                "WebView2 Runtime",
                                self.lang.webview2_missing_notice(),
                            );
                        }
                    } else {
                        let summary = format!(
                            "{}  ·  {}",
                            compact_path(&self.install_dir),
                            space_line
                        );
                        draw_text(
                            &rt,
                            &summary,
                            &self.gfx.fmt_caption,
                            rect(rx, 246.0, rx + rw, 266.0),
                            theme.text_muted,
                        );

                        if self.running_detected {
                            draw_inline_banner(
                                &rt,
                                &self.gfx,
                                rect(rx, 276.0, rx + rw, 338.0),
                                theme.warning_soft,
                                theme.warning,
                                self.lang.running_notice_title(),
                                self.lang.running_notice_body(),
                            );
                        } else if !self.webview2_ok {
                            draw_inline_banner(
                                &rt,
                                &self.gfx,
                                rect(rx, 276.0, rx + rw, 338.0),
                                theme.warning_soft,
                                theme.warning,
                                "WebView2 Runtime",
                                self.lang.webview2_missing_notice(),
                            );
                        }
                    }

                    let primary_label = if self.running_detected {
                        self.lang.btn_close_running()
                    } else {
                        match self.mode {
                            AppMode::Install => self.lang.btn_install(),
                            AppMode::Upgrade => self.lang.btn_upgrade(),
                            AppMode::Repair => self.lang.btn_repair(),
                            AppMode::Uninstall => self.lang.btn_uninstall(),
                        }
                    };
                    let pri_r = rect(rx, btn_top, rx + rw - 116.0, btn_bottom);
                    let sec_r = rect(rx + rw - 104.0, btn_top, rx + rw, btn_bottom);
                    (*hit_boxes_ptr).push(HitBox {
                        id: ControlId::PrimaryAction,
                        rect: pri_r,
                        focusable: true,
                        hand_cursor: true,
                    });
                    (*hit_boxes_ptr).push(HitBox {
                        id: ControlId::SecondaryAction,
                        rect: sec_r,
                        focusable: true,
                        hand_cursor: true,
                    });
                    draw_button(
                        &rt,
                        &self.gfx.fmt_btn,
                        &theme,
                        pri_r,
                        primary_label,
                        ButtonKind::Primary,
                        self.hovered == Some(ControlId::PrimaryAction),
                        self.pressed == Some(ControlId::PrimaryAction),
                        self.focused == Some(ControlId::PrimaryAction),
                        true,
                    );
                    draw_button(
                        &rt,
                        &self.gfx.fmt_btn,
                        &theme,
                        sec_r,
                        self.lang.btn_cancel(),
                        ButtonKind::Secondary,
                        self.hovered == Some(ControlId::SecondaryAction),
                        self.pressed == Some(ControlId::SecondaryAction),
                        self.focused == Some(ControlId::SecondaryAction),
                        true,
                    );
                }

                Screen::Ready => {
                    // Uninstall Ready view
                    let info_r = rect(rx, 130.0, rx + rw, 214.0);
                    fill_round_rect(&rt, info_r, 10.0, theme.card);
                    stroke_round_rect(&rt, info_r, 10.0, theme.card_border, 1.0);
                    draw_text(
                        &rt,
                        &self.install_dir.to_string_lossy(),
                        &self.gfx.fmt_caption,
                        rect(rx + 14.0, 140.0, rx + rw - 14.0, 162.0),
                        theme.text_secondary,
                    );
                    if let Some(profile) = user_profile_dir() {
                        draw_text(
                            &rt,
                            &profile.to_string_lossy(),
                            &self.gfx.fmt_caption,
                            rect(rx + 14.0, 164.0, rx + rw - 110.0, 184.0),
                            theme.text_muted,
                        );
                        let open_r = rect(rx + rw - 104.0, 162.0, rx + rw - 12.0, 186.0);
                        (*hit_boxes_ptr).push(HitBox {
                            id: ControlId::OpenProfile,
                            rect: open_r,
                            focusable: true,
                            hand_cursor: true,
                        });
                        let col = if self.hovered == Some(ControlId::OpenProfile) {
                            theme.primary_hover
                        } else {
                            theme.primary
                        };
                        draw_text(&rt, self.lang.btn_open_profile(), &self.gfx.fmt_caption_right, open_r, col);
                    }

                    if self.install_id == "Desket" {
                        let purge_card = rect(rx, 226.0, rx + rw, 268.0);
                        fill_round_rect(&rt, purge_card, 10.0, theme.card);
                        stroke_round_rect(
                            &rt,
                            purge_card,
                            10.0,
                            if self.purge_profile { theme.danger } else { theme.card_border },
                            1.0,
                        );
                        (*hit_boxes_ptr).push(HitBox {
                            id: ControlId::CheckPurgeProfile,
                            rect: purge_card,
                            focusable: true,
                            hand_cursor: true,
                        });
                        draw_checkbox_row(
                            &rt,
                            &self.gfx,
                            &theme,
                            purge_card,
                            self.lang.opt_purge_profile(),
                            self.purge_profile,
                            self.hovered == Some(ControlId::CheckPurgeProfile),
                            self.focused == Some(ControlId::CheckPurgeProfile),
                            true,
                        );
                    }

                    if self.running_detected {
                        draw_inline_banner(
                            &rt,
                            &self.gfx,
                            rect(rx, 278.0, rx + rw, 338.0),
                            theme.warning_soft,
                            theme.warning,
                            self.lang.running_notice_title(),
                            self.lang.running_notice_body(),
                        );
                    }

                    let pri_r = rect(rx, btn_top, rx + rw - 116.0, btn_bottom);
                    let sec_r = rect(rx + rw - 104.0, btn_top, rx + rw, btn_bottom);
                    (*hit_boxes_ptr).push(HitBox {
                        id: ControlId::PrimaryAction,
                        rect: pri_r,
                        focusable: true,
                        hand_cursor: true,
                    });
                    (*hit_boxes_ptr).push(HitBox {
                        id: ControlId::SecondaryAction,
                        rect: sec_r,
                        focusable: true,
                        hand_cursor: true,
                    });
                    draw_button(
                        &rt,
                        &self.gfx.fmt_btn,
                        &theme,
                        pri_r,
                        if self.running_detected {
                            self.lang.btn_close_running()
                        } else {
                            self.lang.btn_uninstall()
                        },
                        ButtonKind::Danger,
                        self.hovered == Some(ControlId::PrimaryAction),
                        self.pressed == Some(ControlId::PrimaryAction),
                        self.focused == Some(ControlId::PrimaryAction),
                        true,
                    );
                    draw_button(
                        &rt,
                        &self.gfx.fmt_btn,
                        &theme,
                        sec_r,
                        self.lang.btn_cancel(),
                        ButtonKind::Secondary,
                        self.hovered == Some(ControlId::SecondaryAction),
                        self.pressed == Some(ControlId::SecondaryAction),
                        self.focused == Some(ControlId::SecondaryAction),
                        true,
                    );
                }

                Screen::Working => {
                    let card_r = rect(rx, 144.0, rx + rw, 246.0);
                    fill_round_rect(&rt, card_r, 10.0, theme.card);
                    stroke_round_rect(&rt, card_r, 10.0, theme.card_border, 1.0);

                    let pct = (self.display_progress.clamp(0.0, 1.0) * 100.0).round() as u32;
                    draw_text(
                        &rt,
                        &self.stage_text,
                        &self.gfx.fmt_body_bold,
                        rect(rx + 16.0, 160.0, rx + rw - 64.0, 184.0),
                        theme.text,
                    );
                    draw_text(
                        &rt,
                        &format!("{pct}%"),
                        &self.gfx.fmt_caption_right,
                        rect(rx + rw - 62.0, 160.0, rx + rw - 16.0, 184.0),
                        theme.primary,
                    );

                    // Capsule progress bar
                    let bar_r = rect(rx + 16.0, 198.0, rx + rw - 16.0, 206.0);
                    fill_round_rect(&rt, bar_r, 4.0, theme.track);
                    let fill_w = (bar_r.right - bar_r.left) * self.display_progress.clamp(0.02, 1.0);
                    let fill_r = rect(bar_r.left, bar_r.top, bar_r.left + fill_w.max(8.0), bar_r.bottom);
                    fill_round_rect(&rt, fill_r, 4.0, theme.primary);

                    draw_text(
                        &rt,
                        &compact_path(&self.install_dir),
                        &self.gfx.fmt_caption,
                        rect(rx + 16.0, 214.0, rx + rw - 16.0, 236.0),
                        theme.text_muted,
                    );

                    let can_cancel =
                        self.mode != AppMode::Uninstall && self.target_progress < 0.86 && !self.canceling;
                    let sec_r = rect(rx + rw - 112.0, btn_top, rx + rw, btn_bottom);
                    (*hit_boxes_ptr).push(HitBox {
                        id: ControlId::SecondaryAction,
                        rect: sec_r,
                        focusable: can_cancel,
                        hand_cursor: can_cancel,
                    });
                    draw_button(
                        &rt,
                        &self.gfx.fmt_btn,
                        &theme,
                        sec_r,
                        if self.canceling {
                            self.lang.btn_canceling()
                        } else {
                            self.lang.btn_cancel()
                        },
                        ButtonKind::Secondary,
                        self.hovered == Some(ControlId::SecondaryAction),
                        self.pressed == Some(ControlId::SecondaryAction),
                        self.focused == Some(ControlId::SecondaryAction),
                        can_cancel,
                    );
                }

                Screen::Done => {
                    let card_r = rect(rx, 132.0, rx + rw, 210.0);
                    fill_round_rect(&rt, card_r, 10.0, theme.success_soft);
                    stroke_round_rect(&rt, card_r, 10.0, theme.success.with_alpha(0.35), 1.0);
                    draw_status_circle(&rt, rx + 30.0, 171.0, 12.0, theme.success, true);
                    draw_text(
                        &rt,
                        if self.mode == AppMode::Uninstall {
                            self.lang.heading_uninstalled()
                        } else {
                            self.lang.heading_done()
                        },
                        &self.gfx.fmt_body_bold,
                        rect(rx + 52.0, 146.0, rx + rw - 16.0, 168.0),
                        theme.success,
                    );
                    draw_text(
                        &rt,
                        &self.install_dir.to_string_lossy(),
                        &self.gfx.fmt_caption,
                        rect(rx + 52.0, 172.0, rx + rw - 16.0, 196.0),
                        theme.text_secondary,
                    );

                    if self.mode != AppMode::Uninstall {
                        let launch_card = rect(rx, 222.0, rx + rw, 264.0);
                        fill_round_rect(&rt, launch_card, 10.0, theme.card);
                        stroke_round_rect(&rt, launch_card, 10.0, theme.card_border, 1.0);
                        (*hit_boxes_ptr).push(HitBox {
                            id: ControlId::CheckLaunch,
                            rect: launch_card,
                            focusable: true,
                            hand_cursor: true,
                        });
                        draw_checkbox_row(
                            &rt,
                            &self.gfx,
                            &theme,
                            launch_card,
                            self.lang.opt_launch(),
                            self.launch_after,
                            self.hovered == Some(ControlId::CheckLaunch),
                            self.focused == Some(ControlId::CheckLaunch),
                            false,
                        );

                        if !self.webview2_ok {
                            let wv_r = rect(rx, 274.0, rx + rw, 336.0);
                            draw_inline_banner(
                                &rt,
                                &self.gfx,
                                wv_r,
                                theme.warning_soft,
                                theme.warning,
                                "WebView2 Runtime",
                                self.lang.webview2_missing_notice(),
                            );
                            let dl_r = rect(rx + rw - 148.0, 278.0, rx + rw - 10.0, 300.0);
                            (*hit_boxes_ptr).push(HitBox {
                                id: ControlId::DownloadWebView2,
                                rect: dl_r,
                                focusable: true,
                                hand_cursor: true,
                            });
                            draw_text(
                                &rt,
                                self.lang.btn_download_webview2(),
                                &self.gfx.fmt_caption_right,
                                dl_r,
                                theme.primary,
                            );
                        }
                    }

                    let pri_r = rect(rx, btn_top, rx + rw, btn_bottom);
                    (*hit_boxes_ptr).push(HitBox {
                        id: ControlId::PrimaryAction,
                        rect: pri_r,
                        focusable: true,
                        hand_cursor: true,
                    });
                    let done_label = if self.mode != AppMode::Uninstall && self.launch_after {
                        self.lang.btn_finish_open()
                    } else {
                        self.lang.btn_done()
                    };
                    draw_button(
                        &rt,
                        &self.gfx.fmt_btn,
                        &theme,
                        pri_r,
                        done_label,
                        ButtonKind::Primary,
                        self.hovered == Some(ControlId::PrimaryAction),
                        self.pressed == Some(ControlId::PrimaryAction),
                        self.focused == Some(ControlId::PrimaryAction),
                        true,
                    );
                }

                Screen::Error => {
                    let (msg, code) = match self.error.as_ref() {
                        Some(e) => {
                            let text = match e.kind {
                                EngineErrorKind::RunningProcess => self.lang.err_running().to_string(),
                                EngineErrorKind::UnmanagedDir => self.lang.err_unmanaged_dir().to_string(),
                                EngineErrorKind::ArchiveCorrupt => {
                                    self.lang.err_archive_corrupt().to_string()
                                }
                                EngineErrorKind::DiskSpace => self.lang.err_disk_space().to_string(),
                                EngineErrorKind::Canceled => self.lang.err_canceled().to_string(),
                                EngineErrorKind::Io => self.lang.err_generic(&e.detail),
                            };
                            (text, e.exit_code())
                        }
                        None => (self.lang.err_generic("unknown"), 12),
                    };

                    let err_r = rect(rx, 132.0, rx + rw, 258.0);
                    fill_round_rect(&rt, err_r, 10.0, theme.danger_soft);
                    stroke_round_rect(&rt, err_r, 10.0, theme.danger.with_alpha(0.45), 1.0);
                    draw_status_circle(&rt, rx + 28.0, 160.0, 11.0, theme.danger, false);
                    draw_text(
                        &rt,
                        &msg,
                        &self.gfx.fmt_body,
                        rect(rx + 48.0, 146.0, rx + rw - 16.0, 224.0),
                        theme.text,
                    );
                    draw_text(
                        &rt,
                        &format!("Code {code}"),
                        &self.gfx.fmt_caption,
                        rect(rx + 48.0, 228.0, rx + rw - 16.0, 248.0),
                        theme.danger,
                    );

                    let is_running_err = self
                        .error
                        .as_ref()
                        .map(|e| e.kind == EngineErrorKind::RunningProcess)
                        .unwrap_or(false);
                    let pri_r = rect(rx, btn_top, rx + rw - 116.0, btn_bottom);
                    let sec_r = rect(rx + rw - 104.0, btn_top, rx + rw, btn_bottom);
                    (*hit_boxes_ptr).push(HitBox {
                        id: ControlId::PrimaryAction,
                        rect: pri_r,
                        focusable: true,
                        hand_cursor: true,
                    });
                    (*hit_boxes_ptr).push(HitBox {
                        id: ControlId::SecondaryAction,
                        rect: sec_r,
                        focusable: true,
                        hand_cursor: true,
                    });
                    draw_button(
                        &rt,
                        &self.gfx.fmt_btn,
                        &theme,
                        pri_r,
                        if is_running_err {
                            self.lang.btn_close_running()
                        } else {
                            self.lang.btn_retry()
                        },
                        ButtonKind::Primary,
                        self.hovered == Some(ControlId::PrimaryAction),
                        self.pressed == Some(ControlId::PrimaryAction),
                        self.focused == Some(ControlId::PrimaryAction),
                        true,
                    );
                    draw_button(
                        &rt,
                        &self.gfx.fmt_btn,
                        &theme,
                        sec_r,
                        self.lang.btn_back(),
                        ButtonKind::Secondary,
                        self.hovered == Some(ControlId::SecondaryAction),
                        self.pressed == Some(ControlId::SecondaryAction),
                        self.focused == Some(ControlId::SecondaryAction),
                        true,
                    );
                }

                Screen::Licenses => {
                    let box_r = rect(rx, 124.0, rx + rw, btn_top - 16.0);
                    fill_round_rect(&rt, box_r, 10.0, theme.card);
                    stroke_round_rect(&rt, box_r, 10.0, theme.card_border, 1.0);
                    let notice_text = self
                        .archive
                        .as_ref()
                        .map(|a| a.manifest.notices_summary.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or("Desket · Time Inside Studio\n\nBundled third-party notices are installed to dist/vendor/ and thumbnail-notices.json.");
                    let inner = rect(
                        box_r.left + 12.0,
                        box_r.top + 10.0,
                        box_r.right - 12.0,
                        box_r.bottom - 10.0,
                    );
                    rt.PushAxisAlignedClip(&inner, windows::Win32::Graphics::Direct2D::D2D1_ANTIALIAS_MODE_PER_PRIMITIVE);
                    let scrolled = rect(
                        inner.left,
                        inner.top - self.license_scroll,
                        inner.right,
                        inner.bottom + 2000.0,
                    );
                    draw_text(&rt, notice_text, &self.gfx.fmt_mono, scrolled, theme.text_secondary);
                    rt.PopAxisAlignedClip();

                    let back_r = rect(rx + rw - 112.0, btn_top, rx + rw, btn_bottom);
                    (*hit_boxes_ptr).push(HitBox {
                        id: ControlId::SecondaryAction,
                        rect: back_r,
                        focusable: true,
                        hand_cursor: true,
                    });
                    draw_button(
                        &rt,
                        &self.gfx.fmt_btn,
                        &theme,
                        back_r,
                        self.lang.btn_back(),
                        ButtonKind::Primary,
                        self.hovered == Some(ControlId::SecondaryAction),
                        self.pressed == Some(ControlId::SecondaryAction),
                        self.focused == Some(ControlId::SecondaryAction),
                        true,
                    );
                }
            }

            // Crisp 1px outer border for light/dark separation on Win10/11
            stroke_round_rect(
                &rt,
                rect(0.5, 0.5, WIN_WIDTH - 0.5, height - 0.5),
                8.0,
                theme.window_border,
                1.0,
            );

            if rt.EndDraw(None, None).is_err() {
                self.gfx.discard_target();
            }
        }
    }
}

#[derive(Clone, Copy)]
enum ButtonKind {
    Primary,
    Secondary,
    Danger,
}

fn rect(left: f32, top: f32, right: f32, bottom: f32) -> D2D_RECT_F {
    D2D_RECT_F {
        left,
        top,
        right,
        bottom,
    }
}

fn short_ver(v: &str) -> &str {
    v.strip_prefix('v').unwrap_or(v)
}

unsafe fn measure_text_width(dwrite: &IDWriteFactory, text: &str, fmt: &IDWriteTextFormat) -> f32 {
    let wide: Vec<u16> = text.encode_utf16().collect();
    let Ok(layout) = dwrite.CreateTextLayout(&wide, fmt, 1000.0, 40.0) else {
        return text.chars().count() as f32 * 7.0;
    };
    let mut metrics = std::mem::zeroed();
    if layout.GetMetrics(&mut metrics).is_ok() {
        metrics.widthIncludingTrailingWhitespace
    } else {
        text.chars().count() as f32 * 7.0
    }
}

fn compact_path(path: &Path) -> String {
    let s = path.to_string_lossy();
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        if let Some(rest) = s
            .to_ascii_lowercase()
            .strip_prefix(&local.to_ascii_lowercase())
        {
            let tail = &s[s.len() - rest.len()..];
            return format!("%LOCALAPPDATA%{tail}");
        }
    }
    s.to_string()
}

unsafe fn draw_brand_panel(
    rt: &ID2D1HwndRenderTarget,
    gfx: &Gfx,
    theme: &Theme,
    lang: Lang,
    height: f32,
    animate_scan: bool,
    elapsed_secs: f32,
) {
    let panel = rect(0.0, 0.0, LEFT_PANEL_WIDTH, height);
    if let Ok(brush) = rt.CreateSolidColorBrush(&theme.paper_bg.d2d(), None) {
        rt.FillRectangle(&panel, &brush);
    }

    // Subtle 3:2 Desket startup crosshair watermark
    let gx = LEFT_PANEL_WIDTH * 0.325;
    let gy = height * 0.325;
    draw_line(rt, 0.0, gy, LEFT_PANEL_WIDTH, gy, theme.paper_grid, 1.0);
    draw_line(rt, gx, 0.0, gx, height, theme.paper_grid, 1.0);

    if animate_scan {
        let period = 1.6_f32;
        let t = (elapsed_secs % period) / period;
        let seg = 56.0;
        let hx = -seg + t * (LEFT_PANEL_WIDTH + seg * 2.0);
        let vy = -seg + ((t + 0.35) % 1.0) * (height + seg * 2.0);
        let accent = theme.primary.with_alpha(if theme.dark { 0.45 } else { 0.32 });
        draw_line(
            rt,
            hx.max(0.0),
            gy,
            (hx + seg).min(LEFT_PANEL_WIDTH),
            gy,
            accent,
            1.6,
        );
        draw_line(rt, gx, vy.max(0.0), gx, (vy + seg).min(height), accent, 1.6);
    }

    // Warm amber-gold circle behind paw emblem
    let cx = LEFT_PANEL_WIDTH * 0.5;
    let cy = height * 0.365;
    if let Ok(brush) = rt.CreateSolidColorBrush(&theme.paper_glow.d2d(), None) {
        rt.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { X: cx - 4.0, Y: cy + 2.0 },
                radiusX: 74.0,
                radiusY: 74.0,
            },
            &brush,
        );
    }

    // Crisp paw icon from embedded PNG
    if let Some(bmp) = &gfx.icon {
        let icon_size = 136.0;
        let dst = rect(
            cx - icon_size * 0.5,
            cy - icon_size * 0.5,
            cx + icon_size * 0.5,
            cy + icon_size * 0.5,
        );
        rt.DrawBitmap(
            bmp,
            Some(&dst),
            1.0,
            D2D1_BITMAP_INTERPOLATION_MODE_LINEAR,
            None,
        );
    }

    draw_text(
        rt,
        "Desket",
        &gfx.fmt_brand_title,
        rect(16.0, cy + 78.0, LEFT_PANEL_WIDTH - 16.0, cy + 110.0),
        theme.paper_ink,
    );
    draw_text(
        rt,
        lang.brand_caption(),
        &gfx.fmt_brand_sub,
        rect(16.0, cy + 110.0, LEFT_PANEL_WIDTH - 16.0, cy + 130.0),
        theme.paper_muted,
    );
    draw_text(
        rt,
        lang.brand_tagline(),
        &gfx.fmt_brand_footer,
        rect(16.0, height - 34.0, LEFT_PANEL_WIDTH - 16.0, height - 16.0),
        theme.paper_muted.with_alpha(0.75),
    );

    draw_line(
        rt,
        LEFT_PANEL_WIDTH - 0.5,
        0.0,
        LEFT_PANEL_WIDTH - 0.5,
        height,
        theme.paper_border,
        1.0,
    );
}

unsafe fn draw_chrome_button(
    rt: &ID2D1HwndRenderTarget,
    theme: &Theme,
    r: D2D_RECT_F,
    is_close: bool,
    hovered: bool,
    pressed: bool,
    enabled: bool,
) {
    if enabled && (hovered || pressed) {
        let bg = if is_close {
            if pressed {
                theme.close_hover.with_alpha(0.85)
            } else {
                theme.close_hover
            }
        } else if pressed {
            theme.chrome_hover.with_alpha(0.15)
        } else {
            theme.chrome_hover
        };
        fill_round_rect(rt, r, 6.0, bg);
    }
    let fg = if !enabled {
        theme.text_muted.with_alpha(0.35)
    } else if is_close && (hovered || pressed) {
        theme.close_hover_fg
    } else {
        theme.text_secondary
    };
    let cx = (r.left + r.right) * 0.5;
    let cy = (r.top + r.bottom) * 0.5;
    if is_close {
        draw_line(rt, cx - 4.5, cy - 4.5, cx + 4.5, cy + 4.5, fg, 1.3);
        draw_line(rt, cx + 4.5, cy - 4.5, cx - 4.5, cy + 4.5, fg, 1.3);
    } else {
        draw_line(rt, cx - 5.0, cy, cx + 5.0, cy, fg, 1.3);
    }
}

unsafe fn draw_checkbox_row(
    rt: &ID2D1HwndRenderTarget,
    gfx: &Gfx,
    theme: &Theme,
    r: D2D_RECT_F,
    label: &str,
    checked: bool,
    hovered: bool,
    focused: bool,
    danger: bool,
) {
    if hovered {
        fill_round_rect(
            rt,
            rect(r.left + 2.0, r.top + 2.0, r.right - 2.0, r.bottom - 2.0),
            7.0,
            theme.card_hover,
        );
    }
    let cy = (r.top + r.bottom) * 0.5;
    let box_r = rect(r.left + 12.0, cy - 8.5, r.left + 29.0, cy + 8.5);
    let accent = if danger { theme.danger } else { theme.primary };
    let accent_fg = if danger { theme.danger_fg } else { theme.primary_fg };

    if checked {
        fill_round_rect(rt, box_r, 4.5, accent);
        // Checkmark stroke
        if let Ok(brush) = rt.CreateSolidColorBrush(&accent_fg.d2d(), None) {
            let p1 = D2D_POINT_2F { X: box_r.left + 4.0, Y: cy + 0.5 };
            let p2 = D2D_POINT_2F { X: box_r.left + 7.2, Y: cy + 3.6 };
            let p3 = D2D_POINT_2F { X: box_r.left + 13.0, Y: cy - 3.2 };
            let style = gfx.d2d.CreateStrokeStyle(
                &D2D1_STROKE_STYLE_PROPERTIES {
                    startCap: D2D1_CAP_STYLE_ROUND,
                    endCap: D2D1_CAP_STYLE_ROUND,
                    ..Default::default()
                },
                None,
            );
            let style_ref = style.as_ref().ok();
            rt.DrawLine(p1, p2, &brush, 1.8, style_ref);
            rt.DrawLine(p2, p3, &brush, 1.8, style_ref);
        }
    } else {
        stroke_round_rect(rt, box_r, 4.5, theme.input_border, 1.3);
    }

    draw_text(
        rt,
        label,
        &gfx.fmt_body_bold,
        rect(r.left + 38.0, r.top, r.right - 12.0, r.bottom),
        if danger && checked { theme.danger } else { theme.text },
    );

    if focused {
        stroke_round_rect(
            rt,
            rect(r.left + 3.0, r.top + 3.0, r.right - 3.0, r.bottom - 3.0),
            7.0,
            theme.focus_ring,
            1.5,
        );
    }
}

unsafe fn draw_button(
    rt: &ID2D1HwndRenderTarget,
    fmt: &IDWriteTextFormat,
    theme: &Theme,
    r: D2D_RECT_F,
    label: &str,
    kind: ButtonKind,
    hovered: bool,
    pressed: bool,
    focused: bool,
    enabled: bool,
) {
    let inset = if enabled && pressed { 0.8 } else { 0.0 };
    let draw_r = rect(r.left + inset, r.top + inset, r.right - inset, r.bottom - inset);

    let (bg, fg, border) = match kind {
        ButtonKind::Primary => {
            let b = if !enabled {
                theme.primary.with_alpha(0.45)
            } else if pressed {
                theme.primary_pressed
            } else if hovered {
                theme.primary_hover
            } else {
                theme.primary
            };
            (b, theme.primary_fg, None)
        }
        ButtonKind::Danger => {
            let b = if !enabled {
                theme.danger.with_alpha(0.45)
            } else if pressed {
                theme.danger_pressed
            } else if hovered {
                theme.danger_hover
            } else {
                theme.danger
            };
            (b, theme.danger_fg, None)
        }
        ButtonKind::Secondary => {
            let b = if !enabled {
                theme.secondary_btn.with_alpha(0.55)
            } else if pressed {
                theme.secondary_btn_pressed
            } else if hovered {
                theme.secondary_btn_hover
            } else {
                theme.secondary_btn
            };
            let f = if enabled {
                theme.text
            } else {
                theme.text_muted.with_alpha(0.6)
            };
            (b, f, Some(theme.card_border))
        }
    };

    fill_round_rect(rt, draw_r, 8.0, bg);
    if let Some(bc) = border {
        stroke_round_rect(rt, draw_r, 8.0, bc, 1.0);
    }
    draw_text(rt, label, fmt, draw_r, fg);

    if focused && enabled {
        stroke_round_rect(
            rt,
            rect(r.left - 2.0, r.top - 2.0, r.right + 2.0, r.bottom + 2.0),
            9.5,
            theme.focus_ring,
            1.6,
        );
    }
}

unsafe fn draw_inline_banner(
    rt: &ID2D1HwndRenderTarget,
    gfx: &Gfx,
    r: D2D_RECT_F,
    bg: Color,
    accent: Color,
    title: &str,
    body: &str,
) {
    fill_round_rect(rt, r, 9.0, bg);
    stroke_round_rect(rt, r, 9.0, accent.with_alpha(0.35), 1.0);
    draw_text(
        rt,
        title,
        &gfx.fmt_body_bold,
        rect(r.left + 12.0, r.top + 6.0, r.right - 12.0, r.top + 24.0),
        accent,
    );
    draw_text(
        rt,
        body,
        &gfx.fmt_caption,
        rect(r.left + 12.0, r.top + 24.0, r.right - 12.0, r.bottom - 6.0),
        accent,
    );
}

unsafe fn draw_status_circle(
    rt: &ID2D1HwndRenderTarget,
    cx: f32,
    cy: f32,
    radius: f32,
    color: Color,
    check: bool,
) {
    if let Ok(brush) = rt.CreateSolidColorBrush(&color.d2d(), None) {
        rt.FillEllipse(
            &D2D1_ELLIPSE {
                point: D2D_POINT_2F { X: cx, Y: cy },
                radiusX: radius,
                radiusY: radius,
            },
            &brush,
        );
    }
    let white = Color::rgb(0xFFFFFF);
    if check {
        draw_line(rt, cx - 4.8, cy + 0.4, cx - 1.2, cy + 3.8, white, 2.0);
        draw_line(rt, cx - 1.2, cy + 3.8, cx + 5.2, cy - 3.6, white, 2.0);
    } else {
        draw_line(rt, cx - 3.8, cy - 3.8, cx + 3.8, cy + 3.8, white, 1.9);
        draw_line(rt, cx + 3.8, cy - 3.8, cx - 3.8, cy + 3.8, white, 1.9);
    }
}

unsafe fn fill_round_rect(rt: &ID2D1HwndRenderTarget, r: D2D_RECT_F, radius: f32, color: Color) {
    if let Ok(brush) = rt.CreateSolidColorBrush(&color.d2d(), None) {
        rt.FillRoundedRectangle(
            &D2D1_ROUNDED_RECT {
                rect: r,
                radiusX: radius,
                radiusY: radius,
            },
            &brush,
        );
    }
}

unsafe fn stroke_round_rect(
    rt: &ID2D1HwndRenderTarget,
    r: D2D_RECT_F,
    radius: f32,
    color: Color,
    width: f32,
) {
    if let Ok(brush) = rt.CreateSolidColorBrush(&color.d2d(), None) {
        rt.DrawRoundedRectangle(
            &D2D1_ROUNDED_RECT {
                rect: r,
                radiusX: radius,
                radiusY: radius,
            },
            &brush,
            width,
            None,
        );
    }
}

unsafe fn draw_line(
    rt: &ID2D1HwndRenderTarget,
    x1: f32,
    y1: f32,
    x2: f32,
    y2: f32,
    color: Color,
    width: f32,
) {
    if let Ok(brush) = rt.CreateSolidColorBrush(&color.d2d(), None) {
        rt.DrawLine(
            D2D_POINT_2F { X: x1, Y: y1 },
            D2D_POINT_2F { X: x2, Y: y2 },
            &brush,
            width,
            None,
        );
    }
}

unsafe fn draw_text(
    rt: &ID2D1HwndRenderTarget,
    text: &str,
    fmt: &IDWriteTextFormat,
    r: D2D_RECT_F,
    color: Color,
) {
    if let Ok(brush) = rt.CreateSolidColorBrush(&color.d2d(), None) {
        let wide: Vec<u16> = text.encode_utf16().collect();
        rt.DrawText(
            &wide,
            fmt,
            &r,
            &brush,
            D2D1_DRAW_TEXT_OPTIONS_CLIP,
            windows::Win32::Graphics::DirectWrite::DWRITE_MEASURING_MODE_NATURAL,
        );
    }
}

fn mouse_dip(lparam: LPARAM, scale: f32) -> (f32, f32) {
    let x = (lparam.0 & 0xFFFF) as i16 as f32 / scale;
    let y = ((lparam.0 >> 16) & 0xFFFF) as i16 as f32 / scale;
    (x, y)
}

unsafe extern "system" fn wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    let ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut AppState;
    if ptr.is_null() {
        return DefWindowProcW(hwnd, msg, wparam, lparam);
    }
    let state = &mut *ptr;

    match msg {
        WM_ERASEBKGND => LRESULT(1),
        WM_PAINT => {
            let mut ps = PAINTSTRUCT::default();
            let _ = BeginPaint(hwnd, &mut ps);
            state.paint();
            let _ = EndPaint(hwnd, &ps);
            LRESULT(0)
        }
        WM_SIZE => {
            let w = (lparam.0 & 0xFFFF) as u32;
            let h = ((lparam.0 >> 16) & 0xFFFF) as u32;
            if let Some(rt) = &state.gfx.rt {
                let _ = rt.Resize(&D2D_SIZE_U {
                    width: w.max(1),
                    height: h.max(1),
                });
            }
            state.invalidate();
            LRESULT(0)
        }
        WM_DPICHANGED => {
            let new_dpi = (wparam.0 & 0xFFFF) as f32;
            state.dpi = new_dpi.max(96.0);
            if let Some(rt) = &state.gfx.rt {
                rt.SetDpi(state.dpi, state.dpi);
            }
            let suggested = &*(lparam.0 as *const RECT);
            let px_w = (WIN_WIDTH * state.scale()).round() as i32;
            let px_h = (state.current_height * state.scale()).round() as i32;
            let _ = SetWindowPos(
                hwnd,
                None,
                suggested.left,
                suggested.top,
                px_w,
                px_h,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );
            state.invalidate();
            LRESULT(0)
        }
        WM_SETTINGCHANGE => {
            state.theme = Theme::current();
            state.animations_ok = animations_enabled();
            state.apply_dwm();
            state.invalidate();
            LRESULT(0)
        }
        WM_TIMER if wparam.0 == ANIM_TIMER_ID => {
            state.tick_animation();
            LRESULT(0)
        }
        WM_WORKER_PROGRESS => {
            state.on_worker_progress();
            LRESULT(0)
        }
        WM_WORKER_DONE => {
            state.on_worker_done();
            LRESULT(0)
        }
        WM_MOUSEMOVE => {
            if !state.tracking_mouse {
                let mut tme = TRACKMOUSEEVENT {
                    cbSize: std::mem::size_of::<TRACKMOUSEEVENT>() as u32,
                    dwFlags: TME_LEAVE,
                    hwndTrack: hwnd,
                    dwHoverTime: 0,
                };
                let _ = TrackMouseEvent(&mut tme);
                state.tracking_mouse = true;
            }
            let (x, y) = mouse_dip(lparam, state.scale());
            let hit = state.hit_test(x, y);
            if hit != state.hovered {
                state.hovered = hit;
                state.invalidate();
            }
            LRESULT(0)
        }
        WM_MOUSELEAVE => {
            state.tracking_mouse = false;
            if state.hovered.is_some() {
                state.hovered = None;
                state.invalidate();
            }
            LRESULT(0)
        }
        WM_SETCURSOR => {
            let hand = state.hovered.is_some_and(|id| {
                state
                    .hit_boxes
                    .iter()
                    .any(|b| b.id == id && b.hand_cursor)
            });
            if let Ok(cursor) = LoadCursorW(None, if hand { IDC_HAND } else { IDC_ARROW }) {
                SetCursor(Some(cursor));
                return LRESULT(1);
            }
            DefWindowProcW(hwnd, msg, wparam, lparam)
        }
        WM_LBUTTONDOWN => {
            let (x, y) = mouse_dip(lparam, state.scale());
            if let Some(hit) = state.hit_test(x, y) {
                state.pressed = Some(hit);
                state.focused = None;
                SetCapture(hwnd);
                state.invalidate();
            } else if x < LEFT_PANEL_WIDTH || y < 44.0 {
                // Smooth native window drag from brand panel or top bar
                let _ = ReleaseCapture();
                SendMessageW(hwnd, WM_NCLBUTTONDOWN, Some(WPARAM(HTCAPTION as usize)), Some(LPARAM(0)));
            }
            LRESULT(0)
        }
        WM_LBUTTONUP => {
            let _ = ReleaseCapture();
            if let Some(pressed) = state.pressed.take() {
                let (x, y) = mouse_dip(lparam, state.scale());
                state.invalidate();
                if state.hit_test(x, y) == Some(pressed) {
                    state.activate_control(pressed);
                }
            }
            LRESULT(0)
        }
        WM_MOUSEWHEEL => {
            if state.screen == Screen::Licenses {
                let delta = ((wparam.0 >> 16) as i16) as f32 / 120.0;
                state.license_scroll = (state.license_scroll - delta * 36.0).clamp(0.0, 1200.0);
                state.invalidate();
            }
            LRESULT(0)
        }
        WM_KEYDOWN => {
            let vk = wparam.0 as u16;
            if vk == VK_TAB.0 {
                let focusables: Vec<ControlId> = state
                    .hit_boxes
                    .iter()
                    .filter(|b| b.focusable)
                    .map(|b| b.id)
                    .collect();
                if !focusables.is_empty() {
                    let shift = (GetKeyState(VK_SHIFT.0 as i32) as u16 & 0x8000) != 0;
                    let next = match state.focused.and_then(|f| focusables.iter().position(|&id| id == f)) {
                        None => {
                            if shift {
                                focusables[focusables.len() - 1]
                            } else {
                                focusables[0]
                            }
                        }
                        Some(idx) => {
                            if shift {
                                focusables[(idx + focusables.len() - 1) % focusables.len()]
                            } else {
                                focusables[(idx + 1) % focusables.len()]
                            }
                        }
                    };
                    state.focused = Some(next);
                    state.invalidate();
                }
            } else if vk == VK_SPACE.0 {
                if let Some(id) = state.focused {
                    state.activate_control(id);
                }
            } else if vk == VK_RETURN.0 {
                if let Some(id) = state.focused {
                    state.activate_control(id);
                } else {
                    state.activate_control(ControlId::PrimaryAction);
                }
            } else if vk == VK_ESCAPE.0 {
                if state.screen == Screen::Licenses {
                    state.activate_control(ControlId::SecondaryAction);
                } else {
                    state.request_close();
                }
            }
            LRESULT(0)
        }
        WM_CLOSE => {
            state.request_close();
            LRESULT(0)
        }
        WM_DESTROY => {
            if state.timer_active {
                let _ = KillTimer(Some(hwnd), ANIM_TIMER_ID);
            }
            PostQuitMessage(0);
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

pub fn run_gui(cfg: UiConfig) -> i32 {
    unsafe {
        let Ok(hinstance) = GetModuleHandleW(None) else {
            return 12;
        };
        let class_name = w!("DesketSetupWindowV2");
        let icon = LoadIconW(Some(hinstance.into()), PCWSTR(1 as *const u16)).ok();

        let wc = WNDCLASSEXW {
            cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
            style: CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(wnd_proc),
            hInstance: hinstance.into(),
            hIcon: icon.unwrap_or_default(),
            hIconSm: icon.unwrap_or_default(),
            hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(),
            lpszClassName: class_name,
            ..Default::default()
        };
        let _ = RegisterClassExW(&wc);

        let title = if cfg.uninstall_mode {
            cfg.lang.window_title_uninstall()
        } else {
            cfg.lang.window_title_install()
        };

        let hwnd = match CreateWindowExW(
            WS_EX_APPWINDOW,
            class_name,
            &HSTRING::from(title),
            WS_POPUP | WS_MINIMIZEBOX | WS_SYSMENU | WS_CLIPCHILDREN,
            0,
            0,
            640,
            416,
            None,
            None,
            Some(hinstance.into()),
            None,
        ) {
            Ok(h) => h,
            Err(_) => return 12,
        };

        let state = match AppState::new(hwnd, cfg) {
            Ok(s) => Box::new(s),
            Err(_) => {
                let _ = DestroyWindow(hwnd);
                return 12;
            }
        };

        // Size & center according to window DPI
        let px_w = (WIN_WIDTH * state.scale()).round() as i32;
        let px_h = (WIN_HEIGHT_COMPACT * state.scale()).round() as i32;
        let screen_w = GetSystemMetrics(SM_CXSCREEN);
        let screen_h = GetSystemMetrics(SM_CYSCREEN);
        let x = ((screen_w - px_w) / 2).max(0);
        let y = ((screen_h - px_h) / 2).max(0);
        let _ = SetWindowPos(hwnd, None, x, y, px_w, px_h, SWP_NOZORDER);
        state.apply_dwm();

        let state_ptr = Box::into_raw(state);
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, state_ptr as isize);
        let _ = ShowWindow(hwnd, SW_SHOW);

        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).into() {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        let final_state = Box::from_raw(state_ptr);
        final_state.exit_code
    }
}

#[allow(dead_code)]
fn _unused_size(_: SIZE, _: POINT) {
    let _ = default_install_dir("Desket");
}
