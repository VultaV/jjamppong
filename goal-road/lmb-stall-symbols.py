"""Resolve our own closed trial 20 host frames against its matching local build.
No process attach, symbol server, game execution or modification of the trace.
"""
from pathlib import Path
import ctypes as c
import hashlib
import json
import re

ROOT = Path(__file__).resolve().parents[1]
RELEASE = ROOT / 'bench-lmb-retain/target/release'
IMG = RELEASE / 'vodka.exe'
PDB = RELEASE / 'vodka.pdb'
EXPECTED = '29DAF666369584472490410ADEC950723129EB3B655AE684AD75A2278D422AEF'
DBG_HASH = '9D9E8F41A0343D49F7E90F1FC3BE8E9C8B5C3ED92FA0FB9E7A80B1DC2DE60C9E'
U, Q, A, Ptr = c.c_uint32, c.c_uint64, c.c_char_p, c.c_void_p

class Symbol(c.Structure):
    _fields_ = [('size', U), ('type', U), ('reserved', Q*2), ('index', U),
                ('length', U), ('base', Q), ('flags', U), ('value', Q),
                ('address', Q), ('register', U), ('scope', U), ('tag', U),
                ('used', U), ('maximum', U), ('name', c.c_char*1)]

class Line(c.Structure):
    _fields_ = [('size', U), ('key', Ptr), ('number', U), ('file', A), ('address', Q)]

def checked(ok):
    if not ok:
        raise c.WinError(c.get_last_error())

def symbols(rvas):
    if (c.sizeof(Symbol), Symbol.name.offset, c.sizeof(Line)) != (88, 84, 40):
        raise ValueError("64-bit Windows required")
    dbg = c.WinDLL('dbghelp.dll', use_last_error=True, winmode=0x800)
    def bind(name, result, *args):
        call = getattr(dbg, name)
        call.argtypes, call.restype = args, result
        return call
    initialize = bind('SymInitializeW', U, Ptr, c.c_wchar_p, U)
    options = bind('SymSetOptions', U, U)
    load = bind('SymLoadModuleExW', Q, Ptr, Ptr, c.c_wchar_p, c.c_wchar_p, Q, U, Ptr, U)
    find = bind('SymFromAddr', U, Ptr, Q, c.POINTER(Q), c.POINTER(Symbol))
    line = bind('SymGetLineFromAddr64', U, Ptr, Q, c.POINTER(U), c.POINTER(Line))
    cleanup = bind('SymCleanup', U, Ptr)
    key = id(dbg)
    options(0x80000 | 0x400 | 0x200 | 0x10 | 2)  # quiet, exact symbols, line numbers, undecorate
    checked(initialize(key, str(RELEASE), 0))
    results = {}
    try:
        base = load(key, None, str(IMG), None, 0x140000000, 0, None, 0)
        checked(base)
        for rva in sorted(rvas):
            raw = c.create_string_buffer(c.sizeof(Symbol) + 4096)
            sym = c.cast(raw, c.POINTER(Symbol))
            sym.contents.size = c.sizeof(Symbol)
            sym.contents.maximum = 4096
            out = {}
            offset = Q()
            if find(key, base+rva, c.byref(offset), sym) and sym.contents.base == base:
                span = min(sym.contents.used, 4095)
                out['function'] = c.string_at(c.addressof(raw)+Symbol.name.offset, span).decode('utf8', 'replace')
                out['displacement'] = offset.value
            src = Line()
            src.size = c.sizeof(src)
            if line(key, base+rva, c.byref(U()), c.byref(src)) and src.file:
                path = src.file.decode('mbcs', 'replace').replace('\\','/')
                out['file'] = path.rsplit('/bench-lmb-retain/',1)[-1] if '/bench-lmb-retain/' in path else path.split('/')[-1]
                out['line'] = src.number
            results[hex(rva)] = out
        if not any('line' in s for s in results.values()):
            raise ValueError("no matching line records")
        return results
    finally:
        cleanup(key)

def digest(data):
    return hashlib.sha256(data).hexdigest().upper()

def main():
    run, = (ROOT / 'play-lmb/logs').glob('*-4k60-lmb-pad-20')
    if (digest(IMG.read_bytes()) != EXPECTED or digest(PDB.read_bytes()) != DBG_HASH or
        json.loads((run / 'request.json').read_bytes())['sha256'] != EXPECTED or
        json.loads((run / 'exit.json').read_bytes())['code'] != 0x887a0005):
        raise ValueError("wrong module or trial")
    raw = (run / 'play.log.err').read_bytes()
    log = raw.decode('utf8', 'replace')
    count, = re.findall(r'larp: stacks of (\d+) threads', log)
    threads, rvas = [], set()
    for row in log.splitlines():
        header = re.match(r'^  thread (\d+) "(.*?)" start ', row)
        frame = re.match(r'^    #(\d+)\s+(.+?)\+(0x[\da-f]+)$', row, re.I)
        if header:
            threads.append({'id':int(header[1]), 'name':header[2], 'frames':[]})
        elif frame:
            # Retain the logged return addresses. No guess about instruction offsets.
            number, module, addr = frame.groups()
            threads[-1]['frames'].append({'n':int(number),'module':module,'rva':addr})
            if module.lower()=='jjamppong.exe':
                rvas.add(int(addr, 16))
    if len(threads)!=int(count):
        raise ValueError("incomplete stack capture")
    table = symbols(rvas)
    print(json.dumps({'trial':20,'logSHA256':digest(raw),'exeSHA256':EXPECTED,'pdbSHA256':DBG_HASH,
        'scope':'Host symbols, original logged offsets. Snapshot at the 20 second warning only.',
        'threadCount':len(threads),'distinctHostFrames':len(table),
        'resolved':sum('function' in x for x in table.values()),
        'withLines':sum('line' in x for x in table.values()),'hostSymbols':table,'threads':threads},indent=2))

if __name__=='__main__':
    main()
