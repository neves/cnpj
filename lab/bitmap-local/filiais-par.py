"""Run in the working folder produced by filiais.cpp. Inputs are trusted snapshots."""
from pathlib import Path
from struct import Struct, pack
from subprocess import check_output

directory = Struct("<100001I")
full = Path("filiais.bin").read_bytes()
active = Path("filiais-ativas.bin").read_bytes()
all_offsets = directory.unpack_from(full)
active_offsets = directory.unpack_from(active)
assert all_offsets[-1] == len(full) and active_offsets[-1] == len(active)
count = (len(full) - directory.size) // 3
mask = bytearray((count + 7) // 8)
for p in range(100000):
    start, end = active_offsets[p:p+2]
    for pos in range(all_offsets[p], all_offsets[p+1], 3):
        if start < end and full[pos:pos+3] == active[start:start+3]:
            i = (pos-directory.size)//3
            mask[i//8] |= 1 << (i%8)
            start += 3
    assert start == end, f"active record missing in prefix {p}"
print(count, sum(x.bit_count() for x in mask), len(mask), flush=True)
Path("filiais.mask").write_bytes(mask)
base = Path("filiais.bin.runs.br").read_bytes()
assert check_output(["brotli","-dc"],input=base)==Path("filiais.bin.runs").read_bytes()
for name, cmd in [("br",["brotli","-q","11"]),("zst",["zstd","-19","-q"]),("xz",["xz","-9"]),("gz",["gzip","-9","-n"])]:
    data = check_output(cmd+["-c"],input=mask)
    restored = check_output([cmd[0],"-dc"],input=data)
    assert restored == mask
    print(name,len(data),4+len(base)+len(data),flush=True)
    if name=="br":
        bundle=Path("filiais-par.bundle")
        bundle.write_bytes(pack("<I",len(base))+base+data)
        assert bundle.read_bytes()[4:]==base+data
        saved=restored

# Only the complete file and decoded mask are needed to rebuild the active index.
offsets=[]
records=bytearray()
for p in range(100000):
    offsets.append(directory.size+len(records))
    for pos in range(all_offsets[p],all_offsets[p+1],3):
        i=(pos-directory.size)//3
        if saved[i//8] & (1 << (i%8)):
            records.extend(full[pos:pos+3])
offsets.append(directory.size+len(records))
assert directory.pack(*offsets)+records == active
print("Active index verified byte for byte")
