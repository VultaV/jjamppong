# Jjamppong

Jjamppong tracks changes to the Windows Direct3D 12 renderer in **[VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd)** by **skuza and contributors**. The project tests ray tracing, shader translation and frame pacing on an **AMD Radeon RX 9070 XT**. It pairs source changes with trial notes so you can see what changed, what ran and which results were inconclusive.

This repository contains a source overlay, diagnostic tools and trial records. It cannot run a game on its own. It excludes game data, executables, profiles, saves, extracted game shaders, caches, raw logs and screenshots.

[Results](#results) · [Verify the archive](#verify-the-archive) · [Sources and credits](#sources-and-credits) · [Trial index](#trial-index)

## Results

Both performance targets use hardware ray tracing and **frame generation off**. The 1% low targets are provisional. Visual parity with PS5 Pro and a PortWatch score of 100 remain separate goals. Neither has been verified.

| Rendering mode | Target average | Target 1% low | Recorded average | Recorded 1% low | P99 frame time |
|---|---:|---:|---:|---:|---:|
| [Native 3840 × 2160, trial 48](trials/48/) | 30 FPS | 25 FPS | 26.578 FPS | 25.320 FPS | 39.120 ms |
| [FSR Quality, 4K output, trial 47](trials/47/) | 60 FPS | 50 FPS | 36.655 FPS | 34.745 FPS | 28.258 ms |

These are individual 60-second runs with detailed GPU profiling disabled. The native run cleared the 1% low target, but none of its 1,595 frames finished within 33.33 ms. Camera differences limit comparisons between runs.

[Trial 99](trials/99/) breaks down GPU work across seven native 4K runs. It uses 9,990 frames to estimate how much time each proposed optimization could save. Those estimates are separate from measured gains.

## Verify the archive

Use **Node.js 22 or later** and **Git**. Check out the commit for the trial you want to inspect and run the following command from the repository root to validate the trial records and reported metrics.

```sh
node tools/verify.mjs
```

To reconstruct the source, replace `../vodka.git` with a local Git repository containing VODKA commit `eeb86aeed707beb080e1be68b2aec411ac8d9cbd`. A bare repository also works.

```sh
node tools/materialize.mjs ../vodka.git --verify
node tools/materialize.mjs ../vodka.git ../restored-source
```

The first command checks the sorted manifest of relative paths and SHA-256 file hashes against the recorded digest. The second repeats that check and writes the source to a new directory. It refuses to overwrite an existing directory. This verifies the archived source tree. Reproducing a runtime measurement also requires the original test conditions.

### Repository layout

| Path | What you will find |
|---|---|
| [`engine/`](engine/) | Full copies of files changed from the baseline. Apply only the overlay at the selected commit. Stacking earlier overlays would restore experiments that were later removed. |
| [`upstream.json`](upstream.json) | The pinned upstream revision and file manifest used for reconstruction. |
| [`trials/`](trials/) | A directory per recorded trial with a report, a verdict and available metrics or settings. Detailed trial notes are in Korean. A requested setting may never have taken effect if the run stopped early. |
| [`goal-road/`](goal-road/) | QA scripts and hardware probes. Some require local capture data, a Windows SDK or a specific device. Tools that read local volume or adapter settings use `JJAM_STORAGE_VOLUME` and `JJAM_ADAPTER_LUID`. Shared tools may include later fixes. |

## Sources and credits

The first AMD experiments used [VODKA v0.7.1](https://github.com/skuza-oss/vodka/tree/0585b4086b34ce767e0e2e16274ddab240ceba9a). The archived baseline is [VODKA v0.7.2](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd) (`eeb86ae`), built on **CNF larp**. **Marvisak and the VIctory contributors** developed the original Xbox Series compatibility layer. The [upstream credits](THIRD_PARTY/VODKA.md#license-and-credits) document the work of XCL, Community Enhanced larp, Darner, OceanDrive, GIMZZY and individual contributors.

The VODKA baseline is licensed under [GPL-3.0-or-later](LICENSE). Third-party components retain their respective copyright notices and licenses. Relative links inside the archived [VODKA README](THIRD_PARTY/VODKA.md) refer to files in the [original v0.7.2 source tree](https://github.com/skuza-oss/vodka/tree/eeb86aeed707beb080e1be68b2aec411ac8d9cbd). Links identify the revisions reviewed at the time. Some repositories and release tags may no longer be accessible.

### Changes tested in Jjamppong

| Source | Contribution and scope |
|---|---|
| [LarpCity v1.4-rc.1](https://github.com/larpcity/larp/tree/5bbbfdb640449938b346cba9bf7888d7ef223085) and [Androtim/MiniXS `4265fff`](https://github.com/Androtim/MiniXS/tree/4265fff914e55765fe94ad411083e1b1c24d7990) | Early AMD builds yielded the CPU on streaming memory retries and reused texture upload staging buffers, respectively. |
| [Praisser/DarlingLucia `024d9ce`](https://github.com/Praisser/DarlingLucia/tree/024d9cefe72c51fb97ee0d363274728997a74a89) | Added an optional limit of four pipeline compilation workers on RDNA 4. |
| [VGLALALA/vodka-rdna v1.4.1-pre.2](https://github.com/VGLALALA/vodka-rdna/tree/20b03d55a2f4e34706585714f9836d8be279c4a4) and [Alekesiii/JLVI 0.6.0](https://github.com/Alekesiii/JLVI/tree/c2f6d7f993d16c9e18bbcb92e63d0f730fb021a2) | Adapted per-run frame time logging and analysis of consecutive frame intervals. |
| LARP More Better [v0.5.1](https://github.com/larp-more-better/larp-more-better/releases/tag/v0.5.1) and [v0.5.2 Hotfix Experimental](https://github.com/larp-more-better/larp-more-better/releases/tag/v0.5.2-hotfix-experimental) | Compared `09feacd` and `42e1644`. The v0.5.1 memory policy informed the budget monitor. Separate v0.5.2 experiments covered D3D12 split transitions, eight-lane shadow operations and three swap chain buffers. |
| LARP More Better [v0.5.3 Experimental](https://github.com/larp-more-better/larp-more-better/releases/tag/v0.5.3-experimental) | Ported and unit-tested the worker wake-up for empty DirectStorage requests from `1d8f7e7` in an isolated copy. |
| [VODKA v0.7.6](https://github.com/skuza-oss/vodka/tree/0f331e0875b1fec4acfb663a098a4d4bd7bc0fdc) and [ripsnortntear’s PR #2571](https://github.com/skuza-oss/vodka/pull/2571) | [Trial 57](trials/57/) adapted binding selection for two sunlight tile shaders. Jjamppong logs pipeline creation separately for each shader. |

<details>
<summary>LARP More Better implementation notes and rejected settings</summary>

| Trial | What changed |
|---|---|
| [15](trials/15/) | Tested [lock sharding](goal-road/lmb-host-map.rs) from v0.5.2, tracing back to Darner `710852a` and ReVIctory `74ff043`. Blocked this configuration after a GPU device loss. |
| [18](trials/18/) and [20](trials/20/) | Ported v0.5.2 [constant buffer copy synchronization](goal-road/lmb-snapshot.rs). A separate test of C60 [consecutive upload buffer reference deduplication](goal-road/lmb-retain.rs) timed out, so that configuration was blocked. |
| [24](trials/24/) | Used eight shader IDs and the zero-multiplication rule from v0.5.2 to enable [existing translator safeguards](goal-road/lmb-zero.mjs) selectively. |
| [33](trials/33/) and [37](trials/37/) | Ported part of the v0.5.2 [eight-lane shadow calculation](goal-road/lmb-wave8.mjs). Jjamppong implemented [shadow mask packing](goal-road/lmb-mask-pack.mjs) independently after comparison. |
| [45](trials/45/) through [49](trials/49/) | Adapted the [RT acceleration structure update criteria](goal-road/lmb-refit44.mjs) from v0.5.2 and v0.5.3. [Trial 46](trials/46/) separately reserved scratch space for rebuilds. |

The [local light RT shadow cap](goal-road/lmb-local-cap.mjs) from v0.5.2 passed an isolated unit test. It stayed out of the default configuration and performance runs.

</details>

### Design and validation references

- [MrEikka/JAXE `7f9a303`](https://git.gtahub.st/MrEikka/jaxe/src/commit/7f9a30373fc712ffde3bdec0cd7f7dc26ae4c5e5/crates/jaxe-gpu/src/sampler.rs#L166-L196) and [r3vansith/LarperZ3n `2588e51`](https://git.gtahub.st/r3vansith/LarperZ3n/src/commit/2588e51a481520ddc0438589bbe2beb030340ae6/crates/larp-gpu/src/aniso16.rs#L1-L55) informed the [anisotropic filtering floor](engine/crates/larp-gpu/src/sampler.rs#L8-L32). Only existing anisotropic color samplers can be raised to 8× or 16×. Comparison samplers and samplers clamped to a single level of detail (LOD) retain their original settings.
- [Mothercore v0.3.1](https://github.com/motherforge/mothercore/releases/tag/v0.3.1) inspired ten-second RT workload summaries. [Yotikz v2.7](https://github.com/Kosko4578/yotikz/releases/tag/v2.7) informed the checks for invalid AMD RT transform matrices.
- ByBogdy’s Bogdy Menu [v0.3.1](https://github.com/ByBogdy/bogdy-menu/tree/v0.3.1) and [v1.0.0](https://github.com/ByBogdy/bogdy-menu/releases/tag/v1.0.0) informed the scene matching criteria through their camera replay and scene save designs. The tests did not load the menu mod.
- [PortWatch Lab](https://portwatch-vi.xyz/lab/) provided a reference for measurement criteria. All reported measurements are local. There is no official PortWatch score.

<details>
<summary>GPU timing tools and methodology for trials 84–99</summary>

| Trial report | Tool and purpose |
|---|---|
| [84](trials/84/README.md) | [RT ownership analyzer](goal-road/lmb-rt84.mjs) compares VODKA ownership records with interval summaries inspired by Mothercore. |
| [87](trials/87/README.md) | [Synthetic timing test](goal-road/lmb-timing87.mjs) compares indirect lighting shaders on the GPU. |
| [89](trials/89/README.md) | [Alternating run checker](goal-road/lmb-ab89.mjs) verifies execution order and total GPU time for two indirect lighting variants. |
| [94](trials/94/README.md) | [Control flow analyzer](goal-road/lmb-cfg94.mjs) compares paths taken after aborting a ray query in a shadow shader. |
| [95](trials/95/README.md) | [Translation scheduling patch](goal-road/lmb-defer95-source.mjs) changes when command lists containing early RT queries are translated in the isolated trial 93 source. It preserves submission order and safeguards. |
| [96](trials/96/README.md) | [Repeat checker](goal-road/lmb-repeat96.mjs) checks 724 early RT queries and frame timings from two runs. |
| [97](trials/97/README.md) | [Shadow comparison](goal-road/lmb-ab97.mjs) checks GPU time and indirect calls for two pairs of local shadow variants. |
| [99](trials/99/README.md) | [GPU cost analysis](goal-road/lmb-screen99.mjs) groups shader timings across seven native 4K runs and estimates the savings required to reach 30 FPS. |

</details>

## Trial index

Trials 01–50 reconstruct experiments from archived source, settings and reports. Their commit timestamps record when the history was assembled. Some trials reused a build and changed only a setting or observation. From trial 51 onward, the project records verified changes and diagnostic work as separate commits. Gaps mark trials left out of this history. A tool or hardware check establishes only what that test covers.

**1% low FPS** is 1,000 divided by the mean frame time in milliseconds of the slowest 1% of frames. **P99** is the 99th percentile frame time in milliseconds. Trials 07–11 used stationary 30-second samples with automatic capture. Reported gameplay measurements from trial 17 onward typically span about a minute. Scenes and instrumentation vary, so differences between rows alone cannot establish a speedup. A dash means no qualifying measurement is reported.

<details>
<summary>Trials 01–50 · Reconstructed experiments and gameplay measurements</summary>

| Trial | Experiment | Status or configuration | Avg FPS | 1% low FPS | P99 (ms) |
|---|---|---|---:|---:|---:|
| [01](trials/01/) | Checked automatic PLAYER selection | Partially verified | — | — | — |
| [02](trials/02/) | Limited further input during a cinematic | Partially verified | — | — | — |
| [03](trials/03/) | Checked left and right camera rotation with the in-game controller | Partially verified | — | — | — |
| [04](trials/04/) | Resumed left and right camera checks after an interruption | Controls confirmed | — | — | — |
| [05](trials/05/) | Checked how image downscaling affected vertical camera movement detection | Control check failed | — | — | — |
| [06](trials/06/) | Verified six automated control steps at native 4K | Controls verified | — | — | — |
| [07](trials/07/) | Measured the stationary FSR Quality baseline | Measured | 36.499 | 32.412 | 29.115 |
| [08](trials/08/) | Compared the fast-trace preference for RT acceleration structures | Measured | 36.939 | 34.822 | 28.310 |
| [09](trials/09/) | Timed GPU work and command submission | Measured | 35.506 | 31.241 | 30.022 |
| [10](trials/10/) | Used pipeline usage history to guide warm-up | Measured | 36.913 | 34.898 | 28.322 |
| [11](trials/11/) | Verified controller handoff and the plan to split submissions | Measured | 37.235 | 34.833 | 28.348 |
| [12](trials/12/) | Logged GPU device loss while testing live submission splitting | GPU device lost | — | — | — |
| [13](trials/13/) | Prepared a separate FSR Quality test build | Run deferred | — | — | — |
| [14](trials/14/) | Confirmed a screenshot during warm-up with default locking | Measurement excluded | — | — | — |
| [15](trials/15/) | Logged GPU device loss during the lock striping test | GPU device lost | — | — | — |
| [16](trials/16/) | Deferred the follow-up comparison run | Run deferred | — | — | — |
| [17](trials/17/) | Measured stationary performance with RT reference protection enabled | Measured | 37.208 | 35.286 | 27.996 |
| [18](trials/18/) | Compared buffer copy synchronization changes | Measured | 37.078 | 34.204 | 28.631 |
| [19](trials/19/) | Measured RT reference protection at native 4K | Measured | 27.008 | 25.589 | 38.503 |
| [20](trials/20/) | Stopped the test to reduce upload buffer references | Timed out | — | — | — |
| [21](trials/21/) | Measured per-task GPU costs with FSR Quality | Measured | 35.711 | 33.602 | 29.359 |
| [22](trials/22/) | Found a missing constant buffer declaration in the replacement shader | Replacement rejected | — | — | — |
| [23](trials/23/) | Checked shader selection rules after adding missing linkage metadata | Replacement skipped | — | — | — |
| [24](trials/24/) | Selectively enabled safeguards for multiplication by 0 in the shader translator | Measured | 35.579 | 33.176 | 29.668 |
| [25](trials/25/) | Tested reuse of neighboring values in indirect lighting | Measured | 35.391 | 32.809 | 30.152 |
| [26](trials/26/) | Tested shared calculations in shadow post-processing | Measured | 35.482 | 33.198 | 29.872 |
| [27](trials/27/) | Ruled out a live test after comparing shader access order | Offline review | — | — | — |
| [28](trials/28/) | Measured small buffer copies batched in a compute shader | Measured | 34.731 | 31.422 | 31.191 |
| [29](trials/29/) | Measured the default copy path as a control | Measured | 35.256 | 33.099 | 29.767 |
| [30](trials/30/) | Checked when the native 4K measurement ended | Measurement excluded | — | — | — |
| [31](trials/31/) | Corrected the classification rule for water lighting tiles | Measured | 35.548 | 33.108 | 29.733 |
| [32](trials/32/) | Compared GPU costs at native 4K and FSR Quality | Measured | 26.209 | 24.746 | 39.968 |
| [33](trials/33/) | Applied 8-lane operations to shadow calculations | Measured | 35.753 | 33.286 | 29.531 |
| [34](trials/34/) | Stopped after repeated long frames with a shared heap | Stopped | — | — | — |
| [35](trials/35/) | Changed read address calculations in the shadow shader | Measured | 35.467 | 32.924 | 30.056 |
| [36](trials/36/) | Counted consecutive buffer copies on the graphics queue | Measured | 35.800 | 33.429 | 29.419 |
| [37](trials/37/) | Compared shadow mask processing times | Measured | 35.506 | 32.914 | 29.930 |
| [38](trials/38/) | Changed material checks in two shadow shaders | Measured | 35.458 | 33.287 | 29.686 |
| [39](trials/39/) | Compared the initial 23 graphics settings and logged a loading stall | Timed out | — | — | — |
| [40](trials/40/) | Traced the first incomplete graphics queue signal during loading | Timed out | — | — | — |
| [41](trials/41/) | Confirmed world entry with three swap chain buffers | Controls confirmed | — | — | — |
| [42](trials/42/) | Measured the FSR Quality baseline with three swap chain buffers | Measured | 35.641 | 33.214 | 29.501 |
| [43](trials/43/) | Measured the cost of raising reflection quality to High | Measured | 35.276 | 32.675 | 30.096 |
| [44](trials/44/) | Logged a GPU error after raising five graphics quality settings | GPU device lost | — | — | — |
| [45](trials/45/) | Checked RT acceleration structure update conditions and missing commands | Measured | 34.922 | 32.788 | 30.139 |
| [46](trials/46/) | Allocated extra scratch space when RT rebuilds exceeded the available buffer | Measured | 34.855 | 32.680 | 30.098 |
| [47](trials/47/) | Remeasured FSR Quality with detailed GPU profiling off | Measured | 36.655 | 34.745 | 28.258 |
| [48](trials/48/) | Remeasured native 4K with detailed GPU profiling off | Measured | 26.578 | 25.320 | 39.120 |
| [49](trials/49/) | Logged a GPU hang after changing the gap threshold for merging small copies | GPU device lost | — | — | — |
| [50](trials/50/) | Verified deferred release of detached RT heaps on hardware | Hardware test | — | — | — |

</details>

<details>
<summary>Trials 53–99 · Ray tracing, GPU diagnostics and shader timing</summary>

| Trial | Experiment | Status or configuration | Avg FPS | 1% low FPS | P99 (ms) |
|---|---|---|---:|---:|---:|
| [53](trials/53/) | Added per-generation reclamation logs for 4 MiB RT heaps | Hardware test | — | — | — |
| [55](trials/55/) | Capped the RT tile unmap queue at 16 pinned heaps | Hardware test | — | — | — |
| [57](trials/57/) | Fixed resource bindings in two sunlight tile shaders | Rendering path verified | — | — | — |
| [63](trials/63/) | Restored native 4K and logged buffer address history for RT acceleration structures | Diagnostics verified | — | — | — |
| [66](trials/66/) | Checked consecutive stalls at native 4K and frame time headroom for the 1% low | Diagnostics verified | — | — | — |
| [67](trials/67/) | Cross-checked RT acceleration structure, shadow and indirect lighting costs using VODKA and Jjamppong GPU timings | Analysis tool verified | — | — | — |
| [75](trials/75/) | Compared per-shader timings and missing samples across native 4K runs | Analysis tool verified | — | — | — |
| [78](trials/78/) | Verified GPU timings and totals for two shader versions in a single run | Analysis tool verified | — | — | — |
| [80](trials/80/) | Compared operation order in 328 shader variants and shortlisted candidates for lower GPU resource use | Analysis tool verified | — | — | — |
| [84](trials/84/) | Counted skipped RT operations and ownership rejections separately during world entry and camera tests | Analysis tool verified | — | — | — |
| [87](trials/87/) | Compared GPU timings for synthetic indirect lighting shaders by execution order | Analysis tool verified | — | — | — |
| [89](trials/89/) | Cross-checked sample counts and GPU timings for alternating indirect lighting shaders | Analysis tool verified | — | — | — |
| [94](trials/94/) | Inspected ray query exit paths in shadow shaders | Analysis tool verified | — | — | — |
| [95](trials/95/) | Checked translation delays and submission order for early command lists that use RT | Isolated test verified | — | — | — |
| [96](trials/96/) | Repeated the initial RT fix test and recalculated frame metrics over 1 minute | Analysis tool verified | — | — | — |
| [97](trials/97/) | Verified alternating GPU timings and indirect calls for two pairs of RT shadow shaders | Analysis tool verified | — | — | — |
| [99](trials/99/) | Estimated potential savings from per-task timings at native 4K across 7 previous runs | Analysis tool verified | — | — | — |

</details>
