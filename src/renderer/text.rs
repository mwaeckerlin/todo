//! Text measurements of the bundled Noto Sans fonts at size 1000, the values the first renderer measured.
//!
//! Noto Sans has 1000 units per em, so at size 1000 one pixel is one font unit. The advance is the sum of
//! the shaped glyph advances; the bounding box joins the pen line with the control box of every glyph outline,
//! assembled and rounded to whole pixels as FreeType does.
use std::sync::OnceLock;

use harfrust::{Buffer, Font, ShapeOptions, ShaperFont};
use read_fonts::{FontRef, TableProvider, types::GlyphId};
use read_fonts::tables::{glyf::{Anchor, CompositeGlyphFlags, Glyf, Glyph}, loca::Loca};

pub const REGULAR: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/renderer/fonts/NotoSans-Regular.ttf"));
pub const BOLD: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/renderer/fonts/NotoSans-Bold.ttf"));

pub struct Typeface {
    font: Font,
    /// The control box of every glyph outline in font units; an outline without contours is the origin.
    boxes: Vec<(i64, i64, i64, i64)>,
    pub family: String,
}

/// FreeType's `FT_MulFix`: a 16.16 product rounded half away from zero.
fn multiply_fixed(a: i64, b: i64) -> i64 {
    let product = (a.abs() * b.abs() + 0x8000) >> 16;
    if (a < 0) != (b < 0) { -product } else { product }
}

/// The outline points of a glyph in 26.6 units at one pixel per font unit, assembled as FreeType does.
fn points(glyf: &Glyf<'static>, loca: &Loca<'static>, glyph: GlyphId, depth: u32) -> Vec<(i64, i64)> {
    let Ok(Some(outline)) = loca.get_glyf(glyph, glyf) else { return Vec::new() };
    match outline {
        Glyph::Simple(simple) => simple.points().map(|point| (i64::from(point.x) * 64, i64::from(point.y) * 64)).collect(),
        Glyph::Composite(composite) if depth < 16 => {
            let mut all = Vec::new();
            for component in composite.components() {
                let mut part = points(glyf, loca, component.glyph.into(), depth + 1);
                let flags = component.flags;
                let scaled = flags.intersects(CompositeGlyphFlags::WE_HAVE_A_SCALE | CompositeGlyphFlags::WE_HAVE_AN_X_AND_Y_SCALE | CompositeGlyphFlags::WE_HAVE_A_TWO_BY_TWO);
                if scaled {
                    let [xx, yx, xy, yy] = [component.transform.xx, component.transform.yx, component.transform.xy, component.transform.yy]
                        .map(|value| i64::from(value.to_bits()) * 4);
                    for point in &mut part {
                        let (x, y) = *point;
                        *point = (multiply_fixed(x, xx) + multiply_fixed(y, xy), multiply_fixed(x, yx) + multiply_fixed(y, yy));
                    }
                }
                let (dx, dy) = match component.anchor {
                    Anchor::Offset { x, y } => (i64::from(x) * 64, i64::from(y) * 64),
                    Anchor::Point { base, component } => match (all.get(usize::from(base)), part.get(usize::from(component))) {
                        (Some(&(bx, by)), Some(&(cx, cy))) => (bx - cx, by - cy),
                        _ => (0, 0),
                    },
                };
                all.extend(part.into_iter().map(|(x, y)| (x + dx, y + dy)));
            }
            all
        }
        Glyph::Composite(_) => Vec::new(),
    }
}

impl Typeface {
    fn load(data: &'static [u8]) -> Typeface {
        let tables = FontRef::new(data).expect("the bundled font is a valid OpenType font");
        let family = tables.name().ok().and_then(|name| {
            name.name_record().iter().find(|record| record.name_id().to_u16() == 1 && record.platform_id() == 3)
                .and_then(|record| record.string(name.string_data()).ok()).map(|text| text.chars().collect::<String>())
        }).expect("the bundled font names its family");
        let glyf = tables.glyf().expect("the bundled font has TrueType outlines");
        let loca = tables.loca(None).expect("the bundled font has a glyph location table");
        let count = tables.maxp().expect("the bundled font counts its glyphs").num_glyphs();
        let boxes = (0..u32::from(count)).map(|glyph| {
            let outline = points(&glyf, &loca, GlyphId::new(glyph), 0);
            if outline.is_empty() { return (0, 0, 0, 0); }
            let (mut left, mut bottom, mut right, mut top) = (i64::MAX, i64::MAX, i64::MIN, i64::MIN);
            for (x, y) in outline {
                left = left.min(x); bottom = bottom.min(y); right = right.max(x); top = top.max(y);
            }
            ((left & -64) >> 6, (bottom & -64) >> 6, ((right + 63) & -64) >> 6, ((top + 63) & -64) >> 6)
        }).collect();
        Typeface { font: Font::new(data, 0).expect("the bundled font can be shaped"), boxes, family }
    }

    fn control_box(&self, glyph: GlyphId) -> (i64, i64, i64, i64) {
        self.boxes.get(glyph.to_u32() as usize).copied().unwrap_or((0, 0, 0, 0))
    }

    /// The advance and the box around the text and its baseline: (length, left, top, right, bottom), y downwards.
    pub fn measure(&self, text: &str) -> Result<(i64, i64, i64, i64, i64), String> {
        let mut buffer = Buffer::new();
        buffer.push_str(text);
        buffer.guess_segment_properties();
        buffer.set_flags(harfrust::BufferFlags::BEGINNING_OF_TEXT | harfrust::BufferFlags::END_OF_TEXT);
        let shaper = ShaperFont::new(&self.font);
        harfrust::shape(&shaper, &mut buffer, ShapeOptions::new())
            .map_err(|error| format!("The label {text:?} could not be shaped in {}: {error:?}", self.family))?;
        let (mut position, mut x_min, mut x_max, mut y_min, mut y_max) = (0i64, 0i64, 0i64, 0i64, 0i64);
        for (info, placement) in buffer.glyph_infos().iter().zip(buffer.glyph_positions()) {
            let px = position + i64::from(placement.x_offset);
            let py = i64::from(placement.y_offset);
            position += i64::from(placement.x_advance);
            x_max = x_max.max(position);
            let (left, bottom, right, top) = self.control_box(GlyphId::new(info.glyph_id));
            x_max = x_max.max(right + px);
            x_min = x_min.min(left + px);
            y_max = y_max.max(top + py);
            y_min = y_min.min(bottom + py);
        }
        Ok((position, x_min, -y_max, x_max, -y_min))
    }
}

pub fn regular() -> &'static Typeface {
    static FACE: OnceLock<Typeface> = OnceLock::new();
    FACE.get_or_init(|| Typeface::load(REGULAR))
}

pub fn bold() -> &'static Typeface {
    static FACE: OnceLock<Typeface> = OnceLock::new();
    FACE.get_or_init(|| Typeface::load(BOLD))
}
