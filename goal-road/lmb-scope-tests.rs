#[cfg(test)]
mod jjam_lmb_scope {
    use super::*;

    #[test]
    fn split_half_survives_copy_expansion_and_compute_conversion() {
        for (layout, expected) in [(LAYOUT_SHADER_RESOURCE, LAYOUT_GENERIC_READ),
                                    (LAYOUT_GENERIC_READ, LAYOUT_GENERIC_READ),
                                    (LAYOUT_DIRECT_GENERIC_READ, 25)] {
            let (l,a,s) = side(layout, ACCESS_SHADER_RESOURCE, SYNC_SPLIT, false);
            assert_eq!((a,s), (ACCESS_SHADER_RESOURCE | ACCESS_COPY_SOURCE, SYNC_SPLIT));
            assert_eq!(compute_texture_side(s,a,l), (SYNC_SPLIT,a,expected));
            let regular = side(layout, ACCESS_SHADER_RESOURCE, SYNC_COMPUTE_SHADING, false);
            assert_eq!(regular, (l,a,SYNC_COMPUTE_SHADING | SYNC_COPY));
        }
    }

    #[test]
    fn split_and_no_access_survive_depth_and_present_remaps() {
        for scope in [SYNC_SPLIT, SYNC_SPLIT | SYNC_COPY, SYNC_ALL | SYNC_SPLIT] {
            assert_eq!(side(LAYOUT_UNORDERED_ACCESS, ACCESS_UNORDERED_ACCESS, scope, true),
                       (LAYOUT_COMMON,ACCESS_COMMON,SYNC_SPLIT));
            assert_eq!(side(LAYOUT_DISPLAYED, ACCESS_COMMON, scope, false),
                       (LAYOUT_COMMON,ACCESS_COMMON,SYNC_SPLIT));
            assert_eq!(compute_sync(scope),SYNC_SPLIT);
        }
        assert_eq!(side(LAYOUT_DISPLAYED, ACCESS_NO_ACCESS, SYNC_NONE, false),
                   (LAYOUT_COMMON,ACCESS_NO_ACCESS,SYNC_NONE));
        assert_eq!(side(LAYOUT_DISPLAYED, ACCESS_COMMON, SYNC_NONE, false),
                   (LAYOUT_COMMON,ACCESS_COMMON,SYNC_ALL));
    }

    #[test]
    fn both_halves_agree_on_access_and_layout_and_preserve_subresources() {
        for split in [0, 1] {
            let mut t = Texture {
                sync: [SYNC_COMPUTE_SHADING;2],
                access: [ACCESS_UNORDERED_ACCESS,ACCESS_SHADER_RESOURCE],
                layout: [LAYOUT_UNORDERED_ACCESS,LAYOUT_SHADER_RESOURCE],
                resource: std::ptr::null_mut(),
                sub: [3,1,0,1,0,1],
                flags: 0,
            };
            t.sync[split] = SYNC_SPLIT;
            for i in 0..2 {
                (t.layout[i],t.access[i],t.sync[i]) = side(t.layout[i],t.access[i],t.sync[i],false);
            }
            let out = sanitize_compute_texture(&t);
            assert_eq!(out.access,[ACCESS_UNORDERED_ACCESS,ACCESS_SHADER_RESOURCE | ACCESS_COPY_SOURCE]);
            assert_eq!(out.layout,[LAYOUT_UNORDERED_ACCESS,LAYOUT_GENERIC_READ]);
            assert_eq!(out.sync[split], SYNC_SPLIT);
            assert_eq!(out.sub,t.sub);
            assert_eq!(out.flags,0);
        }
    }
}
