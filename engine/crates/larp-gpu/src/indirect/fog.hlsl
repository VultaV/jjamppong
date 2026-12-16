// One read-only indirect argument. No title buffer is bound as a UAV.
// The other budget words are owned by the normal clamp. Bits 0..4 and
// 8..12 describe independent readers. An empty call still sets SEEN.
cbuffer Input : register(b0) {
    uint at_word;
    uint reader;
};
StructuredBuffer<uint> source_args : register(t0);
RWStructuredBuffer<uint> note : register(u1);
[numthreads(1,1,1)]
void main() {
    if (reader > 1u) return;
    uint x = source_args[at_word];
    uint y = source_args[at_word + 1u];
    uint z = source_args[at_word + 2u];
    uint flags = 1u;
    if (x == 0u || y == 0u || z == 0u) flags |= 4u;
    if (y != 1u || z != 1u) flags |= 8u;
    if (max(x,max(y,z)) > 65535u) flags |= 16u;
    uint shift = reader * 8u;
    uint old;
    InterlockedOr(note[7], flags << shift, old);
    if (old & (1u << shift)) {
        uint ignored;
        InterlockedOr(note[7], 2u << shift, ignored);
    }
    InterlockedMax(note[8u + reader], x);
}
