/// Strict PNG sanitizer: verifies chunk CRC-32 checksums, allowlists only
/// essential visual chunks, strips eXIf/tEXt/zTXt/iTXt/tIME/iCCP/ancillary
/// metadata, and removes any trailing polyglot bytes after IEND.

use crate::crc32;
use crate::{PrivacyError, StripReport};

pub const PNG_SIGNATURE: [u8; 8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

fn is_allowed_chunk(chunk_type: &[u8; 4]) -> bool {
    matches!(
        chunk_type,
        b"IHDR"
            | b"PLTE"
            | b"IDAT"
            | b"IEND"
            | b"tRNS"
            | b"sRGB"
            | b"gAMA"
            | b"cHRM"
            | b"pHYs"
            | b"bKGD"
    )
}

pub fn sanitize(data: &[u8]) -> Result<(Vec<u8>, StripReport), PrivacyError> {
    if data.len() < 8 || data[0..8] != PNG_SIGNATURE {
        return Err(PrivacyError::MalformedImage("Invalid PNG signature"));
    }

    let mut out = Vec::with_capacity(data.len());
    out.extend_from_slice(&PNG_SIGNATURE);

    let mut report = StripReport::default();
    let mut pos = 8usize;
    let mut chunk_index = 0usize;
    let mut seen_idat = false;
    let mut seen_iend = false;

    while pos < data.len() {
        if pos + 12 > data.len() {
            return Err(PrivacyError::MalformedImage("Truncated PNG chunk header"));
        }

        let chunk_len = u32::from_be_bytes([data[pos], data[pos + 1], data[pos + 2], data[pos + 3]])
            as usize;
        let type_bytes: [u8; 4] = [data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]];

        if !type_bytes.iter().all(|b| b.is_ascii_alphabetic()) {
            return Err(PrivacyError::MalformedImage("Invalid PNG chunk type bytes"));
        }

        let total_chunk_bytes = chunk_len
            .checked_add(12)
            .ok_or(PrivacyError::MalformedImage("PNG chunk length overflow"))?;
        let chunk_end = pos
            .checked_add(total_chunk_bytes)
            .ok_or(PrivacyError::MalformedImage("PNG chunk bounds overflow"))?;
        if chunk_end > data.len() {
            return Err(PrivacyError::MalformedImage(
                "PNG chunk exceeds file bounds",
            ));
        }

        // Verify chunk CRC-32 over [type + payload]
        let crc_start = pos + 4;
        let crc_end = pos + 8 + chunk_len;
        let expected_crc = crc32::checksum(&data[crc_start..crc_end]);
        let stored_crc = u32::from_be_bytes([
            data[crc_end],
            data[crc_end + 1],
            data[crc_end + 2],
            data[crc_end + 3],
        ]);
        if expected_crc != stored_crc {
            return Err(PrivacyError::MalformedImage(
                "PNG chunk CRC-32 checksum mismatch",
            ));
        }

        if chunk_index == 0 {
            if &type_bytes != b"IHDR" || chunk_len != 13 {
                return Err(PrivacyError::MalformedImage(
                    "PNG must begin with valid 13-byte IHDR chunk",
                ));
            }
            let width = u32::from_be_bytes([
                data[pos + 8],
                data[pos + 9],
                data[pos + 10],
                data[pos + 11],
            ]);
            let height = u32::from_be_bytes([
                data[pos + 12],
                data[pos + 13],
                data[pos + 14],
                data[pos + 15],
            ]);
            if width == 0 || height == 0 {
                return Err(PrivacyError::MalformedImage(
                    "PNG IHDR has zero width or height",
                ));
            }
        } else if &type_bytes == b"IHDR" {
            return Err(PrivacyError::MalformedImage("Duplicate PNG IHDR chunk"));
        }

        if &type_bytes == b"IDAT" {
            seen_idat = true;
        }

        if &type_bytes == b"IEND" {
            if chunk_len != 0 {
                return Err(PrivacyError::MalformedImage("PNG IEND must be empty"));
            }
            out.extend_from_slice(&data[pos..chunk_end]);
            seen_iend = true;
            pos = chunk_end;
            if pos < data.len() {
                report.record("TRAILING_DATA", data.len() - pos);
            }
            break;
        }

        if is_allowed_chunk(&type_bytes) {
            out.extend_from_slice(&data[pos..chunk_end]);
        } else {
            let name = std::str::from_utf8(&type_bytes).unwrap_or("META");
            report.record(&format!("PNG({name})"), total_chunk_bytes);
        }

        pos = chunk_end;
        chunk_index += 1;
    }

    if !seen_idat || !seen_iend {
        return Err(PrivacyError::MalformedImage(
            "Incomplete PNG stream (missing IDAT or IEND)",
        ));
    }

    Ok((out, report))
}
