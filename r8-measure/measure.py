import glob, json, os, struct, sys, zipfile
b = sys.argv[1]
def dex(path):
    z = zipfile.ZipFile(path); n = []
    for i in z.infolist():
        if i.filename.endswith('.dex'):
            d = z.read(i); n.append((i.filename, len(d), struct.unpack('<I', d[88:92])[0], struct.unpack('<I', d[96:100])[0]))
    return z, n
for p in glob.glob(b + '/outputs/**/*.aab', recursive=True) + glob.glob(b + '/outputs/**/*.apk', recursive=True):
    z, n = dex(p)
    print('MEASURE', os.path.basename(p), 'file', os.path.getsize(p), 'dex', sum(x[1] for x in n), 'method_ids', sum(x[2] for x in n), 'classes', sum(x[3] for x in n), n)
    for i in z.namelist():
        if i.endswith('r8.json'):
            print('MEASURE r8.json', z.read(i).decode()[:3000])
m = b + '/outputs/mapping/release/'
print(os.listdir(m))
c = open(m + 'configuration.txt', errors='replace').read().splitlines()
print('MEASURE rules', len(c), 'dont*:', [l for l in c if l.strip() in ('-dontoptimize', '-dontobfuscate', '-dontshrink') or 'optimizationpasses' in l or 'allowaccessmod' in l])
print('MEASURE missing_rules', open(m + 'missing_rules.txt').read() if os.path.exists(m + 'missing_rules.txt') else None)
keep = [l for l in c if l.startswith('-keep') and '**' in l and 'class' in l]
print('\n'.join('WIDE ' + l for l in keep))
