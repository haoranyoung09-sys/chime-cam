/// Strict WebP RIFF sanitizer: allowlists visual bitstream chunks only,
/// strips EXIF/XMP/ICCP/unknown metadata chunks, clears VP8X EXIF/XMP/ICC
/// flag bits so decoders remain strictly compliant, recalculates RIFF size,
/// and removes trailing polyglot bytes.

use crate::{PrivacyError, StripReport};

const VP8X_FLAG_ICCP: u8 = 0x20;
const VP8X_FLAG_EXIF: u8 = 0x08;
const VP8X_FLAG_XMP: u8 = 0x04;

pub fn sanitize(data: &[u8]) -> Result<(Vec<u8>, StripReport), PrivacyError> {
    if data.len() < 12 || &data[0..4] != b"RIFF" || &data[8..12] != b"WEBP" {
        return Err(PrivacyError::MalformedImage("Invalid WebP RIFF header"));
    }

    let declared_riff_size = u32::from_le_bytes([data[4], data[5], data[6], data[7]]) as usize;
    let container_end = declared_riff_size
        .checked_add(8)
        .ok_or(PrivacyError::MalformedImage("WebP RIFF size overflow"))?;

    if container_end < 12 || container_end > data.len() {
        return Err(PrivacyError::MalformedImage(
            "WebP RIFF container length exceeds input bounds",
        ));
    }

    let mut report = StripReport::default();
    if container_end < data.len() {
        report.record("TRAILING_DATA", data.len() - container_end);
    }

    let mut out = Vec::with_capacity(container_end);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&[0u8; 4]); // placeholder for updated RIFF length
    out.extend_from_slice(b"WEBP");

    let mut pos = 12usize;
    let mut seen_image_chunk = false;

    while pos < container_end {
        if pos + 8 > container_end {
            return Err(PrivacyError::MalformedImage("Truncated WebP chunk header"));
        }

        let fourcc: [u8; 4] = [data[pos], data[pos + 1], data[pos + 2], data[pos + 3]];
        let chunk_size =
            u32::from_le_bytes([data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]])
                as usize;
        let pad = chunk_size & 1;

        let payload_start = pos + 8;
        let payload_end = payload_start
            .checked_add(chunk_size)
            .ok_or(PrivacyError::MalformedImage("WebP chunk size overflow"))?;
        let next_pos = payload_end
            .checked_add(pad)
            .ok_or(PrivacyError::MalformedImage("WebP chunk pad overflow"))?;

        // Some encoders omit the single trailing RIFF pad byte when the final chunk
        // has an odd size (payload_end == container_end). Allow that EOF edge case
        // and always emit compliant even padding in the sanitized output.
        let effective_next = if payload_end == container_end && pad == 1 {
            container_end
        } else if payload_end > container_end || next_pos > container_end {
            return Err(PrivacyError::MalformedImage(
                "WebP chunk exceeds RIFF container bounds",
            ));
        } else {
            next_pos
        };

        match &fourcc {
            b"VP8 " | b"VP8L" | b"ANMF" => {
                seen_image_chunk = true;
                out.extend_from_slice(&data[pos..payload_end]);
                if pad == 1 {
                    out.push(0);
                }
            }
            b"ALPH" | b"ANIM" => {
                out.extend_from_slice(&data[pos..payload_end]);
                if pad == 1 {
                    out.push(0);
                }
            }
            b"VP8X" => {
                if chunk_size != 10 {
                    return Err(PrivacyError::MalformedImage(
                        "Invalid WebP VP8X chunk length (expected 10 bytes)",
                    ));
                }
                let mut vp8x_payload = [0u8; 10];
                vp8x_payload.copy_from_slice(&data[payload_start..payload_end]);
                // Clear EXIF, XMP, and ICCP presence flags because those chunks are stripped
                vp8x_payload[0] &= !(VP8X_FLAG_EXIF | VP8X_FLAG_XMP | VP8X_FLAG_ICCP);
                out.extend_from_slice(b"VP8X");
                out.extend_from_slice(&10u32.to_le_bytes());
                out.extend_from_slice(&vp8x_payload);
            }
            b"EXIF" => {
                report.record("WEBP(EXIF)", 8 + chunk_size + pad);
            }
            b"XMP " => {
                report.record("WEBP(XMP)", 8 + chunk_size + pad);
            }
            b"ICCP" => {
                report.record("WEBP(ICCP)", 8 + chunk_size + pad);
            }
            _ => {
                let name: String = fourcc
                    .iter()
                    .map(|&b| if b.is_ascii_graphic() { b as char } else { '?' })
                    .collect();
                report.record(&format!("WEBP({name})"), 8 + chunk_size + pad);
            }
        }

        pos = effective_next;
    }

    if !seen_image_chunk {
        return Err(PrivacyError::MalformedImage(
            "WebP container has no visual bitstream chunk",
        ));
    }

    let new_riff_size = u32::try_from(out.len() - 8)
        .map_err(|_| PrivacyError::MalformedImage("WebP output exceeds u32 RIFF size"))?;
    out[4..8].copy_from_slice(&new_riff_size.to_le_bytes());

    Ok((out, report))
}
