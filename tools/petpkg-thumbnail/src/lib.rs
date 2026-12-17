mod preview;
#[cfg(test)]
mod tests;

use std::{
    cell::OnceCell,
    ffi::c_void,
    io::{self, Read, Seek, SeekFrom},
    ptr,
    sync::atomic::{AtomicIsize, Ordering},
};
use windows::Win32::{
    Foundation::{
        CLASS_E_CLASSNOTAVAILABLE, CLASS_E_NOAGGREGATION, E_FAIL, E_POINTER, S_FALSE, S_OK,
    },
    Graphics::Gdi::{CreateDIBSection, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, HBITMAP},
    System::Com::{
        IClassFactory, IClassFactory_Impl, IStream, STREAM_SEEK_CUR, STREAM_SEEK_END,
        STREAM_SEEK_SET,
    },
    UI::Shell::{
        IThumbnailProvider, IThumbnailProvider_Impl,
        PropertiesSystem::{IInitializeWithStream, IInitializeWithStream_Impl},
        WTSAT_ARGB, WTS_ALPHATYPE,
    },
};
use windows_core::{implement, IUnknown, Interface, Ref, Result, BOOL, GUID, HRESULT};

const PROVIDER: GUID = GUID::from_u128(0x3e90ab9e_0a5a_4f2a_b0df_3fc66c7f02b7);
static LOCKS: AtomicIsize = AtomicIsize::new(0);

struct Lifetime;

impl Lifetime {
    fn acquire() -> Self {
        LOCKS.fetch_add(1, Ordering::SeqCst);
        Self
    }
}

impl Drop for Lifetime {
    fn drop(&mut self) {
        LOCKS.fetch_sub(1, Ordering::SeqCst);
    }
}

#[no_mangle]
extern "system" fn DllCanUnloadNow() -> HRESULT {
    if LOCKS.load(Ordering::SeqCst) == 0 {
        S_OK
    } else {
        S_FALSE
    }
}

#[no_mangle]
unsafe extern "system" fn DllGetClassObject(
    class: *const GUID,
    iid: *const GUID,
    out: *mut *mut c_void,
) -> HRESULT {
    if class.is_null() || iid.is_null() || out.is_null() {
        return E_POINTER;
    }
    *out = ptr::null_mut();
    if *class != PROVIDER {
        return CLASS_E_CLASSNOTAVAILABLE;
    }
    let factory: IClassFactory = Factory {
        _lifetime: Lifetime::acquire(),
    }
    .into();
    factory.query(iid, out)
}

#[implement(IClassFactory)]
struct Factory {
    _lifetime: Lifetime,
}

impl IClassFactory_Impl for Factory_Impl {
    fn CreateInstance(
        &self,
        outer: Ref<IUnknown>,
        iid: *const GUID,
        out: *mut *mut c_void,
    ) -> Result<()> {
        if iid.is_null() || out.is_null() {
            return Err(E_POINTER.into());
        }
        unsafe { *out = ptr::null_mut() };
        if !outer.is_null() {
            return Err(CLASS_E_NOAGGREGATION.into());
        }
        let provider: IThumbnailProvider = Provider {
            stream: OnceCell::new(),
            _lifetime: Lifetime::acquire(),
        }
        .into();
        unsafe { provider.query(iid, out).ok() }
    }

    fn LockServer(&self, lock: BOOL) -> Result<()> {
        LOCKS.fetch_add(if lock.as_bool() { 1 } else { -1 }, Ordering::SeqCst);
        Ok(())
    }
}

struct Stream<'stream>(&'stream IStream);

impl Read for Stream<'_> {
    fn read(&mut self, bytes: &mut [u8]) -> io::Result<usize> {
        let mut count = 0;
        let size = u32::try_from(bytes.len()).map_err(io::Error::other)?;
        unsafe {
            self.0
                .Read(bytes.as_mut_ptr().cast(), size, Some(&mut count))
                .ok()
        }
        .map_err(io::Error::other)?;
        Ok(count as usize)
    }
}

impl Seek for Stream<'_> {
    fn seek(&mut self, from: SeekFrom) -> io::Result<u64> {
        let (offset, origin) = match from {
            SeekFrom::Start(pos) => (
                i64::try_from(pos).map_err(io::Error::other)?,
                STREAM_SEEK_SET,
            ),
            SeekFrom::End(pos) => (pos, STREAM_SEEK_END),
            SeekFrom::Current(pos) => (pos, STREAM_SEEK_CUR),
        };
        let mut position = 0;
        unsafe { self.0.Seek(offset, origin, Some(&mut position)) }.map_err(io::Error::other)?;
        Ok(position)
    }
}

#[implement(IThumbnailProvider, IInitializeWithStream)]
struct Provider {
    stream: OnceCell<IStream>,
    _lifetime: Lifetime,
}

impl IInitializeWithStream_Impl for Provider_Impl {
    fn Initialize(&self, stream: Ref<IStream>, _: u32) -> Result<()> {
        self.stream
            .set(stream.ok()?.clone())
            .map_err(|_| E_FAIL.into())
    }
}

impl IThumbnailProvider_Impl for Provider_Impl {
    fn GetThumbnail(
        &self,
        requested: u32,
        bitmap: *mut HBITMAP,
        alpha: *mut WTS_ALPHATYPE,
    ) -> Result<()> {
        if bitmap.is_null() || alpha.is_null() {
            return Err(E_POINTER.into());
        }
        unsafe { *bitmap = HBITMAP::default() };
        let stream = self.stream.get().ok_or(E_FAIL)?;
        let size = requested.clamp(1, 512);
        let mut tile = std::panic::catch_unwind(|| preview::render(Stream(stream), size))
            .ok()
            .flatten()
            .ok_or(E_FAIL)?;
        for pixel in tile.pixels_mut() {
            pixel.0.swap(0, 2);
        }
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: size as i32,
                biHeight: -(size as i32),
                biPlanes: 1,
                biBitCount: 32,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bits = ptr::null_mut();
        unsafe {
            let result = CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0)?;
            ptr::copy_nonoverlapping(tile.as_ptr(), bits.cast(), tile.len());
            *bitmap = result;
            *alpha = WTSAT_ARGB;
        }
        Ok(())
    }
}
