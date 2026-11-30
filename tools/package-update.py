"""Create only a prevalidated offline update tree; never invoke archive content."""
import pathlib
import sys
import zipfile

root = pathlib.Path(sys.argv[1]).resolve()
destination = pathlib.Path(sys.argv[2]).resolve()
with zipfile.ZipFile(destination, 'x', compression=zipfile.ZIP_DEFLATED, compresslevel=5) as archive:
    for file in sorted(root.rglob('*')):
        if file.is_symlink():
            raise ValueError('Links are forbidden in an offline update')
        if file.is_file():
            archive.write(file, file.relative_to(root).as_posix())
