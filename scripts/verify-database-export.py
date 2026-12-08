"""Verify the entire supplied SQL export before a staging restore; never execute it here."""
from pathlib import Path
import hashlib, json, re, sys
if len(sys.argv) != 2:
    raise SystemExit('Usage: python scripts/verify-database-export.py SOURCE_SQL_FILE')
source = Path(sys.argv[1])
out = Path(__file__).resolve().parents[1] / '.cache' / 'database-import'
out.mkdir(parents=True, exist_ok=True)
data = source.read_bytes().replace(b'\r\n', b'\n')
expected = 'e76e82ca907c2dc42d63105539f28a890f876e5c9a147d5240d85da61bced492'
assert hashlib.sha256(data).hexdigest() == expected, 'SQL checksum mismatch'
text = data.decode('utf-8')
counts, columns, ddl, statements = {}, {}, [], []
current, buffer = None, []
for line in text.splitlines():
    if current:
        if line == r'\.': current = None
        else: counts[current] += 1
        continue
    match = re.fullmatch(r'COPY public\.([a-z_][a-z0-9_]*) \(([^)]+)\) FROM stdin;', line)
    if match:
        assert not buffer
        current = match.group(1); counts[current] = 0; columns[current] = match.group(2).split(', ')
        continue
    if not line.strip() or line.startswith('--'): continue
    if line.startswith('\\'):
        assert re.fullmatch(r'\\(?:un)?restrict [A-Za-z0-9]+', line), 'Unexpected psql command'
        continue
    buffer.append(line)
    if line.endswith(';'):
        statement = '\n'.join(buffer)
        assert re.match(r'^(?:SET [a-z_]+ = |SELECT pg_catalog\.set_config\(|CREATE TABLE public\.|ALTER TABLE ONLY public\.|CREATE (?:UNIQUE )?INDEX )', statement), 'Unexpected statement: ' + statement[:70]
        statements.append(statement); buffer=[]
assert not buffer and not current
assert len(counts) == 28 and sum(counts.values()) == 581, 'Source row counts differ from manifest'
(out/'verified-source.sql').write_bytes(data)
# PostgreSQL 17 added this session parameter; remove it only for the local PostgreSQL 16 staging server.
staging = text.replace('SET transaction_timeout = 0;\n','')
(out/'staging-compatible.sql').write_text(staging,encoding='utf-8',newline='\n')
(out/'export-verification.json').write_text(json.dumps({'sha256':expected,'bytes':len(data),'tables':counts,'totalRows':sum(counts.values()),'columns':columns,'statements':len(statements),'stagingCompatibilityChange':'Removed only SET transaction_timeout = 0 for PostgreSQL 16.'},indent=2),encoding='utf-8')
print(json.dumps({'checksum':'verified','tables':len(counts),'totalRows':sum(counts.values()),'statements':len(statements),'output':str(out)},indent=2))
