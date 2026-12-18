use ruzstd::decoding::StreamingDecoder;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write},
    path::{Component, Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

pub const FOOTER_MAGIC: &[u8; 8] = b"DSKTPK01";
pub const FOOTER_SIZE: u64 = 72;
const MAX_MANIFEST_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveManifest {
    pub version: String,
    pub arch: String,
    pub install_id: String,
    pub publisher: String,
    pub product_name: String,
    pub thumbnail_dll: String,
    pub thumbnail_hash: String,
    pub total_uncompressed_bytes: u64,
    pub compression: String,
    #[serde(default)]
    pub notices_summary: String,
    pub files: Vec<ArchiveFileEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveFileEntry {
    pub path: String,
    pub size: u64,
    pub sha256: String,
    #[serde(default)]
    pub group: Option<String>,
}

#[derive(Debug, Clone)]
pub struct OverlayFooter {
    pub manifest_offset: u64,
    pub manifest_len: u64,
    pub payload_offset: u64,
    pub payload_len: u64,
    pub payload_sha256: [u8; 32],
}

#[derive(Debug, Clone)]
pub struct EmbeddedArchive {
    pub executable: PathBuf,
    pub footer: OverlayFooter,
    pub manifest: ArchiveManifest,
}

#[derive(Debug)]
pub enum ArchiveError {
    NotPresent,
    Corrupt(String),
    Canceled,
    Io(io::Error),
}

impl From<io::Error> for ArchiveError {
    fn from(err: io::Error) -> Self {
        Self::Io(err)
    }
}

impl std::fmt::Display for ArchiveError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotPresent => write!(f, "no embedded payload"),
            Self::Corrupt(msg) => write!(f, "archive corrupt: {msg}"),
            Self::Canceled => write!(f, "canceled"),
            Self::Io(err) => write!(f, "io error: {err}"),
        }
    }
}

fn parse_footer(bytes: &[u8; 72], boundary: u64) -> Option<OverlayFooter> {
    if &bytes[0..8] != FOOTER_MAGIC {
        return None;
    }
    let manifest_offset = u64::from_le_bytes(bytes[8..16].try_into().ok()?);
    let manifest_len = u64::from_le_bytes(bytes[16..24].try_into().ok()?);
    let payload_offset = u64::from_le_bytes(bytes[24..32].try_into().ok()?);
    let payload_len = u64::from_le_bytes(bytes[32..40].try_into().ok()?);
    let mut payload_sha256 = [0u8; 32];
    payload_sha256.copy_from_slice(&bytes[40..72]);

    if manifest_len == 0 || manifest_len > MAX_MANIFEST_BYTES || payload_len == 0 {
        return None;
    }
    let manifest_end = manifest_offset.checked_add(manifest_len)?;
    let payload_end = payload_offset.checked_add(payload_len)?;
    if manifest_end > payload_offset || payload_end > boundary.checked_sub(FOOTER_SIZE)? {
        return None;
    }
    Some(OverlayFooter {
        manifest_offset,
        manifest_len,
        payload_offset,
        payload_len,
        payload_sha256,
    })
}

/// Returns the file offset of the PE Authenticode Security Directory if present,
/// allowing the overlay footer to be located even after `signtool` appends a signature.
fn pe_security_offset(file: &mut File, file_len: u64) -> Option<u64> {
    file.seek(SeekFrom::Start(0x3C)).ok()?;
    let mut buf4 = [0u8; 4];
    file.read_exact(&mut buf4).ok()?;
    let pe_offset = u32::from_le_bytes(buf4) as u64;
    if pe_offset.checked_add(24)? > file_len {
        return None;
    }
    file.seek(SeekFrom::Start(pe_offset)).ok()?;
    let mut sig = [0u8; 4];
    file.read_exact(&mut sig).ok()?;
    if &sig != b"PE\0\0" {
        return None;
    }
    let opt_offset = pe_offset + 24;
    file.seek(SeekFrom::Start(opt_offset)).ok()?;
    let mut magic = [0u8; 2];
    file.read_exact(&mut magic).ok()?;
    let magic = u16::from_le_bytes(magic);
    // DataDirectory[4] (IMAGE_DIRECTORY_ENTRY_SECURITY) offset inside OptionalHeader:
    // PE32 (0x10B): 96 + 4*8 = 128; PE32+ (0x20B): 112 + 4*8 = 144.
    let sec_dir_rel = match magic {
        0x10B => 128u64,
        0x20B => 144u64,
        _ => return None,
    };
    file.seek(SeekFrom::Start(opt_offset + sec_dir_rel)).ok()?;
    let mut dir = [0u8; 8];
    file.read_exact(&mut dir).ok()?;
    let cert_offset = u32::from_le_bytes(dir[0..4].try_into().ok()?) as u64;
    let cert_size = u32::from_le_bytes(dir[4..8].try_into().ok()?) as u64;
    if cert_offset >= FOOTER_SIZE && cert_size > 0 && cert_offset.checked_add(cert_size)? <= file_len {
        Some(cert_offset)
    } else {
        None
    }
}

fn read_footer_at(file: &mut File, boundary: u64) -> Option<OverlayFooter> {
    if boundary < FOOTER_SIZE {
        return None;
    }
    file.seek(SeekFrom::Start(boundary - FOOTER_SIZE)).ok()?;
    let mut bytes = [0u8; 72];
    file.read_exact(&mut bytes).ok()?;
    parse_footer(&bytes, boundary)
}

pub fn inspect_overlay(path: &Path) -> Result<EmbeddedArchive, ArchiveError> {
    let mut file = File::open(path)?;
    let file_len = file.metadata()?.len();
    if file_len < FOOTER_SIZE {
        return Err(ArchiveError::NotPresent);
    }

    let mut footer = read_footer_at(&mut file, file_len);
    if footer.is_none() {
        if let Some(cert_offset) = pe_security_offset(&mut file, file_len) {
            // signtool may insert 0..7 padding bytes before WIN_CERTIFICATE for 8-byte alignment.
            for pad in 0..8u64 {
                if let Some(boundary) = cert_offset.checked_sub(pad) {
                    if let Some(found) = read_footer_at(&mut file, boundary) {
                        footer = Some(found);
                        break;
                    }
                }
            }
        }
    }

    let footer = footer.ok_or(ArchiveError::NotPresent)?;
    file.seek(SeekFrom::Start(footer.manifest_offset))?;
    let mut manifest_bytes = vec![0u8; footer.manifest_len as usize];
    file.read_exact(&mut manifest_bytes)?;
    let manifest: ArchiveManifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|err| ArchiveError::Corrupt(format!("invalid manifest json: {err}")))?;
    if manifest.compression != "zstd" {
        return Err(ArchiveError::Corrupt(format!(
            "unsupported compression: {}",
            manifest.compression
        )));
    }
    for entry in &manifest.files {
        validate_relative_path(&entry.path)?;
    }

    Ok(EmbeddedArchive {
        executable: path.to_path_buf(),
        footer,
        manifest,
    })
}

pub fn validate_relative_path(rel: &str) -> Result<PathBuf, ArchiveError> {
    if rel.is_empty() || rel.len() > 512 || rel.contains(['\\', ':', '\0']) || rel.starts_with('/') {
        return Err(ArchiveError::Corrupt(format!("unsafe path: {rel}")));
    }
    let mut out = PathBuf::new();
    for segment in rel.split('/') {
        if matches!(segment, "" | "." | "..") {
            return Err(ArchiveError::Corrupt(format!("unsafe path segment: {rel}")));
        }
        let stem = segment.split('.').next().unwrap_or(segment).to_ascii_uppercase();
        if matches!(
            stem.as_str(),
            "CON" | "PRN" | "AUX" | "NUL"
                | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9"
                | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9"
        ) {
            return Err(ArchiveError::Corrupt(format!("reserved path name: {rel}")));
        }
        out.push(segment);
    }
    for comp in out.components() {
        if !matches!(comp, Component::Normal(_)) {
            return Err(ArchiveError::Corrupt(format!("non-normal path: {rel}")));
        }
    }
    Ok(out)
}

struct HashingReader<R> {
    inner: R,
    hasher: Sha256,
}

impl<R: Read> HashingReader<R> {
    fn new(inner: R) -> Self {
        Self {
            inner,
            hasher: Sha256::new(),
        }
    }

    fn finalize(self) -> [u8; 32] {
        self.hasher.finalize().into()
    }
}

impl<R: Read> Read for HashingReader<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let count = self.inner.read(buf)?;
        if count > 0 {
            self.hasher.update(&buf[..count]);
        }
        Ok(count)
    }
}

pub fn hex_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

pub fn extract_to_staging<F>(
    archive: &EmbeddedArchive,
    staging_dir: &Path,
    include_packages: bool,
    cancel: &AtomicBool,
    mut on_progress: F,
) -> Result<Vec<String>, ArchiveError>
where
    F: FnMut(u64, u64, &str),
{
    fs::create_dir_all(staging_dir)?;
    let mut file = File::open(&archive.executable)?;
    file.seek(SeekFrom::Start(archive.footer.payload_offset))?;
    let bounded = BufReader::with_capacity(256 * 1024, file.take(archive.footer.payload_len));
    let hashing = HashingReader::new(bounded);
    let mut decoder = StreamingDecoder::new(hashing)
        .map_err(|err| ArchiveError::Corrupt(format!("zstd header error: {err}")))?;

    let total = archive.manifest.total_uncompressed_bytes.max(1);
    let mut processed = 0u64;
    let mut written_paths = Vec::with_capacity(archive.manifest.files.len());
    let mut buffer = vec![0u8; 128 * 1024];

    for entry in &archive.manifest.files {
        if cancel.load(Ordering::Relaxed) {
            return Err(ArchiveError::Canceled);
        }
        let rel_path = validate_relative_path(&entry.path)?;
        let should_write = match entry.group.as_deref() {
            Some("packages") => include_packages,
            _ => true,
        };

        let mut writer = if should_write {
            let dest = staging_dir.join(&rel_path);
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent)?;
            }
            Some(BufWriter::with_capacity(128 * 1024, File::create(&dest)?))
        } else {
            None
        };

        let mut file_hasher = Sha256::new();
        let mut remaining = entry.size;
        while remaining > 0 {
            if cancel.load(Ordering::Relaxed) {
                return Err(ArchiveError::Canceled);
            }
            let want = remaining.min(buffer.len() as u64) as usize;
            let n = decoder.read(&mut buffer[..want]).map_err(|err| {
                ArchiveError::Corrupt(format!("zstd decode error on {}: {err}", entry.path))
            })?;
            if n == 0 {
                return Err(ArchiveError::Corrupt(format!(
                    "unexpected eof while reading {}",
                    entry.path
                )));
            }
            file_hasher.update(&buffer[..n]);
            if let Some(ref mut w) = writer {
                w.write_all(&buffer[..n])?;
            }
            remaining -= n as u64;
            processed = processed.saturating_add(n as u64);
            on_progress(processed.min(total), total, &entry.path);
        }

        if let Some(mut w) = writer {
            w.flush()?;
            written_paths.push(entry.path.clone());
        }

        let actual_hash = hex_encode(&file_hasher.finalize());
        if !actual_hash.eq_ignore_ascii_case(&entry.sha256) {
            return Err(ArchiveError::Corrupt(format!(
                "file sha256 mismatch for {}",
                entry.path
            )));
        }
    }

    // Drain any remaining Zstd frame footer bytes so the compressed payload hash covers everything.
    let mut tail = [0u8; 256];
    let extra = decoder
        .read(&mut tail)
        .map_err(|err| ArchiveError::Corrupt(format!("zstd trailer error: {err}")))?;
    if extra > 0 {
        return Err(ArchiveError::Corrupt(
            "unexpected trailing uncompressed bytes in payload".into(),
        ));
    }

    let mut hashing = decoder.into_inner();
    // Drain any unread compressed trailer bytes (e.g., if decoder stopped right at frame end).
    let mut drain = [0u8; 4096];
    while hashing.read(&mut drain)? > 0 {}

    let actual_payload_hash = hashing.finalize();
    if actual_payload_hash != archive.footer.payload_sha256 {
        return Err(ArchiveError::Corrupt("payload sha256 mismatch".into()));
    }

    Ok(written_paths)
}
