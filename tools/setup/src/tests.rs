use crate::{
    archive::{
        extract_to_staging, hex_encode, inspect_overlay, validate_relative_path, ArchiveError,
        ArchiveFileEntry, ArchiveManifest, FOOTER_MAGIC,
    },
    engine::{check_directory_managed, is_valid_install_dir, EngineErrorKind, MANIFEST_FILENAME},
};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::atomic::AtomicBool,
};

fn temp_test_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "desket-setup-ut-{tag}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&dir).unwrap();
    dir
}

/// Builds a minimal valid uncompressed Zstd frame (RLE/raw block) containing `data`
/// so tests have zero external compressor dependency.
fn zstd_raw_frame(data: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    // Zstd magic number: 0xFD2FB528 LE
    out.extend_from_slice(&0xFD2FB528u32.to_le_bytes());
    // Frame_Header_Descriptor: Single_Segment_Flag=1 (0x20), FCS_Field_Size=0 (1-byte FCS when single segment and len < 256)
    assert!(data.len() < 256);
    out.push(0x20);
    out.push(data.len() as u8);
    // Block header (3 bytes LE): Last_Block=1 (bit 0), Block_Type=0 (Raw, bits 1..2), Block_Size = data.len() << 3
    let bh = 1u32 | ((data.len() as u32) << 3);
    out.extend_from_slice(&bh.to_le_bytes()[..3]);
    out.extend_from_slice(data);
    out
}

fn build_fake_overlay_exe(
    path: &Path,
    files: &[(&str, &[u8], Option<&str>)],
    corrupt_payload: bool,
) {
    let mut exe_bytes = b"MZfake-pe-stub-bytes-0123456789".to_vec();
    let mut raw_stream = Vec::new();
    let mut entries = Vec::new();

    for &(rel, content, group) in files {
        let mut h = Sha256::new();
        h.update(content);
        entries.push(ArchiveFileEntry {
            path: rel.to_string(),
            size: content.len() as u64,
            sha256: hex_encode(&h.finalize()),
            group: group.map(ToString::to_string),
        });
        raw_stream.extend_from_slice(content);
    }

    let manifest = ArchiveManifest {
        version: "0.2.0-test".into(),
        arch: "x64".into(),
        install_id: "Desket-test-12345678".into(),
        publisher: "Time Inside Studio".into(),
        product_name: "Desket".into(),
        thumbnail_dll: "desket-thumbnail-0123456789abcdef.dll".into(),
        thumbnail_hash: "0123456789abcdef".into(),
        total_uncompressed_bytes: raw_stream.len() as u64,
        compression: "zstd".into(),
        notices_summary: "MIT License".into(),
        files: entries,
    };

    let manifest_bytes = serde_json::to_vec(&manifest).unwrap();
    let mut compressed = zstd_raw_frame(&raw_stream);
    let mut payload_hasher = Sha256::new();
    payload_hasher.update(&compressed);
    let mut payload_sha: [u8; 32] = payload_hasher.finalize().into();
    if corrupt_payload {
        payload_sha[0] ^= 0xFF;
        let last = compressed.len() - 1;
        compressed[last] ^= 0x01;
    }

    let manifest_offset = exe_bytes.len() as u64;
    let manifest_len = manifest_bytes.len() as u64;
    exe_bytes.extend_from_slice(&manifest_bytes);

    let payload_offset = exe_bytes.len() as u64;
    let payload_len = compressed.len() as u64;
    exe_bytes.extend_from_slice(&compressed);

    exe_bytes.extend_from_slice(FOOTER_MAGIC);
    exe_bytes.extend_from_slice(&manifest_offset.to_le_bytes());
    exe_bytes.extend_from_slice(&manifest_len.to_le_bytes());
    exe_bytes.extend_from_slice(&payload_offset.to_le_bytes());
    exe_bytes.extend_from_slice(&payload_len.to_le_bytes());
    exe_bytes.extend_from_slice(&payload_sha);

    let mut f = fs::File::create(path).unwrap();
    f.write_all(&exe_bytes).unwrap();
}

#[test]
fn validates_archive_relative_paths() {
    assert!(validate_relative_path("desket.exe").is_ok());
    assert!(validate_relative_path("assets/ui/icon.png").is_ok());
    assert!(validate_relative_path("../escape.exe").is_err());
    assert!(validate_relative_path("a/../b.txt").is_err());
    assert!(validate_relative_path(r"a\b.txt").is_err());
    assert!(validate_relative_path("/abs/file").is_err());
    assert!(validate_relative_path("C:/file").is_err());
    assert!(validate_relative_path("sub/CON.txt").is_err());
}

#[test]
fn validates_install_dir_paths() {
    assert!(is_valid_install_dir(Path::new(r"C:\Users\Alice\AppData\Local\Programs\Desket")));
    assert!(!is_valid_install_dir(Path::new(r"C:\")));
    assert!(!is_valid_install_dir(Path::new("relative/dir")));
    assert!(!is_valid_install_dir(Path::new(r"C:\Temp\..\Desket")));
}

#[test]
fn extracts_overlay_and_respects_optional_packages_group() {
    let root = temp_test_dir("overlay");
    let exe = root.join("Setup.exe");
    build_fake_overlay_exe(
        &exe,
        &[
            ("desket.exe", b"hello-desket", None),
            ("sub/config.json", b"{\"ok\":true}", None),
            (
                "desket-thumbnail-0123456789abcdef.dll",
                b"thumb-dll",
                Some("packages"),
            ),
        ],
        false,
    );

    let archive = inspect_overlay(&exe).expect("overlay should parse");
    assert_eq!(archive.manifest.version, "0.2.0-test");

    let staging_all = root.join("staging-all");
    let cancel = AtomicBool::new(false);
    let written = extract_to_staging(&archive, &staging_all, true, &cancel, |_, _, _| {})
        .expect("extract all should succeed");
    assert_eq!(written.len(), 3);
    assert_eq!(fs::read(staging_all.join("desket.exe")).unwrap(), b"hello-desket");
    assert_eq!(
        fs::read(staging_all.join("desket-thumbnail-0123456789abcdef.dll")).unwrap(),
        b"thumb-dll"
    );

    let staging_no_pkg = root.join("staging-nopkg");
    let written_no_pkg =
        extract_to_staging(&archive, &staging_no_pkg, false, &cancel, |_, _, _| {})
            .expect("extract without packages should succeed");
    assert_eq!(written_no_pkg.len(), 2);
    assert!(!staging_no_pkg
        .join("desket-thumbnail-0123456789abcdef.dll")
        .exists());

    let _ = fs::remove_dir_all(root);
}

#[test]
fn rejects_corrupted_overlay_payload() {
    let root = temp_test_dir("corrupt");
    let exe = root.join("Corrupt.exe");
    build_fake_overlay_exe(&exe, &[("desket.exe", b"payload-data", None)], true);

    let archive = inspect_overlay(&exe).expect("manifest still parses");
    let staging = root.join("staging");
    let cancel = AtomicBool::new(false);
    let err = extract_to_staging(&archive, &staging, true, &cancel, |_, _, _| {}).unwrap_err();
    assert!(matches!(err, ArchiveError::Corrupt(_)));

    let _ = fs::remove_dir_all(root);
}

#[test]
fn rejects_unmanaged_non_empty_directory() {
    let root = temp_test_dir("unmanaged");
    let dir = root.join("target");
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("random-user-file.txt"), b"keep me").unwrap();

    let err = check_directory_managed("Desket-test-99999999", &dir).unwrap_err();
    assert_eq!(err.kind, EngineErrorKind::UnmanagedDir);
    assert_eq!(err.exit_code(), 11);

    // Once manifest marker exists, it is recognized as managed.
    fs::write(dir.join(MANIFEST_FILENAME), b"{}").unwrap();
    assert_eq!(
        check_directory_managed("Desket-test-99999999", &dir).unwrap(),
        true
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn creates_shortcut_on_fresh_worker_thread() {
    let root = temp_test_dir("shortcut-thread");
    let target = root.join("desket.exe");
    fs::write(&target, b"dummy").unwrap();
    let lnk = root.join("Desket.lnk");

    let target_clone = target.clone();
    let lnk_clone = lnk.clone();
    let root_clone = root.clone();
    let handle = std::thread::spawn(move || {
        crate::system::create_shortcut(&lnk_clone, &target_clone, &root_clone, "Desket")
    });
    handle
        .join()
        .expect("worker thread panicked")
        .expect("create_shortcut should initialize COM on worker thread");
    assert!(lnk.exists());

    let _ = fs::remove_dir_all(root);
}
