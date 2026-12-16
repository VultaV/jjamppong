//! Samplers as the host describes them, from the console's sampler
//! description (`CreateSamplerX`), which names the hardware's sampler
//! fields. (Immediate samplers in shader code come decoded with the
//! translation.)

use windows::Win32::Graphics::Direct3D12::*;

// Jjamppong AMD 2 (2026-12-14). Inspired by jaxe 7f9a303 and
// LarperZ3n 2588e51. Only lift existing multi-tap, mipmapped colour
// filters. In particular, leave shadow compares and mip selection alone.
fn raised_af(filter: u32, current: u32, compare: u32, min: f32, max: f32, floor: u32) -> u32 {
    if filter == D3D12_FILTER_ANISOTROPIC.0 as u32
        && compare == D3D12_COMPARISON_FUNC_NEVER.0 as u32
        && (2..=16).contains(&current)
        && min.is_finite() && max.is_finite() && min < max
        && matches!(floor, 8 | 16)
    {
        current.max(floor)
    } else {
        current
    }
}

pub(crate) fn af_floor() -> u32 {
    static REQUEST: std::sync::OnceLock<u32> = std::sync::OnceLock::new();
    let floor = *REQUEST.get_or_init(|| match std::env::var("LARP_JJAM_AF_FLOOR").as_deref() {
        Ok("8") => 8,
        Ok("16") => 16,
        _ => 0,
    });
    if floor > 0 && larp_shader::emit::host_is_rx_9000() && !crate::host::on_wine() { floor } else { 0 }
}

pub(crate) fn anisotropy(
    filter: u32, current: u32, compare: u32, min: f32, max: f32, baked: bool,
) -> u32 {
    if filter != D3D12_FILTER_ANISOTROPIC.0 as u32 {
        return current;
    }
    let new = raised_af(filter, current, compare, min, max, af_floor());
    if new != current {
        static STATIC: std::sync::Once = std::sync::Once::new();
        static DYNAMIC: std::sync::Once = std::sync::Once::new();
        let once = if baked { &STATIC } else { &DYNAMIC };
        once.call_once(|| tracing::info!(baked, current, new, "Jjamppong AF raised"));
    }
    new
}

/// The fields both forms share.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Fields {
    /// Point 0, bilinear 1, anisotropic point 2, anisotropic bilinear 3.
    mag: u32,
    min: u32,
    /// None 0, point 1, linear 2.
    mip: u32,
    /// Plain 0, minimum 1, maximum 2.
    mode: u32,
    /// Host address modes.
    address: [u32; 3],
    anisotropy: u32,
    /// Host comparison function.
    compare: u32,
    min_lod: f32,
    max_lod: f32,
    bias: f32,
    border: [f32; 4],
}

impl Fields {
    fn host(&self) -> D3D12_SAMPLER_DESC {
        let linear = |f: u32| u32::from(f == 1 || f == 3);
        let aniso = self.mag >= 2 || self.min >= 2;
        // The console compares when the instruction says so, with the
        // sampler's function; the host needs a comparison sampler for that.
        // A sampler given a real test (less ... greater-or-equal) is one;
        // never, always and none are plain samplers.
        const LESS: u32 = 2;
        const GREATER_EQUAL: u32 = 7;
        let compares = (LESS..=GREATER_EQUAL).contains(&self.compare);
        let reduction = match self.mode {
            1 => 2,
            2 => 3,
            _ => u32::from(compares),
        };
        let filter = if aniso {
            0x55
        } else {
            linear(self.min) << 4 | linear(self.mag) << 2 | u32::from(self.mip == 2)
        };
        D3D12_SAMPLER_DESC {
            Filter: D3D12_FILTER((reduction << 7 | filter) as i32),
            AddressU: D3D12_TEXTURE_ADDRESS_MODE(self.address[0] as i32),
            AddressV: D3D12_TEXTURE_ADDRESS_MODE(self.address[1] as i32),
            AddressW: D3D12_TEXTURE_ADDRESS_MODE(self.address[2] as i32),
            // Tequila 94e3ef8: leave LARP_MIP_BIAS to the shared host policy.
            MipLODBias: self.bias,
            MaxAnisotropy: if aniso {
                self.anisotropy.clamp(1, 16)
            } else {
                1
            },
            ComparisonFunc: D3D12_COMPARISON_FUNC(self.compare.max(1) as i32),
            BorderColor: self.border,
            MinLOD: self.min_lod,
            // Without a mip filter the console samples mip 0 only.
            MaxLOD: if self.mip == 0 {
                self.min_lod
            } else {
                self.max_lod
            },
        }
    }
}

/// The console's sampler description (27 words): flags, magnification,
/// minification, mip and depth filters, filter mode, three address modes,
/// minimum and maximum LOD, LOD bias, secondary bias, anisotropy, its bias
/// and threshold, comparison, border color, then tuning words.
pub(crate) fn console(words: &[u32; 27]) -> D3D12_SAMPLER_DESC {
    let f = |i: usize| f32::from_bits(words[i]);
    Fields {
        mag: words[1],
        min: words[2],
        mip: words[3],
        mode: words[5],
        address: [words[6], words[7], words[8]],
        min_lod: f(9),
        max_lod: f(10),
        bias: f(11),
        anisotropy: words[13],
        compare: words[16],
        border: [f(17), f(18), f(19), f(20)],
    }
    .host()
}

#[cfg(test)]
mod tests {
    use super::console;
    use super::raised_af;

    #[test]
    fn jjamppong_af_is_limited_to_existing_mipmapped_colour_filters() {
        assert_eq!(raised_af(0x55, 4, 1, 0., 12., 16), 16);
        assert_eq!(raised_af(0x55, 2, 1, 0., 12., 8), 8);
        assert_eq!(raised_af(0x55, 16, 1, 0., 12., 8), 16);
        for floor in [0, 1, 7, 32] {
            assert_eq!(raised_af(0x55, 4, 1, 0., 12., floor), 4);
        }
        for filter in [0, 0x15, 0x95, 0xd5, 0x155, 0x1d5] {
            assert_eq!(raised_af(filter, 4, 1, 0., 12., 16), 4);
        }
        for current in [0, 1, 17] {
            assert_eq!(raised_af(0x55, current, 1, 0., 12., 16), current);
        }
        for (cmp, lo, hi) in [(4, 0., 12.), (1, 0., 0.), (1, 1., 0.), (1, 0., f32::NAN)] {
            assert_eq!(raised_af(0x55, 4, cmp, lo, hi, 16), 4);
        }
    }

    #[test]
    fn console_passes_title_bias_to_the_shared_policy_unchanged() {
        let mut words = [0; 27];
        words[10] = 8.0f32.to_bits();
        for filters in [[1, 1, 2], [3, 3, 2], [0, 0, 1], [1, 1, 0]] {
            words[1..=3].copy_from_slice(&filters);
            for bias in [-1.5f32, -0.0, 0.5] {
                words[11] = bias.to_bits();
                assert_eq!(console(&words).MipLODBias.to_bits(), words[11]);
            }
        }
    }
}
