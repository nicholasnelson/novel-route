import http.server, json, os, sqlite3, subprocess, sys, tarfile, threading, time, shutil, re
PKG='app.novelroute'; DIR=f'/data/data/{PKG}/files'; OUT='out'; os.makedirs(OUT,exist_ok=True)
state={'status':503}; posts=[]; checks=[]
def log(*a): print(*a,flush=True)
def check(name,ok,detail=''):
    checks.append((name,bool(ok),str(detail))); log(('PASS ' if ok else 'FAIL ')+name,detail)

# As many libraries as the live server has (6,291), with text of its average lengths.
LIBS=[[f'sl:{i}',f'Test street library {i:04d}',-37.9+(i%80)*0.05,138.6+(i//80)*0.05,'x'*137,f'https://streetlibrary.org.au/listing/test-library-number-{i:05d}/',0] for i in range(1,6292)]
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def send(self,code,body):
        b=json.dumps(body).encode(); self.send_response(code); self.send_header('Content-Type','application/json'); self.send_header('ETag','W/"1"'); self.send_header('Content-Length',str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.path.startswith('/v1/snapshot'): self.send(200,{'version':'1','generatedAt':'2027-01-01T00:00:00Z','libraries':LIBS})
        elif self.path.startswith('/v1/sightings'): self.send(200,{'libraries':[]})
        elif self.path.startswith('/v1/tiles'): self.send(200,{'status':'complete','libraries':[]})
        else: self.send(404,{})
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        posts.append({'t':time.time(),'path':self.path,'body':body,'answered':state['status']}); self.send(state['status'],{})
threading.Thread(target=http.server.ThreadingHTTPServer(('0.0.0.0',8787),H).serve_forever,daemon=True).start()

def adb(*a,ok=False):
    r=subprocess.run(['adb',*a],capture_output=True,text=True,timeout=240)
    if r.returncode and not ok: raise RuntimeError(f'adb {a}: {r.stdout} {r.stderr}')
    return (r.stdout+r.stderr).replace('\r','').strip()
def sh(c,ok=False): return adb('shell',c,ok=ok)
def root(on=True):
    adb('root' if on else 'unroot',ok=True); time.sleep(3); adb('wait-for-device'); time.sleep(1)
def start(): sh(f'am start -n {PKG}/.MainActivity')
def home(): sh('input keyevent KEYCODE_HOME'); time.sleep(4)
def stop(): home(); sh(f'am force-stop {PKG}'); time.sleep(1)
def shot(n):
    with open(f'{OUT}/{n}.png','wb') as f: subprocess.run(['adb','exec-out','screencap','-p'],stdout=f,timeout=60)
def pull(name):
    d=f'{OUT}/{name}'; shutil.rmtree(d,ignore_errors=True); adb('pull',f'{DIR}/SQLite',d)
    sizes={f:os.path.getsize(f'{d}/{f}') for f in sorted(os.listdir(d))}
    return sqlite3.connect(f'{d}/novelroute.db'),sizes
def edit(sqls):
    """Change the stopped app's database on the host and put it back with the same owner."""
    con,_=pull('edit')
    for s in sqls: con.execute(s)
    con.commit(); con.execute('PRAGMA wal_checkpoint(TRUNCATE)'); con.close()
    own=sh(f'stat -c %u:%g {DIR}'); sh(f'rm -f {DIR}/SQLite/*'); adb('push',f'{OUT}/edit/novelroute.db',f'{DIR}/SQLite/novelroute.db')
    sh(f'chown {own} {DIR}/SQLite/novelroute.db; chmod 600 {DIR}/SQLite/novelroute.db; restorecon -R {DIR}')
def facts(con):
    q=lambda s:con.execute(s).fetchall()
    kv=dict(q('SELECT key,value FROM kv'))
    return {'visits':q('SELECT id,library_id,visited_at,source FROM visits ORDER BY id'),'outbox':q('SELECT id,sent FROM outbox ORDER BY id'),
      'queue':[json.loads(e)['session'] for (e,) in q('SELECT event FROM analytics_queue')],'kv':kv,'libraries':q('SELECT count(*) FROM libraries')[0][0]}
def wait(f,t=90):
    end=time.time()+t
    while time.time()<end:
        if f(): return True
        time.sleep(2)
    return False
def filler():
    own=sh(f'stat -c %u:%g {DIR}'); sh(f'mkdir -p {DIR}/.mapbox/map_data && dd if=/dev/urandom of={DIR}/.mapbox/map_data/filler.bin bs=1048576 count=30 2>/dev/null && chown -R {own} {DIR}/.mapbox && restorecon -R {DIR}')
def reports(since=0): return [p for p in posts if p['path']=='/v1/reports' and p['t']>=since]
def events(since=0): return [p for p in posts if p['path']=='/v1/events' and p['t']>=since]
def restore_script():
    root(False)
    r=subprocess.run(['bash','scripts/restore-test.sh'],capture_output=True,text=True,timeout=400); log('\n'.join(l for l in r.stdout.split('\n') if 'progress' not in l),r.stderr)
    root(); return r
def db_ready():
    try: con,_=pull('poll'); n=con.execute('SELECT count(*) FROM libraries').fetchone()[0]; return n>0
    except Exception: return False

def main():
    now=int(time.time()*1000); day=time.strftime('%Y-%m-%d')
    root(); sh('settings put global window_animation_scale 0')
    log('Android',sh('getprop ro.build.version.release'),'API',sh('getprop ro.build.version.sdk'))

    log('== 1. Before 1.8.1: the same app without the rules, with 30 MB of map cache')
    adb('install','apks/without-rules.apk'); start(); check('app opens and stores the library list (old rules)',wait(db_ready)); home(); filler()  # not force-stopped: Android never backs up a stopped app
    sh('bmgr enable true'); log(sh('bmgr transport com.android.localtransport/.LocalTransport'))
    r=sh(f'bmgr backupnow {PKG}'); log(r); check('without the rules Android refuses the whole backup',f'Package {PKG} with result: Size quota exceeded' in r)
    log(sh('bmgr list transports')); adb('uninstall',PKG)

    log('== 2. 1.8.1 with visits, settings and waiting reports')
    log(sh('bmgr transport com.google.android.gms/.backup.BackupTransportService',ok=True))
    adb('install','apks/with-rules.apk'); start(); check('app opens and stores the library list (1.8.1)',wait(db_ready)); time.sleep(5); stop()
    first=facts(pull('first')[0]); check('the install time is remembered','installed_at' in first['kv'],first['kv'].get('installed_at'))
    hints=['location_explained','tap_library','doors','menu','sharing','analytics','walk']
    edit([f"INSERT OR REPLACE INTO kv VALUES('hint:{h}','{now}')" for h in hints]
      +[f"INSERT INTO visits VALUES('v{i}','sl:{i}',{now-i*86400000},'manual',NULL)" for i in range(1,6)]
      +[f"INSERT INTO outbox VALUES('v1','sl:1','seen','{day}',{now-60000},0)",f"INSERT INTO outbox VALUES('m7','sl:7','missing','{day}',{now-50000},0)",
        "INSERT OR REPLACE INTO kv VALUES('map_due_only','1')",f"INSERT OR REPLACE INTO kv VALUES('review_requested','{now}')"])
    state['status']=503; t=time.time(); start()
    check('control: a waiting report does go out when the app opens (answered 503, so it stays waiting)',wait(lambda:len(reports(t))>0),[p['body'] for p in reports(t)])
    time.sleep(8); shot('before'); home(); time.sleep(4)
    con,sizes=pull('atbackup'); before=facts(con); log('database files before backup',sizes)
    check('two reports and some statistics are waiting',[s for _,s in before['outbox']]==[0,0] and len(before['queue'])>0,(before['outbox'],len(before['queue'])))
    filler(); log(sh(f'cd {DIR} && du -ak . | sort -rn | head -25')); total=int(sh(f'du -sk {DIR}').split()[0])

    log('== 3. Back up, uninstall, reinstall (scripts/restore-test.sh)')
    old_sessions=set(before['queue'])
    r=restore_script(); check('backup succeeds with the same 30 MB of map cache',r.returncode==0)
    store=sh(f'find /data/data/com.android.localtransport /data/user/0/com.android.localtransport /cache/backup -type f -name "{PKG}" 2>/dev/null',ok=True).split('\n')[0]
    log('backup file',store); adb('pull',store,f'{OUT}/backup.tar')
    with tarfile.open(f'{OUT}/backup.tar') as tf: entries=[(m.name,m.size) for m in tf.getmembers()]
    for e in entries: log('  ',e)
    names=[n for n,_ in entries if not n.endswith('_manifest') and not n.endswith('_meta')]
    check('the backup holds only the database folder',names and all(n.startswith(f'apps/{PKG}/f/SQLite') for n in names))
    size=os.path.getsize(f'{OUT}/backup.tar'); check('backup size',size<25*1024*1024,f'{size/1e6:.2f} MB of {total/1000:.1f} MB in files/')
    con,_=pull('restored'); raw=facts(con)
    check('before first open: visits are back',raw['visits']==before['visits'],len(raw['visits']))
    check('before first open: the restored copy still has the two reports waiting',[s for _,s in raw['outbox']]==[0,0])
    check('the map cache was not restored','No such file' in sh(f'ls {DIR}/.mapbox',ok=True))

    log('== 4. Open the restored app; the server now accepts everything')
    state['status']=200; t=time.time(); start(); time.sleep(45); shot('after'); home(); time.sleep(6)
    log('stays open past the longest gap between reports'); start(); time.sleep(330); stop()
    after=facts(pull('after')[0])
    check('no report was sent again in over 6 minutes',not reports(t),[p['body'] for p in reports(t)])
    sent={e['session'] for p in events(t) for e in p['body']['events']}
    check('statistics: new ones sent, none from before the backup',sent and not (sent&old_sessions),f'{len(sent)} new session(s)')
    check('visits are all there',after['visits']==before['visits'],after['visits'])
    check('settings, hints and review request kept',all(after['kv'].get(k)==before['kv'].get(k) for k in before['kv'] if k.startswith('hint:') or k in('map_due_only','review_requested')))
    check('the old reports are marked as sent',[s for _,s in after['outbox']]==[1,1],after['outbox'])
    check('the new install time replaced the old one',after['kv']['installed_at']!=before['kv']['installed_at'])

    log('== 5. A new report after the restore, then opt-outs through a second restore')
    edit([f"INSERT INTO outbox VALUES('v9','sl:9','seen','{day}',{now-60000},0)"]); t=time.time(); start(); wait(lambda:len(reports(t))>0,60); time.sleep(5); stop()
    check('a new report is sent, once',[p['body']['libraryId'] for p in reports(t)]==['sl:9'])
    edit(["INSERT OR REPLACE INTO kv VALUES('share_reports','0')","INSERT OR REPLACE INTO kv VALUES('analytics_on','0')","DELETE FROM analytics_queue"])
    start(); time.sleep(8); home(); r=restore_script(); check('second backup and reinstall',r.returncode==0)
    t=time.time(); start(); time.sleep(40); stop(); o=facts(pull('optout')[0])
    check('opt-outs are still off and nothing was sent',o['kv'].get('share_reports')=='0' and o['kv'].get('analytics_on')=='0' and not [p for p in posts if p['t']>=t])
    check('visits survive a second restore',o['visits']==before['visits'])

try: main()
except Exception as e:
    import traceback; traceback.print_exc(); checks.append(('ran to the end',False,repr(e)))
    log(sh(f'logcat -d -t 400 | grep -iE "backup|novelroute|ReactNative|AndroidRuntime" | tail -80',ok=True))
log('=== SUMMARY'); [log('PASS' if ok else 'FAIL',n,'|',d[:300]) for n,ok,d in checks]
json.dump(checks,open(f'{OUT}/checks.json','w'))
sys.exit(any(not ok for _,ok,_ in checks))
