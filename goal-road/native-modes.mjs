// Shared exact names for seed, warm cache, launcher and offline checks.
export const ahead='native2-ahead', card='native2-card', remat='native2-remat', repeat='native2-repeat';
export const probe='39f0e9aeb156a61c';
export const profile=probe+'=balanced_remat';
export const native2Modes=Object.freeze(['native2',ahead,card,remat,repeat]);
export const nativeModes=Object.freeze(['native',...native2Modes]);
export const diagnostics=Object.freeze(['taau','timing','local-low','atlas-flags','atlas-control',
  'atlas-visibility','atlas-performance','atlas-calibration',...nativeModes]);
