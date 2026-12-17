use super::*;
use std::io::{Cursor, Write};
use windows::Win32::{Graphics::Gdi::DeleteObject, UI::Shell::SHCreateMemStream};

fn sample(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut zip = rawzip::ZipArchiveWriter::new(Vec::new());
    for (path, data) in files {
        let (mut entry, config) = zip.new_file(*path).start().unwrap();
        let mut writer = config.wrap(&mut entry);
        writer.write_all(data).unwrap();
        let (_, descriptor) = writer.finish().unwrap();
        entry.finish(descriptor).unwrap();
    }
    zip.finish().unwrap()
}

const MANIFEST: &[u8] = br#"{"packageFormatVersion":4,"packageType":"character","contentKind":"character","contentManifest":"payload/character-pack.json"}"#;
const CHARACTER: &[u8] = br#"{"presentation":{"avatar":"art/head.png"}}"#;

#[test]
fn nested_avatar_and_fallback() {
    let render = |avatar: &[u8]| {
        let bytes = sample(&[
            ("manifest.json", MANIFEST),
            ("payload/character-pack.json", CHARACTER),
            ("payload/art/head.png", avatar),
        ]);
        preview::render(Cursor::new(bytes), 128).unwrap()
    };
    let fallback = render(b"not a PNG");
    assert_eq!(fallback, render(&vec![0; 2 * 1024 * 1024 + 1]));
    let actual = render(include_bytes!("../../../assets/icon.png"));
    assert_ne!(actual, fallback);
    assert_ne!(actual.get_pixel(23, 114), actual.get_pixel(0, 0));
    assert_ne!(actual.get_pixel(107, 114), actual.get_pixel(0, 0));
    assert!(preview::render(Cursor::new(b"invalid"), 128).is_none());
}

#[test]
fn com_stream_produces_a_shell_bitmap() {
    let bytes = sample(&[(
        "manifest.json",
        br#"{"packageFormatVersion":4,"packageType":"function-plugin","contentKind":"plugin"}"#,
    )]);
    unsafe {
        let mut pointer = ptr::null_mut();
        DllGetClassObject(&PROVIDER, &IClassFactory::IID, &mut pointer)
            .ok()
            .unwrap();
        let factory = IClassFactory::from_raw(pointer);
        let provider: IThumbnailProvider = factory.CreateInstance(None).unwrap();
        let init: IInitializeWithStream = provider.cast().unwrap();
        let stream = SHCreateMemStream(Some(&bytes)).unwrap();
        init.Initialize(&stream, 0).unwrap();
        assert!(init.Initialize(&stream, 0).is_err());
        let mut bitmap = HBITMAP::default();
        let mut alpha = WTS_ALPHATYPE::default();
        provider.GetThumbnail(256, &mut bitmap, &mut alpha).unwrap();
        assert_eq!(alpha, WTSAT_ARGB);
        assert!(DeleteObject(bitmap.into()).as_bool());
        assert_eq!(DllCanUnloadNow(), S_FALSE);
    }
    assert_eq!(DllCanUnloadNow(), S_OK);
}

#[test]
#[ignore = "Set DESKET_PREVIEW_DIR to a folder of local v4 packages"]
fn render_local_packages() {
    let directory = std::env::var_os("DESKET_PREVIEW_DIR").unwrap();
    let output = std::path::Path::new(env!("OUT_DIR"));
    let mut count = 0;
    for entry in std::fs::read_dir(directory).unwrap() {
        let path = entry.unwrap().path();
        if path
            .extension()
            .is_some_and(|extension| extension == "petpkg")
        {
            let file = std::fs::File::open(&path).unwrap();
            let image = preview::render(file, 256).unwrap();
            let destination = output.join(path.file_name().unwrap()).with_extension("png");
            image.save(&destination).unwrap();
            println!("{}", destination.display());
            count += 1;
        }
    }
    assert!(count > 0);
}
