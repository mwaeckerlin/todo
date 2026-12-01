//! Arithmetic, number formats and text rules with the exact results of the first renderer, measured on amd64.
use std::fmt::Write;

/// A JSON value in the form the drawings write it: integers and floats apart, objects in their order.
#[derive(Clone, Debug, PartialEq)]
pub enum Json {
    Null,
    Bool(bool),
    Int(i128),
    Float(f64),
    Str(String),
    List(Vec<Json>),
    Dict(Vec<(String, Json)>),
}

impl Json {
    pub fn str(value: &str) -> Json { Json::Str(value.to_owned()) }

    /// Integer literals stay integers, objects keep their order.
    pub fn from_json(value: &serde_json::Value) -> Json {
        match value {
            serde_json::Value::Null => Json::Null,
            serde_json::Value::Bool(flag) => Json::Bool(*flag),
            serde_json::Value::Number(number) => number.as_i64().map(|n| Json::Int(n.into()))
                .or_else(|| number.as_u64().map(|n| Json::Int(n.into())))
                .unwrap_or_else(|| Json::Float(number.as_f64().unwrap_or(f64::NAN))),
            serde_json::Value::String(text) => Json::Str(text.clone()),
            serde_json::Value::Array(items) => Json::List(items.iter().map(Json::from_json).collect()),
            serde_json::Value::Object(map) => Json::Dict(map.iter().map(|(key, item)| (key.clone(), Json::from_json(item))).collect()),
        }
    }

    /// The text of a number: an integer as digits, a float as `repr`.
    pub fn number_text(&self) -> String {
        match self {
            Json::Int(n) => n.to_string(),
            Json::Float(f) => repr(*f),
            Json::Bool(true) => "True".into(),
            Json::Bool(false) => "False".into(),
            _ => String::new(),
        }
    }

    /// The numeric value; integers convert to floats exactly in this range.
    pub fn as_f64(&self) -> f64 {
        match self {
            Json::Int(n) => *n as f64,
            Json::Float(f) => *f,
            Json::Bool(flag) => f64::from(u8::from(*flag)),
            _ => f64::NAN,
        }
    }

    pub fn truthy(&self) -> bool {
        match self {
            Json::Null => false,
            Json::Bool(flag) => *flag,
            Json::Int(n) => *n != 0,
            Json::Float(f) => *f != 0.0,
            Json::Str(text) => !text.is_empty(),
            Json::List(items) => !items.is_empty(),
            Json::Dict(items) => !items.is_empty(),
        }
    }

    pub fn get(&self, key: &str) -> Option<&Json> {
        match self {
            Json::Dict(items) => items.iter().find(|(name, _)| name == key).map(|(_, value)| value),
            _ => None,
        }
    }

    /// The JSON text with `", "` and `": "` separators and unescaped non-ASCII characters.
    pub fn dumps(&self) -> String {
        let mut out = String::new();
        self.write(&mut out);
        out
    }

    fn write(&self, out: &mut String) {
        match self {
            Json::Null => out.push_str("null"),
            Json::Bool(true) => out.push_str("true"),
            Json::Bool(false) => out.push_str("false"),
            Json::Int(n) => { let _ = write!(out, "{n}"); }
            Json::Float(f) if f.is_nan() => out.push_str("NaN"),
            Json::Float(f) if f.is_infinite() => out.push_str(if *f > 0.0 { "Infinity" } else { "-Infinity" }),
            Json::Float(f) => out.push_str(&repr(*f)),
            Json::Str(text) => json_string(text, out),
            Json::List(items) => {
                out.push('[');
                for (index, item) in items.iter().enumerate() {
                    if index > 0 { out.push_str(", "); }
                    item.write(out);
                }
                out.push(']');
            }
            Json::Dict(items) => {
                out.push('{');
                for (index, (key, item)) in items.iter().enumerate() {
                    if index > 0 { out.push_str(", "); }
                    json_string(key, out);
                    out.push_str(": ");
                    item.write(out);
                }
                out.push('}');
            }
        }
    }
}

fn json_string(text: &str, out: &mut String) {
    out.push('"');
    for character in text.chars() {
        match character {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            c if (c as u32) < 0x20 => { let _ = write!(out, "\\u{:04x}", c as u32); }
            c => out.push(c),
        }
    }
    out.push('"');
}

/// The shortest round-trip digits of a float, in exponent notation outside 1e-4 to 1e16.
pub fn repr(value: f64) -> String {
    if value.is_nan() { return "nan".into(); }
    if value.is_infinite() { return if value > 0.0 { "inf".into() } else { "-inf".into() }; }
    let sign = if value.is_sign_negative() { "-" } else { "" };
    if value == 0.0 { return format!("{sign}0.0"); }
    let scientific = format!("{:e}", value.abs());
    let (mantissa, exponent) = scientific.split_once('e').expect("Rust writes an exponent");
    let digits: String = mantissa.chars().filter(char::is_ascii_digit).collect();
    let point = exponent.parse::<i32>().expect("Rust writes a decimal exponent") + 1;
    let count = digits.len() as i32;
    if point <= -4 || point > 16 {
        let exponent = point - 1;
        let mantissa = if digits.len() > 1 { format!("{}.{}", &digits[..1], &digits[1..]) } else { digits };
        format!("{sign}{mantissa}e{}{:02}", if exponent < 0 { '-' } else { '+' }, exponent.abs())
    } else if point <= 0 {
        format!("{sign}0.{}{digits}", "0".repeat((-point) as usize))
    } else if point >= count {
        format!("{sign}{digits}{}.0", "0".repeat((point - count) as usize))
    } else {
        format!("{sign}{}.{}", &digits[..point as usize], &digits[point as usize..])
    }
}

/// A float with `precision` decimals: the exact binary value rounded half to even.
pub fn fixed(value: f64, precision: usize) -> String { format!("{value:.precision$}") }

/// A float rounded to four decimals.
pub fn round4(value: f64) -> f64 { fixed(value, 4).parse().expect("a formatted float parses") }

/// A float rounded to an integer, half to even.
pub fn round_half_even(value: f64) -> f64 { value.round_ties_even() }

/// The floating-point remainder with the sign of the divisor.
pub fn modulo(x: f64, y: f64) -> f64 {
    let mut remainder = x % y;
    if remainder != 0.0 {
        if (y < 0.0) != (remainder < 0.0) { remainder += y; }
    } else {
        remainder = 0.0f64.copysign(y);
    }
    remainder
}

/// The sum of floats with Neumaier's compensation.
pub fn sum(values: &[f64]) -> f64 {
    let Some((&first, rest)) = values.split_first() else { return 0.0 };
    let (mut total, mut compensation) = (first, 0.0f64);
    for &value in rest {
        let next = total + value;
        compensation += if total.abs() >= value.abs() { (total - next) + value } else { (value - next) + total };
        total = next;
    }
    if compensation != 0.0 && compensation.is_finite() { total += compensation; }
    total
}

/// The hypotenuse with a correction step, ported from `vector_norm` in CPython `Modules/mathmodule.c`.
/// Copyright (c) 2001 Python Software Foundation; All Rights Reserved. Python Software Foundation License Version 2,
/// whose complete text is `licenses/CPython-PSF-2.0.txt`.
pub fn hypot(x: f64, y: f64) -> f64 {
    let mut values = [x.abs(), y.abs()];
    let mut max = 0.0f64;
    let mut nan = false;
    for &value in &values {
        nan |= value.is_nan();
        if value > max { max = value; }
    }
    vector_norm(&mut values, max, nan)
}

fn vector_norm(values: &mut [f64], max: f64, nan: bool) -> f64 {
    if max.is_infinite() { return max; }
    if nan { return f64::NAN; }
    if max == 0.0 || values.len() <= 1 { return max; }
    let exponent = frexp_exponent(max);
    if exponent < -1023 {
        for value in values.iter_mut() { *value /= f64::MIN_POSITIVE; }
        return f64::MIN_POSITIVE * vector_norm(values, max / f64::MIN_POSITIVE, nan);
    }
    let scale = power_of_two(-exponent);
    let (mut csum, mut frac1, mut frac2) = (1.0f64, 0.0f64, 0.0f64);
    for &value in values.iter() {
        let x = value * scale;
        let (hi, lo) = (x * x, x.mul_add(x, -(x * x)));
        let sum_hi = csum + hi;
        let sum_lo = (csum - sum_hi) + hi;
        csum = sum_hi;
        frac1 += lo;
        frac2 += sum_lo;
    }
    let mut h = (csum - 1.0 + (frac1 + frac2)).sqrt();
    let (hi, lo) = (-h * h, (-h).mul_add(h, -(-h * h)));
    let sum_hi = csum + hi;
    let sum_lo = (csum - sum_hi) + hi;
    csum = sum_hi;
    frac1 += lo;
    frac2 += sum_lo;
    let x = csum - 1.0 + (frac1 + frac2);
    h += x / (2.0 * h);
    h / scale
}

/// The exponent `frexp` returns: `value = m * 2**e` with `0.5 <= m < 1`.
fn frexp_exponent(value: f64) -> i32 {
    let bits = value.to_bits();
    let biased = ((bits >> 52) & 0x7ff) as i32;
    if biased == 0 {
        let normal = value * f64::from_bits(0x4350000000000000);
        return frexp_exponent(normal) - 54;
    }
    biased - 1022
}

fn power_of_two(exponent: i32) -> f64 {
    if exponent >= -1022 { f64::from_bits(((exponent + 1023) as u64) << 52) } else { f64::from_bits(1u64 << (exponent + 1074)) }
}

/// The words of a text: control separators, spaces and the Unicode space characters separate them.
pub fn split(text: &str) -> Vec<&str> {
    text.split(|c: char| matches!(c, '\t'..='\r' | '\u{1c}'..='\u{20}' | '\u{85}' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}'))
        .filter(|word| !word.is_empty()).collect()
}

/// The text with `&`, `<`, `>`, `"` and `'` escaped for markup.
pub fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for character in text.chars() {
        match character {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#x27;"),
            c => out.push(c),
        }
    }
    out
}

/// A calendar date.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Date { pub year: i64, pub month: u32, pub day: u32 }

impl Date {
    /// Every form the service accepts for a date, and the basic `YYYYMMDD` form.
    pub fn parse(text: &str) -> Result<Date, String> {
        let fields = crate::calendar::date(text, "-").or_else(|| if text.len() == 8 { crate::calendar::date(text, "") } else { None });
        let (year, month, day) = fields.ok_or_else(|| format!("Invalid date: '{text}'"))?;
        Ok(Date { year, month, day })
    }

    /// Days since 1970-01-01.
    pub fn ordinal(&self) -> i64 {
        let year = self.year - i64::from(self.month <= 2);
        let era = year.div_euclid(400);
        let of_era = year - era * 400;
        let month = i64::from(self.month);
        let of_year = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + i64::from(self.day) - 1;
        let of_era_days = of_era * 365 + of_era / 4 - of_era / 100 + of_year;
        era * 146097 + of_era_days - 719468
    }

    pub fn iso(&self) -> String { crate::calendar::iso((self.year, self.month, self.day)) }

    /// Day, English month abbreviation and four-digit year, signed outside 0 to 9999.
    pub fn day_month_year(&self, separator: &str) -> String {
        const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        let year = self.iso().rsplitn(3, '-').last().unwrap_or_default().to_owned();
        format!("{:02}{separator}{}{separator}{year}", self.day, MONTHS[self.month as usize - 1])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn floats_print_like_the_first_renderer() {
        for (value, text) in [(0.0, "0.0"), (-0.0, "-0.0"), (1.0, "1.0"), (2.2, "2.2"), (1e16, "1e+16"), (1e-5, "1e-05"),
                              (0.0001, "0.0001"), (123456789012345680.0, "1.2345678901234568e+17"), (6.283185307179586, "6.283185307179586"),
                              (1234.5, "1234.5"), (9999999999999998.0, "9999999999999998.0"), (-0.5, "-0.5")] {
            assert_eq!(repr(value), text, "{value}");
        }
        assert_eq!(fixed(-0.00001, 4), "-0.0000");
        assert_eq!(fixed(2.5, 0), "2");
        assert_eq!(fixed(3.5, 0), "4");
        assert_eq!(fixed(0.03125, 4), "0.0312");
        assert_eq!(round4(0.03125), 0.0312);
        assert_eq!(modulo(-1.0, std::f64::consts::TAU), std::f64::consts::TAU - 1.0);
        assert_eq!(split(" a\u{a0}b\u{1c}c  d\u{200b}e "), vec!["a", "b", "c", "d\u{200b}e"]);
        assert_eq!(Date::parse("0999-03-07").unwrap().day_month_year(" "), "07 Mar 0999");
        assert!(Date::parse("2026-02-29").is_err());
        assert_eq!(Date::parse("2026-11-02").unwrap().ordinal() - Date::parse("2026-10-01").unwrap().ordinal(), 32);
        assert_eq!(Json::Dict(vec![("a<".into(), Json::List(vec![Json::Float(1.0), Json::Int(2), Json::Null, Json::str("\"\\\n\u{1}é")]))]).dumps(),
                   "{\"a<\": [1.0, 2, null, \"\\\"\\\\\\n\\u0001é\"]}");
    }

    #[test]
    fn hypot_and_sum_keep_their_reference_results() {
        assert_eq!(hypot(3.0, 4.0), 5.0);
        assert_eq!(hypot(0.0, 0.0), 0.0);
        assert_eq!(sum(&[0.1, 0.2, 0.3]), 0.6);
        assert_eq!(super::super::musl::pow(2.0, 2.0), 4.0);
    }
}
