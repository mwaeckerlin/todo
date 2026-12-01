//! Calendar dates and UTC timestamps.
use std::time::{Duration, SystemTime, UNIX_EPOCH};

fn since_epoch() -> Duration { SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default() }

pub fn now_seconds() -> i64 { since_epoch().as_secs() as i64 }

pub fn now_millis() -> i64 { since_epoch().as_millis() as i64 }

/// The calendar date of a day number counted from 1970-01-01.
fn civil(days: i64) -> (i64, u32, u32) {
    let shifted = days + 719468;
    let era = shifted.div_euclid(146097);
    let of_era = shifted - era * 146097;
    let year_of_era = (of_era - of_era / 1460 + of_era / 36524 - of_era / 146096) / 365;
    let of_year = of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted_month = (5 * of_year + 2) / 153;
    let day = (of_year - (153 * shifted_month + 2) / 5 + 1) as u32;
    let month = (if shifted_month < 10 { shifted_month + 3 } else { shifted_month - 9 }) as u32;
    (year_of_era + era * 400 + i64::from(month <= 2), month, day)
}

/// The current UTC time with milliseconds, such as `2026-11-29T12:34:56.789Z`.
pub fn stamp() -> String {
    let now = since_epoch();
    let seconds = now.as_secs() as i64;
    let (year, month, day) = civil(seconds.div_euclid(86400));
    let time = seconds.rem_euclid(86400);
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z", time / 3600, time / 60 % 60, time % 60, now.subsec_millis())
}

/// Today's UTC date as `YYYY-MM-DD`.
pub fn today() -> String {
    let (year, month, day) = civil(now_seconds().div_euclid(86400));
    format!("{year:04}-{month:02}-{day:02}")
}

fn leap(year: i64) -> bool { year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) }

fn month_length(year: i64, month: u32) -> u32 {
    match month { 2 if leap(year) => 29, 2 => 28, 4 | 6 | 9 | 11 => 30, _ => 31 }
}

/// Leading digits of `text`, at least one and at most `width`.
fn number(text: &str, width: usize) -> Option<(i64, &str)> {
    let length = text.bytes().take(width).take_while(u8::is_ascii_digit).count();
    if length == 0 { return None; }
    Some((text[..length].parse().ok()?, &text[length..]))
}

/// A date written as year, month and day with `separator` between them: up to four year digits unless signed,
/// one or two month and day digits.
pub fn date(text: &str, separator: &str) -> Option<(i64, u32, u32)> {
    let (year, rest) = match text.strip_prefix('+') {
        Some(rest) => number(rest, 9)?,
        None => match text.strip_prefix('-') {
            Some(rest) => { let (value, rest) = number(rest, 9)?; (-value, rest) }
            None => number(text, 4)?,
        },
    };
    let (month, rest) = number(rest.strip_prefix(separator)?, 2)?;
    let (day, rest) = number(rest.strip_prefix(separator)?, 2)?;
    let (month, day) = (u32::try_from(month).ok()?, u32::try_from(day).ok()?);
    if !rest.is_empty() || !(1..=12).contains(&month) || day == 0 || day > month_length(year, month) || year.abs() > 262143 { return None; }
    Some((year, month, day))
}

/// A date as `YYYY-MM-DD`, with a sign before a year outside 0 to 9999.
pub fn iso((year, month, day): (i64, u32, u32)) -> String {
    if (0..=9999).contains(&year) { format!("{year:04}-{month:02}-{day:02}") } else { format!("{year:+05}-{month:02}-{day:02}") }
}

/// An RFC 3339 timestamp: date, `T` or a space, time with optional fraction, and `Z` or a numeric offset.
pub fn rfc3339(text: &str) -> bool {
    let bytes = text.as_bytes();
    let digits = |range: std::ops::Range<usize>| -> Option<u32> {
        let part = bytes.get(range)?;
        if part.iter().all(u8::is_ascii_digit) { std::str::from_utf8(part).ok()?.parse().ok() } else { None }
    };
    let (Some(year), Some(month), Some(day), Some(hour), Some(minute), Some(second)) = (digits(0..4), digits(5..7), digits(8..10), digits(11..13), digits(14..16), digits(17..19)) else { return false };
    if bytes.get(4) != Some(&b'-') || bytes.get(7) != Some(&b'-') || !matches!(bytes.get(10), Some(b'T' | b't' | b' ')) || bytes.get(13) != Some(&b':') || bytes.get(16) != Some(&b':') { return false; }
    if !(1..=12).contains(&month) || day == 0 || day > month_length(i64::from(year), month) || hour > 23 || minute > 59 || second > 60 { return false; }
    let mut position = 19;
    if bytes.get(position) == Some(&b'.') {
        let fraction = bytes[position + 1..].iter().take_while(|byte| byte.is_ascii_digit()).count();
        if fraction == 0 { return false; }
        position += 1 + fraction;
    }
    match bytes.get(position) {
        Some(b'Z' | b'z') => position + 1 == bytes.len(),
        Some(b'+' | b'-') => {
            let (Some(hours), Some(minutes)) = (digits(position + 1..position + 3), digits(position + 4..position + 6)) else { return false };
            bytes.get(position + 3) == Some(&b':') && hours < 24 && minutes < 60 && position + 6 == bytes.len()
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_and_timestamps_keep_their_accepted_forms() {
        assert_eq!(civil(0), (1970, 1, 1));
        assert_eq!(civil(20786), (2026, 11, 29));
        assert_eq!(civil(-1), (1969, 12, 31));
        assert_eq!(date("2026-11-29", "-").map(iso).as_deref(), Some("2026-11-29"));
        assert_eq!(date("2026-1-5", "-").map(iso).as_deref(), Some("2026-01-05"));
        assert_eq!(date("20261101", "").map(iso).as_deref(), Some("2026-11-01"));
        assert_eq!(date("2024-02-29", "-").map(iso).as_deref(), Some("2024-02-29"));
        assert!(date("2026-11-30", "-") > date("2026-9-30", "-"));
        for invalid in ["2026-02-29", "2026-13-01", "2026-11-31", "2026-11-29x", "", "2026/11/29", "2026-11-"] { assert_eq!(date(invalid, "-"), None, "{invalid}"); }
        assert_eq!(date("20261301", ""), None);
        assert!(stamp().ends_with('Z') && stamp().len() == 24 && rfc3339(&stamp()));
        assert!(rfc3339("2026-11-29T12:00:00+01:00") && rfc3339("2026-11-29 12:00:00.5z"));
        for invalid in ["2026-11-29", "2026-11-29T25:00:00Z", "2026-11-29T12:00:00", "2026-11-29T12:00:00.Z", "2026-11-29T12:00:00+0100"] { assert!(!rfc3339(invalid), "{invalid}"); }
        assert_eq!(today().len(), 10);
    }
}
