//! ChimeCam Rust/WASM Privacy Engine
//!
//! Performs client-side magic-byte validation, EXIF/GPS/XMP/IPTC/comment/trailing-byte
//! stripping for JPEG, PNG, and WebP, hard <=500KB output enforcement, and FIPS 180-4
//! SHA-256 integrity hashing before any photo bytes leave the device.

pub mod crc32;
pub mod jpeg;
pub mod png;
pub mod sha256;
pub mod webp;

use std::alloc::{alloc, dealloc, Layout};
use std::cell::UnsafeCell;

pub const DEFAULT_MAX_BYTES: usize = 500 * 1024; // 512,000 bytes (500 KB)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImageFormat {
    Jpeg,
    Png,
    Webp,
}

impl ImageFormat {
    pub fn as_str(self) -> &'static str {
        match self {
            ImageFormat::Jpeg => "jpeg",
            ImageFormat::Png => "png",
            ImageFormat::Webp => "webp",
        }
    }

    pub fn mime(self) -> &'static str {
        match self {
            ImageFormat::Jpeg => "image/jpeg",
            ImageFormat::Png => "image/png",
            ImageFormat::Webp => "image/webp",
        }
    }
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct StripReport {
    pub metadata_bytes_removed: usize,
    pub stripped_segments: usize,
    pub stripped_tags: Vec<String>,
}

impl StripReport {
    pub fn record(&mut self, tag: &str, bytes: usize) {
        self.metadata_bytes_removed = self.metadata_bytes_removed.saturating_add(bytes);
        self.stripped_segments = self.stripped_segments.saturating_add(1);
        if !self.stripped_tags.iter().any(|t| t == tag) && self.stripped_tags.len() < 16 {
            self.stripped_tags.push(tag.to_string());
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PrivacyError {
    EmptyInput,
    UnsupportedFormat,
    MalformedImage(&'static str),
    PayloadTooLarge { actual: usize, max: usize },
}

impl PrivacyError {
    pub fn code(&self) -> &'static str {
        match self {
            PrivacyError::EmptyInput => "EMPTY_INPUT",
            PrivacyError::UnsupportedFormat => "UNSUPPORTED_FORMAT",
            PrivacyError::MalformedImage(_) => "MALFORMED_IMAGE",
            PrivacyError::PayloadTooLarge { .. } => "PAYLOAD_TOO_LARGE",
        }
    }

    pub fn numeric_code(&self) -> i32 {
        match self {
            PrivacyError::EmptyInput => 1,
            PrivacyError::UnsupportedFormat => 2,
            PrivacyError::MalformedImage(_) => 3,
            PrivacyError::PayloadTooLarge { .. } => 4,
        }
    }

    pub fn message(&self) -> String {
        match self {
            PrivacyError::EmptyInput => "Image buffer is empty".to_string(),
            PrivacyError::UnsupportedFormat => {
                "Unsupported file signature (only JPEG, PNG, and WebP are permitted)".to_string()
            }
            PrivacyError::MalformedImage(detail) => format!("Malformed image: {detail}"),
            PrivacyError::PayloadTooLarge { actual, max } => {
                format!("Sanitized image ({actual} bytes) exceeds limit ({max} bytes)")
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SanitizeOutput {
    pub format: ImageFormat,
    pub original_size: usize,
    pub sanitized_size: usize,
    pub report: StripReport,
    pub sha256_hex: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InspectOutput {
    pub format: ImageFormat,
    pub original_size: usize,
    pub report: StripReport,
}

/// Validates image magic bytes strictly (rejects SVG, HTML, scripts, PDF, GIF, etc.).
pub fn detect_format(data: &[u8]) -> Result<ImageFormat, PrivacyError> {
    if data.is_empty() {
        return Err(PrivacyError::EmptyInput);
    }
    if data.len() >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF {
        return Ok(ImageFormat::Jpeg);
    }
    if data.len() >= 8 && data[0..8] == png::PNG_SIGNATURE {
        return Ok(ImageFormat::Png);
    }
    if data.len() >= 12 && &data[0..4] == b"RIFF" && &data[8..12] == b"WEBP" {
        return Ok(ImageFormat::Webp);
    }
    Err(PrivacyError::UnsupportedFormat)
}

/// Validates magic bytes + container integrity and inspects removable metadata
/// without enforcing final compressed size (useful pre-compression).
pub fn inspect_image(data: &[u8]) -> Result<InspectOutput, PrivacyError> {
    let format = detect_format(data)?;
    let (_clean, report) = match format {
        ImageFormat::Jpeg => jpeg::sanitize(data)?,
        ImageFormat::Png => png::sanitize(data)?,
        ImageFormat::Webp => webp::sanitize(data)?,
    };
    Ok(InspectOutput {
        format,
        original_size: data.len(),
        report,
    })
}

/// Full privacy pipeline:
/// 1. Magic-byte verification (JPEG / PNG / WebP only)
/// 2. Container-level stripping of EXIF, GPS, XMP, IPTC, comments, ancillary chunks & trailing bytes
/// 3. Hard output size enforcement (`sanitized.len() <= max_bytes`)
/// 4. FIPS 180-4 SHA-256 digest of the sanitized payload
pub fn sanitize_image(data: &[u8], max_bytes: usize) -> Result<SanitizeOutput, PrivacyError> {
    let effective_max = if max_bytes == 0 {
        DEFAULT_MAX_BYTES
    } else {
        max_bytes
    };
    let format = detect_format(data)?;
    let (bytes, report) = match format {
        ImageFormat::Jpeg => jpeg::sanitize(data)?,
        ImageFormat::Png => png::sanitize(data)?,
        ImageFormat::Webp => webp::sanitize(data)?,
    };

    if bytes.len() > effective_max {
        return Err(PrivacyError::PayloadTooLarge {
            actual: bytes.len(),
            max: effective_max,
        });
    }

    let sha256_hex = sha256::digest_hex(&bytes);
    let sanitized_size = bytes.len();

    Ok(SanitizeOutput {
        format,
        original_size: data.len(),
        sanitized_size,
        report,
        sha256_hex,
        bytes,
    })
}

// ============================================================================
// Compact binary envelope + minimal zero-dependency WASM C-ABI
// Envelope layout: [u32 LE meta_json_len][UTF-8 meta JSON][raw sanitized bytes]
// ============================================================================

fn escape_json_str(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn format_tags_json(tags: &[String]) -> String {
    let mut out = String::from("[");
    for (i, tag) in tags.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push_str(&escape_json_str(tag));
    }
    out.push(']');
    out
}

fn encode_envelope(meta_json: &str, payload: &[u8]) -> Vec<u8> {
    let meta_bytes = meta_json.as_bytes();
    let mut buf = Vec::with_capacity(4 + meta_bytes.len() + payload.len());
    buf.extend_from_slice(&(meta_bytes.len() as u32).to_le_bytes());
    buf.extend_from_slice(meta_bytes);
    buf.extend_from_slice(payload);
    buf
}

fn encode_error_envelope(err: &PrivacyError) -> Vec<u8> {
    let json = format!(
        "{{\"ok\":false,\"errorCode\":{},\"errorMessage\":{}}}",
        escape_json_str(err.code()),
        escape_json_str(&err.message())
    );
    encode_envelope(&json, &[])
}

struct ResultSlot {
    buf: UnsafeCell<Vec<u8>>,
}

// SAFETY: wasm32-unknown-unknown executes in a single-threaded linear memory.
// Host code reads result bytes synchronously before invoking the next WASM export.
unsafe impl Sync for ResultSlot {}

static RESULT_SLOT: ResultSlot = ResultSlot {
    buf: UnsafeCell::new(Vec::new()),
};

fn store_result(data: Vec<u8>) {
    // SAFETY: single-threaded WASM host calls exports sequentially.
    unsafe {
        *RESULT_SLOT.buf.get() = data;
    }
}

#[no_mangle]
pub extern "C" fn wasm_alloc(len: usize) -> *mut u8 {
    let size = len.max(1);
    let Ok(layout) = Layout::from_size_align(size, 1) else {
        return std::ptr::null_mut();
    };
    // SAFETY: size >= 1 and alignment == 1 is always a valid Layout.
    unsafe { alloc(layout) }
}

#[no_mangle]
pub extern "C" fn wasm_dealloc(ptr: *mut u8, len: usize) {
    if ptr.is_null() {
        return;
    }
    let size = len.max(1);
    if let Ok(layout) = Layout::from_size_align(size, 1) {
        // SAFETY: ptr was allocated by wasm_alloc with the same len and align=1.
        unsafe { dealloc(ptr, layout) };
    }
}

#[no_mangle]
pub extern "C" fn wasm_result_ptr() -> *const u8 {
    // SAFETY: single-threaded WASM access.
    unsafe { (*RESULT_SLOT.buf.get()).as_ptr() }
}

#[no_mangle]
pub extern "C" fn wasm_result_len() -> usize {
    // SAFETY: single-threaded WASM access.
    unsafe { (*RESULT_SLOT.buf.get()).len() }
}

#[no_mangle]
pub extern "C" fn wasm_clear_result() {
    store_result(Vec::new());
}

#[no_mangle]
pub extern "C" fn wasm_inspect_image(input_ptr: *const u8, input_len: usize) -> i32 {
    if input_ptr.is_null() || input_len == 0 {
        let err = PrivacyError::EmptyInput;
        let code = err.numeric_code();
        store_result(encode_error_envelope(&err));
        return code;
    }

    // SAFETY: host allocated [input_ptr..input_ptr + input_len] in WASM linear memory.
    let slice = unsafe { std::slice::from_raw_parts(input_ptr, input_len) };

    match inspect_image(slice) {
        Ok(info) => {
            let json = format!(
                "{{\"ok\":true,\"format\":{},\"mime\":{},\"originalSize\":{},\"metadataBytesRemoved\":{},\"strippedSegments\":{},\"strippedTags\":{}}}",
                escape_json_str(info.format.as_str()),
                escape_json_str(info.format.mime()),
                info.original_size,
                info.report.metadata_bytes_removed,
                info.report.stripped_segments,
                format_tags_json(&info.report.stripped_tags),
            );
            store_result(encode_envelope(&json, &[]));
            0
        }
        Err(err) => {
            let code = err.numeric_code();
            store_result(encode_error_envelope(&err));
            code
        }
    }
}

#[no_mangle]
pub extern "C" fn wasm_sanitize_image(
    input_ptr: *const u8,
    input_len: usize,
    max_bytes: usize,
) -> i32 {
    if input_ptr.is_null() || input_len == 0 {
        let err = PrivacyError::EmptyInput;
        let code = err.numeric_code();
        store_result(encode_error_envelope(&err));
        return code;
    }

    // SAFETY: host allocated [input_ptr..input_ptr + input_len] in WASM linear memory.
    let slice = unsafe { std::slice::from_raw_parts(input_ptr, input_len) };

    match sanitize_image(slice, max_bytes) {
        Ok(res) => {
            let json = format!(
                "{{\"ok\":true,\"format\":{},\"mime\":{},\"originalSize\":{},\"sanitizedSize\":{},\"metadataBytesRemoved\":{},\"strippedSegments\":{},\"strippedTags\":{},\"sha256\":{}}}",
                escape_json_str(res.format.as_str()),
                escape_json_str(res.format.mime()),
                res.original_size,
                res.sanitized_size,
                res.report.metadata_bytes_removed,
                res.report.stripped_segments,
                format_tags_json(&res.report.stripped_tags),
                escape_json_str(&res.sha256_hex),
            );
            store_result(encode_envelope(&json, &res.bytes));
            0
        }
        Err(err) => {
            let code = err.numeric_code();
            store_result(encode_error_envelope(&err));
            code
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_jpeg_segment(marker: u8, payload: &[u8]) -> Vec<u8> {
        let len = (payload.len() + 2) as u16;
        let mut seg = Vec::with_capacity(4 + payload.len());
        seg.push(0xFF);
        seg.push(marker);
        seg.extend_from_slice(&len.to_be_bytes());
        seg.extend_from_slice(payload);
        seg
    }

    fn build_sample_jpeg(extra_segments: &[Vec<u8>], trailing: &[u8]) -> Vec<u8> {
        let mut jpg = vec![0xFF, 0xD8];
        // Minimal 16-byte JFIF APP0 (0x0 thumbnail)
        let jfif = [
            b'J', b'F', b'I', b'F', 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
        ];
        jpg.extend_from_slice(&make_jpeg_segment(0xE0, &jfif));

        for seg in extra_segments {
            jpg.extend_from_slice(seg);
        }

        // Minimal DQT + SOF0 + DHT + SOS + entropy scan (including 0xFF 0x00 stuffing & RST0) + EOI
        jpg.extend_from_slice(&make_jpeg_segment(0xDB, &[0u8; 65]));
        jpg.extend_from_slice(&make_jpeg_segment(0xC0, &[8, 0, 1, 0, 1, 1, 1, 0x11, 0]));
        jpg.extend_from_slice(&make_jpeg_segment(0xC4, &[0u8; 20]));
        jpg.extend_from_slice(&make_jpeg_segment(0xDA, &[1, 1, 0, 0, 63, 0]));
        jpg.extend_from_slice(&[0x12, 0xFF, 0x00, 0x34, 0xFF, 0xD0, 0x56, 0x78]);
        jpg.extend_from_slice(&[0xFF, 0xD9]);
        jpg.extend_from_slice(trailing);
        jpg
    }

    fn make_png_chunk(chunk_type: &[u8; 4], payload: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(12 + payload.len());
        out.extend_from_slice(&(payload.len() as u32).to_be_bytes());
        out.extend_from_slice(chunk_type);
        out.extend_from_slice(payload);
        let crc = crc32::checksum(&out[4..]);
        out.extend_from_slice(&crc.to_be_bytes());
        out
    }

    fn build_sample_png(extra_chunks: &[(&[u8; 4], &[u8])], trailing: &[u8]) -> Vec<u8> {
        let mut out = png::PNG_SIGNATURE.to_vec();
        // 1x1 RGB IHDR
        let ihdr = [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0];
        out.extend_from_slice(&make_png_chunk(b"IHDR", &ihdr));
        for (ctype, payload) in extra_chunks {
            out.extend_from_slice(&make_png_chunk(ctype, payload));
        }
        // Minimal valid-looking IDAT payload
        out.extend_from_slice(&make_png_chunk(b"IDAT", &[0x78, 0x9C, 0x63, 0x60, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01]));
        out.extend_from_slice(&make_png_chunk(b"IEND", &[]));
        out.extend_from_slice(trailing);
        out
    }

    fn make_webp_chunk(fourcc: &[u8; 4], payload: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(8 + payload.len() + (payload.len() & 1));
        out.extend_from_slice(fourcc);
        out.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        out.extend_from_slice(payload);
        if payload.len() & 1 == 1 {
            out.push(0);
        }
        out
    }

    fn build_sample_webp(chunks: &[(&[u8; 4], &[u8])], trailing: &[u8]) -> Vec<u8> {
        let mut body = b"WEBP".to_vec();
        for (fourcc, payload) in chunks {
            body.extend_from_slice(&make_webp_chunk(fourcc, payload));
        }
        let mut out = Vec::with_capacity(8 + body.len() + trailing.len());
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&(body.len() as u32).to_le_bytes());
        out.extend_from_slice(&body);
        out.extend_from_slice(trailing);
        out
    }

    #[test]
    fn jpeg_strips_exif_xmp_comment_and_trailing_bytes() {
        let mut exif_payload = b"Exif\0\0".to_vec();
        exif_payload.extend_from_slice(b"GPSLatitude=39.9042,GPSLongitude=116.4074,iPhone16Pro");
        let xmp_payload = b"http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>secret</x:xmpmeta>".to_vec();
        let com_payload = b"Camera Serial #XYZ-9999".to_vec();

        let dirty = build_sample_jpeg(
            &[
                make_jpeg_segment(0xE1, &exif_payload),
                make_jpeg_segment(0xE1, &xmp_payload),
                make_jpeg_segment(0xFE, &com_payload),
            ],
            b"<script>alert(1)</script>",
        );

        let res = sanitize_image(&dirty, DEFAULT_MAX_BYTES).expect("jpeg sanitize should succeed");
        assert_eq!(res.format, ImageFormat::Jpeg);
        assert_eq!(res.report.stripped_segments, 4);
        assert!(res.report.metadata_bytes_removed > 100);
        assert!(!res.bytes.windows(4).any(|w| w == b"Exif"));
        assert!(!res.bytes.windows(3).any(|w| w == b"GPS"));
        assert!(!res.bytes.windows(6).any(|w| w == b"script"));
        assert_eq!(&res.bytes[0..2], &[0xFF, 0xD8]);
        assert_eq!(&res.bytes[res.bytes.len() - 2..], &[0xFF, 0xD9]);
        assert_eq!(res.sha256_hex, sha256::digest_hex(&res.bytes));

        // Re-sanitizing already sanitized JPEG should be idempotent (0 bytes removed)
        let second = sanitize_image(&res.bytes, DEFAULT_MAX_BYTES).expect("idempotent");
        assert_eq!(second.report.stripped_segments, 0);
        assert_eq!(second.bytes, res.bytes);
    }

    #[test]
    fn jpeg_progressive_multi_scan_preserved() {
        let mut jpg = vec![0xFF, 0xD8];
        jpg.extend_from_slice(&make_jpeg_segment(0xC2, &[8, 0, 1, 0, 1, 1, 1, 0x11, 0]));
        jpg.extend_from_slice(&make_jpeg_segment(0xDA, &[1, 1, 0, 0, 0, 0]));
        jpg.extend_from_slice(&[0xAA, 0xFF, 0x00, 0xBB]);
        jpg.extend_from_slice(&make_jpeg_segment(0xDA, &[1, 1, 0, 1, 63, 0]));
        jpg.extend_from_slice(&[0xCC, 0xDD]);
        jpg.extend_from_slice(&[0xFF, 0xD9]);

        let res = sanitize_image(&jpg, DEFAULT_MAX_BYTES).expect("progressive jpeg ok");
        assert_eq!(res.bytes, jpg);
    }

    #[test]
    fn png_strips_text_exif_time_and_trailing_bytes() {
        let dirty = build_sample_png(
            &[
                (b"eXIf", b"II*\0GPS_SECRET_DATA"),
                (b"tEXt", b"Author\0Alice Phone"),
                (b"tIME", &[0x07, 0xEA, 12, 22, 3, 0, 0]),
                (b"iTXt", b"Location\0\0\0\0\0Tokyo"),
            ],
            b"POLYGLOT_TAIL",
        );

        let res = sanitize_image(&dirty, DEFAULT_MAX_BYTES).expect("png sanitize should succeed");
        assert_eq!(res.format, ImageFormat::Png);
        assert_eq!(res.report.stripped_segments, 5);
        assert!(!res.bytes.windows(4).any(|w| w == b"eXIf"));
        assert!(!res.bytes.windows(4).any(|w| w == b"tEXt"));
        assert!(!res.bytes.windows(8).any(|w| w == b"POLYGLOT"));

        let second = sanitize_image(&res.bytes, DEFAULT_MAX_BYTES).expect("idempotent png");
        assert_eq!(second.report.stripped_segments, 0);
        assert_eq!(second.bytes, res.bytes);
    }

    #[test]
    fn png_rejects_corrupted_crc() {
        let mut png = build_sample_png(&[], &[]);
        // Flip a byte inside IHDR CRC
        let last_ihdr_crc_byte = 8 + 4 + 4 + 13 + 3;
        png[last_ihdr_crc_byte] ^= 0xFF;
        let err = sanitize_image(&png, DEFAULT_MAX_BYTES).unwrap_err();
        assert_eq!(err.code(), "MALFORMED_IMAGE");
    }

    #[test]
    fn webp_strips_exif_xmp_and_clears_vp8x_flags() {
        // VP8X flags: ICC(0x20) | Alpha(0x10) | EXIF(0x08) | XMP(0x04) = 0x3C
        let vp8x = [0x3C, 0, 0, 0, 0x0F, 0, 0, 0x0F, 0, 0];
        let dirty = build_sample_webp(
            &[
                (b"VP8X", &vp8x),
                (b"VP8 ", &[0x30, 0x01, 0x00, 0x9D, 0x01, 0x2A, 0x01]), // odd length tests padding
                (b"EXIF", b"Exif\0\0GPS=SECRET"),
                (b"XMP ", b"<x:xmpmeta>device</x:xmpmeta>"),
            ],
            b"TAIL_BYTES",
        );

        let res = sanitize_image(&dirty, DEFAULT_MAX_BYTES).expect("webp sanitize should succeed");
        assert_eq!(res.format, ImageFormat::Webp);
        assert_eq!(res.report.stripped_segments, 3);
        assert!(!res.bytes.windows(4).any(|w| w == b"EXIF"));
        assert!(!res.bytes.windows(4).any(|w| w == b"XMP "));
        assert!(!res.bytes.windows(4).any(|w| w == b"TAIL"));

        // Verify RIFF size header matches output.len() - 8
        let riff_size =
            u32::from_le_bytes([res.bytes[4], res.bytes[5], res.bytes[6], res.bytes[7]]) as usize;
        assert_eq!(riff_size + 8, res.bytes.len());

        // Verify VP8X flags preserved Alpha(0x10) while clearing ICC/EXIF/XMP
        // VP8X payload starts at offset 12 (RIFF+size+WEBP) + 8 (FourCC+size) = 20
        assert_eq!(res.bytes[20], 0x10);
    }

    #[test]
    fn rejects_spoofed_svg_html_and_empty_input() {
        assert_eq!(
            sanitize_image(b"", DEFAULT_MAX_BYTES).unwrap_err(),
            PrivacyError::EmptyInput
        );
        assert_eq!(
            sanitize_image(b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>", DEFAULT_MAX_BYTES).unwrap_err(),
            PrivacyError::UnsupportedFormat
        );
        assert_eq!(
            sanitize_image(b"GIF89a\x01\x00\x01\x00", DEFAULT_MAX_BYTES).unwrap_err(),
            PrivacyError::UnsupportedFormat
        );
    }

    #[test]
    fn enforces_max_bytes_after_stripping_metadata() {
        // Large EXIF pushes raw file over 250 bytes, but sanitized file is under 250 bytes -> OK!
        let huge_exif = vec![b'E'; 400];
        let dirty = build_sample_jpeg(&[make_jpeg_segment(0xE1, &huge_exif)], &[]);
        assert!(dirty.len() > 250);
        let ok = sanitize_image(&dirty, 250).expect("should succeed once metadata stripped");
        assert!(ok.sanitized_size <= 250);

        // If even sanitized bytes exceed limit -> PayloadTooLarge
        let err = sanitize_image(&dirty, 50).unwrap_err();
        assert_eq!(err.code(), "PAYLOAD_TOO_LARGE");
    }

    #[test]
    fn rejects_malformed_and_truncated_containers_without_panicking() {
        // Empty JPEG (SOI + EOI only, no SOF/SOS)
        assert_eq!(
            sanitize_image(&[0xFF, 0xD8, 0xFF, 0xD9], DEFAULT_MAX_BYTES)
                .unwrap_err()
                .code(),
            "MALFORMED_IMAGE"
        );
        // JPEG with illegal segment length < 2
        assert_eq!(
            sanitize_image(&[0xFF, 0xD8, 0xFF, 0xE1, 0x00, 0x01], DEFAULT_MAX_BYTES)
                .unwrap_err()
                .code(),
            "MALFORMED_IMAGE"
        );
        // PNG missing IDAT
        let mut png_no_idat = png::PNG_SIGNATURE.to_vec();
        png_no_idat.extend_from_slice(&make_png_chunk(
            b"IHDR",
            &[0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0],
        ));
        png_no_idat.extend_from_slice(&make_png_chunk(b"IEND", &[]));
        assert_eq!(
            sanitize_image(&png_no_idat, DEFAULT_MAX_BYTES)
                .unwrap_err()
                .code(),
            "MALFORMED_IMAGE"
        );
        // PNG with u32::MAX chunk length overflow guard
        let mut png_overflow = png::PNG_SIGNATURE.to_vec();
        png_overflow.extend_from_slice(&[0xFF, 0xFF, 0xFF, 0xFF, b'I', b'H', b'D', b'R', 0, 0, 0, 0]);
        assert_eq!(
            sanitize_image(&png_overflow, DEFAULT_MAX_BYTES)
                .unwrap_err()
                .code(),
            "MALFORMED_IMAGE"
        );
        // WebP with RIFF size smaller than 4-byte WEBP header
        let bad_webp = [b'R', b'I', b'F', b'F', 2, 0, 0, 0, b'W', b'E', b'B', b'P'];
        assert_eq!(
            sanitize_image(&bad_webp, DEFAULT_MAX_BYTES)
                .unwrap_err()
                .code(),
            "MALFORMED_IMAGE"
        );
        // JPEG with nested SOI (0xFF 0xD8) or illegal 0x00 marker outside scan
        assert_eq!(
            sanitize_image(&[0xFF, 0xD8, 0xFF, 0xD8, 0xFF, 0xD9], DEFAULT_MAX_BYTES)
                .unwrap_err()
                .code(),
            "MALFORMED_IMAGE"
        );
        assert_eq!(
            sanitize_image(&[0xFF, 0xD8, 0xFF, 0x00, 0xFF, 0xD9], DEFAULT_MAX_BYTES)
                .unwrap_err()
                .code(),
            "MALFORMED_IMAGE"
        );
        // PNG with zero width in IHDR
        let mut zero_png = png::PNG_SIGNATURE.to_vec();
        zero_png.extend_from_slice(&make_png_chunk(
            b"IHDR",
            &[0, 0, 0, 0, 0, 0, 0, 1, 8, 2, 0, 0, 0],
        ));
        zero_png.extend_from_slice(&make_png_chunk(b"IDAT", &[0x78, 0x9C, 0x63, 0x60, 0, 0, 0, 2, 0, 1]));
        zero_png.extend_from_slice(&make_png_chunk(b"IEND", &[]));
        assert_eq!(
            sanitize_image(&zero_png, DEFAULT_MAX_BYTES)
                .unwrap_err()
                .code(),
            "MALFORMED_IMAGE"
        );
    }

    #[test]
    fn webp_accepts_odd_final_chunk_without_eof_pad_and_normalizes_riff() {
        let vp8_odd = [0x30u8, 0x01, 0x00, 0x9D, 0x01, 0x2A, 0x01]; // 7 bytes (odd)
        let mut body = b"WEBP".to_vec();
        body.extend_from_slice(b"VP8 ");
        body.extend_from_slice(&(vp8_odd.len() as u32).to_le_bytes());
        body.extend_from_slice(&vp8_odd); // deliberately omit trailing 0 pad byte at EOF
        let mut webp = b"RIFF".to_vec();
        webp.extend_from_slice(&(body.len() as u32).to_le_bytes());
        webp.extend_from_slice(&body);

        let res = sanitize_image(&webp, DEFAULT_MAX_BYTES).expect("odd EOF WebP should normalize");
        let riff_size =
            u32::from_le_bytes([res.bytes[4], res.bytes[5], res.bytes[6], res.bytes[7]]) as usize;
        assert_eq!(riff_size + 8, res.bytes.len());
        assert_eq!(riff_size % 2, 0);
        assert_eq!(res.bytes[res.bytes.len() - 1], 0);
    }
}
