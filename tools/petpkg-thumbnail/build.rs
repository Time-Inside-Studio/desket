use std::{env, process::Command};

fn main() {
    println!("cargo:rerun-if-changed=art.ps1");
    println!("cargo:rerun-if-changed=../../assets/icon.png");
    let status = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            include_str!("art.ps1"),
        ])
        .env("DESKET_ART", env::var_os("OUT_DIR").unwrap())
        .status()
        .expect("Windows PowerShell is required for installer artwork");
    assert!(status.success(), "Failed to render installer artwork");
}
