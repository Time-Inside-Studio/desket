package desktop

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

type MediaFile struct {
	File   string
	Size   int64
	SHA256 string
}

func (media MediaFile) Open() (*os.File, error) {
	if !filepath.IsAbs(media.File) || media.Size < 0 {
		return nil, errors.New("invalid media descriptor")
	}
	file, err := os.Open(media.File)
	if err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() != media.Size {
		file.Close()
		return nil, errors.New("media file changed")
	}
	if media.SHA256 != "" {
		hash := sha256.New()
		if _, err := io.CopyN(hash, file, media.Size); err != nil || fmt.Sprintf("%x", hash.Sum(nil)) != media.SHA256 {
			file.Close()
			return nil, errors.New("media digest changed")
		}
		if _, err := file.Seek(0, io.SeekStart); err != nil {
			file.Close()
			return nil, err
		}
	}
	return file, nil
}
