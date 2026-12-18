use windows::{
    core::w,
    Win32::{
        Graphics::Direct2D::Common::D2D1_COLOR_F,
        System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD},
        UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETCLIENTAREAANIMATION, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS},
    },
};

#[derive(Debug, Clone, Copy)]
pub struct Color {
    pub r: f32,
    pub g: f32,
    pub b: f32,
    pub a: f32,
}

impl Color {
    pub const fn rgb(hex: u32) -> Self {
        Self::rgba(hex, 1.0)
    }

    pub const fn rgba(hex: u32, a: f32) -> Self {
        Self {
            r: ((hex >> 16) & 0xFF) as f32 / 255.0,
            g: ((hex >> 8) & 0xFF) as f32 / 255.0,
            b: (hex & 0xFF) as f32 / 255.0,
            a,
        }
    }

    pub const fn with_alpha(self, a: f32) -> Self {
        Self { a, ..self }
    }

    pub const fn d2d(self) -> D2D1_COLOR_F {
        D2D1_COLOR_F {
            r: self.r,
            g: self.g,
            b: self.b,
            a: self.a,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Theme {
    pub dark: bool,
    pub canvas: Color,
    pub card: Color,
    pub card_hover: Color,
    pub card_border: Color,
    pub input_border: Color,
    pub paper_bg: Color,
    pub paper_border: Color,
    pub paper_glow: Color,
    pub paper_grid: Color,
    pub paper_ink: Color,
    pub paper_muted: Color,
    pub text: Color,
    pub text_secondary: Color,
    pub text_muted: Color,
    pub primary: Color,
    pub primary_hover: Color,
    pub primary_pressed: Color,
    pub primary_fg: Color,
    pub pill_bg: Color,
    pub pill_fg: Color,
    pub secondary_btn: Color,
    pub secondary_btn_hover: Color,
    pub secondary_btn_pressed: Color,
    pub track: Color,
    pub success: Color,
    pub success_soft: Color,
    pub warning: Color,
    pub warning_soft: Color,
    pub danger: Color,
    pub danger_hover: Color,
    pub danger_pressed: Color,
    pub danger_soft: Color,
    pub danger_fg: Color,
    pub focus_ring: Color,
    pub window_border: Color,
    pub chrome_hover: Color,
    pub close_hover: Color,
    pub close_hover_fg: Color,
}

impl Theme {
    pub const LIGHT: Self = Self {
        dark: false,
        canvas: Color::rgb(0xF4F4F6),
        card: Color::rgb(0xFFFFFF),
        card_hover: Color::rgb(0xF9F9FB),
        card_border: Color::rgb(0xE3E3E8),
        input_border: Color::rgb(0xC9C9D2),
        paper_bg: Color::rgb(0xFFF8EA),
        paper_border: Color::rgb(0xECE1CC),
        paper_glow: Color::rgba(0xFFCA72, 0.62),
        paper_grid: Color::rgba(0x29272C, 0.075),
        paper_ink: Color::rgb(0x29272C),
        paper_muted: Color::rgb(0x6D6457),
        text: Color::rgb(0x1C1C21),
        text_secondary: Color::rgb(0x4B4B53),
        text_muted: Color::rgb(0x63636B),
        primary: Color::rgb(0x1C71CC),
        primary_hover: Color::rgb(0x0062BB),
        primary_pressed: Color::rgb(0x00529E),
        primary_fg: Color::rgb(0xFFFFFF),
        pill_bg: Color::rgb(0xE6EFFA),
        pill_fg: Color::rgb(0x0665BE),
        secondary_btn: Color::rgb(0xFFFFFF),
        secondary_btn_hover: Color::rgb(0xE9E9EE),
        secondary_btn_pressed: Color::rgb(0xDEDEE6),
        track: Color::rgb(0xE3E3E8),
        success: Color::rgb(0x146C43),
        success_soft: Color::rgb(0xE4F6EC),
        warning: Color::rgb(0x91400C),
        warning_soft: Color::rgb(0xFBF0DF),
        danger: Color::rgb(0xB52C38),
        danger_hover: Color::rgb(0x99232E),
        danger_pressed: Color::rgb(0x7F1C25),
        danger_soft: Color::rgb(0xFBE9E9),
        danger_fg: Color::rgb(0xFFFFFF),
        focus_ring: Color::rgb(0x0665BE),
        window_border: Color::rgb(0xDCDCE3),
        chrome_hover: Color::rgba(0x1C1C21, 0.08),
        close_hover: Color::rgb(0xE81123),
        close_hover_fg: Color::rgb(0xFFFFFF),
    };

    pub const DARK: Self = Self {
        dark: true,
        canvas: Color::rgb(0x18181C),
        card: Color::rgb(0x222227),
        card_hover: Color::rgb(0x2A2A31),
        card_border: Color::rgb(0x383841),
        input_border: Color::rgb(0x5B5B69),
        paper_bg: Color::rgb(0x2B251E),
        paper_border: Color::rgb(0x43392D),
        paper_glow: Color::rgba(0xD99B3D, 0.24),
        paper_grid: Color::rgba(0xF3E6D2, 0.085),
        paper_ink: Color::rgb(0xF3E6D2),
        paper_muted: Color::rgb(0xC8B89D),
        text: Color::rgb(0xEDEDF2),
        text_secondary: Color::rgb(0xD2D2DC),
        text_muted: Color::rgb(0xAAAAB8),
        primary: Color::rgb(0x4D9DFB),
        primary_hover: Color::rgb(0x71B1FF),
        primary_pressed: Color::rgb(0x3B8AE8),
        primary_fg: Color::rgb(0x00132E),
        pill_bg: Color::rgb(0x243242),
        pill_fg: Color::rgb(0x83BBFF),
        secondary_btn: Color::rgb(0x2A2A31),
        secondary_btn_hover: Color::rgb(0x34343E),
        secondary_btn_pressed: Color::rgb(0x3E3E4A),
        track: Color::rgb(0x34343E),
        success: Color::rgb(0x76D8A7),
        success_soft: Color::rgb(0x20392F),
        warning: Color::rgb(0xEFBD7B),
        warning_soft: Color::rgb(0x3E3023),
        danger: Color::rgb(0xFF9BA6),
        danger_hover: Color::rgb(0xFFB3BC),
        danger_pressed: Color::rgb(0xE8808C),
        danger_soft: Color::rgb(0x41242B),
        danger_fg: Color::rgb(0x31181E),
        focus_ring: Color::rgb(0x83BBFF),
        window_border: Color::rgb(0x383841),
        chrome_hover: Color::rgba(0xFFFFFF, 0.09),
        close_hover: Color::rgb(0xC42B1C),
        close_hover_fg: Color::rgb(0xFFFFFF),
    };

    pub fn current() -> Self {
        if detect_dark_mode() {
            Self::DARK
        } else {
            Self::LIGHT
        }
    }
}

pub fn detect_dark_mode() -> bool {
    let mut value = 1u32;
    let mut size = std::mem::size_of::<u32>() as u32;
    unsafe {
        let status = RegGetValueW(
            HKEY_CURRENT_USER,
            w!(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"),
            w!("AppsUseLightTheme"),
            RRF_RT_REG_DWORD,
            None,
            Some((&raw mut value).cast()),
            Some(&mut size),
        );
        status.is_ok() && value == 0
    }
}

pub fn animations_enabled() -> bool {
    let mut enabled: i32 = 1;
    unsafe {
        let ok = SystemParametersInfoW(
            SPI_GETCLIENTAREAANIMATION,
            0,
            Some((&raw mut enabled).cast()),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        );
        ok.is_ok() && enabled != 0
    }
}
