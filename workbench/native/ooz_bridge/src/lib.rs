use std::slice;

/// Decompresses a single Oodle-compressed block (Kraken / Mermaid / Selkie / Leviathan / etc.)
/// into a caller-allocated buffer of exact uncompressed size `dst_len`.
///
/// Returns `0` on success, negative error code on failure.
#[no_mangle]
pub unsafe extern "C" fn ooz_decompress(
    src: *const u8,
    src_len: usize,
    dst: *mut u8,
    dst_len: usize,
) -> i32 {
    if src.is_null() || dst.is_null() {
        return -1;
    }
    if dst_len == 0 {
        return 0;
    }
    if src_len == 0 {
        return -2;
    }
    let src_slice = slice::from_raw_parts(src, src_len);
    let dst_slice = slice::from_raw_parts_mut(dst, dst_len);

    let mut extractor = oozextract::Extractor::new();
    match extractor.read_from_slice(src_slice, dst_slice) {
        Ok(written) => {
            if written == dst_len {
                0
            } else {
                -3
            }
        }
        Err(_) => -4,
    }
}
