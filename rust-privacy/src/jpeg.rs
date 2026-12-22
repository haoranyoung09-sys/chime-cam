/// Strict JPEG sanitizer: allowlists image-coding markers only and strips
/// APP1 (EXIF/GPS/XMP), APP2-APP15 (ICC/IPTC/Adobe/MPF), non-minimal APP0,
/// COM (comments), and any trailing polyglot bytes after EOI.

use crate::{PrivacyError, StripReport};

pub fn sanitize(data: &[u8]) -> Result<(Vec<u8>, StripReport), PrivacyError> {
    if data.len() < 4 || data[0] != 0xFF || data[1] != 0xD8 {
        return Err(PrivacyError::MalformedImage("Invalid JPEG SOI header"));
    }

    let mut out = Vec::with_capacity(data.len());
    out.extend_from_slice(&[0xFF, 0xD8]);

    let mut report = StripReport::default();
    let mut pos = 2usize;
    let mut seen_sof = false;
    let mut seen_sos = false;
    let mut seen_eoi = false;

    while pos < data.len() {
        // JPEG markers must begin with 0xFF (allowing optional 0xFF fill bytes)
        if data[pos] != 0xFF {
            return Err(PrivacyError::MalformedImage(
                "Expected JPEG marker prefix 0xFF",
            ));
        }
        while pos < data.len() && data[pos] == 0xFF {
            pos += 1;
        }
        if pos >= data.len() {
            return Err(PrivacyError::MalformedImage(
                "Truncated JPEG marker at EOF",
            ));
        }

        let marker = data[pos];
        pos += 1;

        // End of Image
        if marker == 0xD9 {
            out.extend_from_slice(&[0xFF, 0xD9]);
            seen_eoi = true;
            if pos < data.len() {
                let trailing = data.len() - pos;
                report.record("TRAILING_DATA", trailing);
            }
            break;
        }

        // Reject illegal markers outside entropy scan (0x00 stuffing, nested SOI 0xD8)
        if marker == 0x00 || marker == 0xD8 {
            return Err(PrivacyError::MalformedImage(
                "Unexpected JPEG marker in segment stream",
            ));
        }

        // Standalone markers without a length field
        if marker == 0x01 || (0xD0..=0xD7).contains(&marker) {
            out.extend_from_slice(&[0xFF, marker]);
            continue;
        }

        // Markers with a 2-byte big-endian length field (includes length bytes itself)
        if pos + 2 > data.len() {
            return Err(PrivacyError::MalformedImage(
                "Truncated JPEG segment length",
            ));
        }
        let seg_len = u16::from_be_bytes([data[pos], data[pos + 1]]) as usize;
        if seg_len < 2 || pos + seg_len > data.len() {
            return Err(PrivacyError::MalformedImage(
                "Invalid or out-of-bounds JPEG segment length",
            ));
        }

        let seg_slice = &data[pos..pos + seg_len];
        let payload = &seg_slice[2..];
        pos += seg_len;

        match marker {
            // Frame headers (SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15)
            0xC0..=0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF => {
                seen_sof = true;
                out.extend_from_slice(&[0xFF, marker]);
                out.extend_from_slice(seg_slice);
            }
            // Essential decoding tables & parameters: DHT, DAC, DQT, DNL, DRI
            0xC4 | 0xCC | 0xDB | 0xDC | 0xDD => {
                out.extend_from_slice(&[0xFF, marker]);
                out.extend_from_slice(seg_slice);
            }
            // APP0: keep ONLY minimal 16-byte JFIF header with 0x0 thumbnail
            0xE0 => {
                let is_minimal_jfif = seg_len == 16
                    && payload.len() == 14
                    && &payload[0..5] == b"JFIF\0"
                    && payload[12] == 0
                    && payload[13] == 0;
                if is_minimal_jfif {
                    out.extend_from_slice(&[0xFF, marker]);
                    out.extend_from_slice(seg_slice);
                } else {
                    report.record("APP0(META)", seg_len + 2);
                }
            }
            // Start of Scan (SOS) followed by entropy-coded bitstream
            0xDA => {
                seen_sos = true;
                out.extend_from_slice(&[0xFF, marker]);
                out.extend_from_slice(seg_slice);

                let scan_start = pos;
                let next_marker_pos = scan_entropy_data(data, pos)?;
                out.extend_from_slice(&data[scan_start..next_marker_pos]);
                pos = next_marker_pos;
            }
            // APP1: EXIF / GPS / XMP
            0xE1 => {
                let tag = if payload.starts_with(b"Exif\0\0") {
                    "APP1(EXIF/GPS)"
                } else if payload.starts_with(b"http://ns.adobe.com/xap") {
                    "APP1(XMP)"
                } else {
                    "APP1"
                };
                report.record(tag, seg_len + 2);
            }
            // APP2..APP15: ICC, MPF, IPTC, Adobe, etc.
            0xE2..=0xEF => {
                let tag = match marker {
                    0xE2 => "APP2(ICC/MPF)",
                    0xED => "APP13(IPTC)",
                    0xEE => "APP14(Adobe)",
                    _ => "APPn(META)",
                };
                report.record(tag, seg_len + 2);
            }
            // Comment marker
            0xFE => {
                report.record("COM(COMMENT)", seg_len + 2);
            }
            // Strip any other non-essential/unknown markers safely
            _ => {
                report.record("UNKNOWN_MARKER", seg_len + 2);
            }
        }
    }

    if !seen_sof || !seen_sos || !seen_eoi {
        return Err(PrivacyError::MalformedImage(
            "Incomplete JPEG stream (missing SOF, SOS, or EOI)",
        ));
    }

    Ok((out, report))
}

fn scan_entropy_data(data: &[u8], start: usize) -> Result<usize, PrivacyError> {
    let mut i = start;
    while i < data.len() {
        if data[i] != 0xFF {
            i += 1;
            continue;
        }
        let run_start = i;
        while i < data.len() && data[i] == 0xFF {
            i += 1;
        }
        if i >= data.len() {
            return Err(PrivacyError::MalformedImage(
                "Truncated JPEG entropy-coded scan",
            ));
        }
        let next = data[i];
        // Single 0xFF followed by 0x00 is byte-stuffed data inside scan
        if next == 0x00 && i - run_start == 1 {
            i += 1;
            continue;
        }
        // Restart markers (RST0..RST7) are legal inside entropy scans
        if (0xD0..=0xD7).contains(&next) {
            i += 1;
            continue;
        }
        // Any other marker terminates the entropy-coded scan
        return Ok(run_start);
    }
    Err(PrivacyError::MalformedImage(
        "Unterminated JPEG entropy scan before EOI",
    ))
}
