import hashlib,json,re,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
m=json.loads((root/'manifests/baseline-20261203.json').read_text(encoding='utf-8'))
issues=[]
for row in m['copied_text_files']:
 p=root/row['repository_path']
 if not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest()!=row['sha256']:
  issues.append({'file':row['repository_path'],'check':'hash_mismatch_or_missing'})
patterns={'private_key':r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----','github_token':r'\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b','aws_key':r'\bAKIA[A-Z0-9]{16}\b','slack_token':r'\bxox[baprs]-[0-9A-Za-z-]{20,}\b','credential_url':r'https?://[^/\s:]+:[^/@\s]+@'}
for p in root.rglob('*'):
 if not p.is_file() or '.git' in p.parts or p==Path(__file__).resolve():continue
 if p.suffix not in ['.md','.json','.js','.html','.css','.txt','.example','.template']:continue
 text=p.read_text(encoding='utf-8',errors='replace')
 for name,pattern in patterns.items():
  for match in re.finditer(pattern,text):
   issues.append({'file':p.relative_to(root).as_posix(),'check':name,'line':text.count('\n',0,match.start())+1})
print(json.dumps({'copied_files_checked':len(m['copied_text_files']),'manifest_assets':len(m['files']),'issues':issues,'scope':'offline hashes/common credential patterns; not full security audit'},ensure_ascii=False,indent=2))
sys.exit(bool(issues))
