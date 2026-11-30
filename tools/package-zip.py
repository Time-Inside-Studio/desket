"""Create a UTF-8 ZIP with a single enclosing directory; Node verifies it before publication."""
import pathlib
import sys
import zipfile
import hashlib
import os
import shutil
import uuid

if sys.argv[1] == '--publish':
    source = pathlib.Path(sys.argv[2]).resolve()
    destination = pathlib.Path(sys.argv[3]).resolve()
    with source.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    destination.parent.mkdir(parents=True, exist_ok=True)
    partial = destination.with_name(destination.name + '.' + uuid.uuid4().hex + '.tmp')
    checksum = pathlib.Path(str(destination) + '.sha256')
    checksum_partial = pathlib.Path(str(partial) + '.sha256')
    try:
        shutil.copyfile(source, partial)
        checksum_partial.write_text(digest + '  ' + destination.name + '\n', encoding='utf-8')
        os.replace(partial, destination)
        os.replace(checksum_partial, checksum)
    finally:
        partial.unlink(missing_ok=True)
        checksum_partial.unlink(missing_ok=True)
    sys.exit(0)

root = pathlib.Path(sys.argv[1]).resolve()
destination = pathlib.Path(sys.argv[2]).resolve()
with zipfile.ZipFile(destination, 'x', compression=zipfile.ZIP_DEFLATED, compresslevel=5) as archive:
    for file in sorted(root.rglob('*')):
        if file.is_symlink():
            raise ValueError('Symbolic links are not allowed')
        if file.is_file():
            archive.write(file, file.relative_to(root.parent).as_posix())
