use flate2::read::DeflateDecoder;
use image::{imageops, ImageReader, Limits, Rgba, RgbaImage};
use rawzip::{CompressionMethod, ReaderAt, ZipArchive};
use serde_json::Value;
use std::io::{Cursor, Read, Seek};

const METADATA_LIMIT: u64 = 1024 * 1024;
const AVATAR_LIMIT: u64 = 2 * METADATA_LIMIT;

fn entry(
    archive: &ZipArchive<impl ReaderAt>,
    buffer: &mut [u8],
    name: &str,
    limit: u64,
) -> Option<Vec<u8>> {
    let mut entries = archive.entries(buffer);
    for _ in 0..archive.entries_hint() {
        let file = entries.next_entry().ok()??;
        if file.file_path().as_bytes() != name.as_bytes() {
            continue;
        }
        if file.uncompressed_size_hint() > limit || file.compressed_size_hint() > limit + 4096 {
            return None;
        }
        let local = archive.get_entry(file.wayfinder()).ok()?;
        let reader: Box<dyn Read + '_> = match file.compression_method() {
            CompressionMethod::STORE => Box::new(local.reader()),
            CompressionMethod::DEFLATE => Box::new(DeflateDecoder::new(local.reader())),
            _ => return None,
        };
        let mut bytes = Vec::new();
        local
            .verifying_reader(reader)
            .take(limit + 1)
            .read_to_end(&mut bytes)
            .ok()?;
        return (bytes.len() as u64 == file.uncompressed_size_hint()).then_some(bytes);
    }
    None
}

fn payload_path(name: &str) -> bool {
    name.len() <= 960
        && name.starts_with("payload/")
        && !name.contains(['\\', ':', '\0'])
        && name.split('/').all(|part| !matches!(part, "" | "." | ".."))
}

fn portrait(
    archive: &ZipArchive<impl ReaderAt>,
    buffer: &mut [u8],
    manifest: &Value,
) -> Option<RgbaImage> {
    let name = manifest["contentManifest"].as_str()?;
    if !payload_path(name) {
        return None;
    }
    let data = entry(archive, buffer, name, METADATA_LIMIT)?;
    let character: Value = serde_json::from_slice(&data).ok()?;
    let path = format!("payload/{}", character["presentation"]["avatar"].as_str()?);
    if !payload_path(&path) {
        return None;
    }
    let bytes = entry(archive, buffer, &path, AVATAR_LIMIT)?;
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(2048);
    limits.max_image_height = Some(2048);
    limits.max_alloc = Some(32 * METADATA_LIMIT);
    reader.limits(limits);
    let avatar = reader.decode().ok()?.into_rgba8();
    let (width, height) = avatar.dimensions();
    if height > width * 5 / 4 {
        let side = (height / 2).min(width).max(1);
        return Some(imageops::crop_imm(&avatar, (width - side) / 2, 0, side, side).to_image());
    }
    Some(avatar)
}

macro_rules! art {
    ($kind:literal) => {
        include_bytes!(concat!(env!("OUT_DIR"), "/", $kind, ".png")).as_slice()
    };
}

pub fn render(stream: impl Read + Seek, size: u32) -> Option<RgbaImage> {
    let mut buffer = vec![0; 65536];
    let archive = ZipArchive::from_seekable(stream, &mut buffer).ok()?;
    if archive.entries_hint() > 10004
        || archive.end_offset() > 1024 * METADATA_LIMIT
        || archive
            .end_offset()
            .checked_sub(archive.directory_offset())?
            > 4 * METADATA_LIMIT
    {
        return None;
    }
    let data = entry(&archive, &mut buffer, "manifest.json", METADATA_LIMIT)?;
    let manifest: Value = serde_json::from_slice(&data).ok()?;
    if manifest["packageFormatVersion"] != 4 {
        return None;
    }
    let kind = manifest["contentKind"].as_str()?;
    let badge = match (manifest["packageType"].as_str()?, kind) {
        ("character", "character") => art!("character"),
        ("collection", "collection") => art!("collection"),
        ("asset-extension", "appearance") => art!("appearance"),
        ("asset-extension", "media") => art!("media"),
        ("asset-extension", "story") => art!("story"),
        ("asset-extension", "theme") => art!("theme"),
        ("asset-extension", "animation") => art!("animation"),
        ("function-plugin", "plugin") => art!("plugin"),
        _ => return None,
    };
    let avatar = if kind == "character" {
        portrait(&archive, &mut buffer, &manifest)
    } else {
        None
    };
    let square = avatar
        .as_ref()
        .is_some_and(|img| img.width() == img.height());
    let subject = avatar.or_else(|| {
        image::load_from_memory(art!("package"))
            .ok()
            .map(|image| image.into_rgba8())
    })?;
    let mut tile = RgbaImage::from_pixel(512, 512, Rgba([255, 248, 234, 255]));
    let scale = if square {
        512.0 / subject.width() as f64
    } else {
        (490.0 / subject.width() as f64).min(444.0 / subject.height() as f64)
    };
    let width = (subject.width() as f64 * scale).round() as u32;
    let height = (subject.height() as f64 * scale).round() as u32;
    let subject = imageops::resize(&subject, width.max(1), height.max(1), imageops::Triangle);
    imageops::overlay(
        &mut tile,
        &subject,
        (512 - width) as i64 / 2,
        450_u32.saturating_sub(height) as i64 / 2,
    );
    imageops::overlay(
        &mut tile,
        &image::load_from_memory(badge).ok()?.into_rgba8(),
        0,
        352,
    );
    Some(imageops::resize(&tile, size, size, imageops::Triangle))
}
