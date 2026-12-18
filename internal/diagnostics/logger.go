package diagnostics

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode"
	"unicode/utf16"
)

var uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
var labelPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$`)
var versionPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9.+_-]{0,99}$`)
var hashPattern = regexp.MustCompile(`^[a-f0-9]{64}$`)
var referencePattern = regexp.MustCompile(`^[A-Za-z_$][A-Za-z0-9_$]{0,63}$`)

type Logger struct {
	mu        sync.Mutex
	root      string
	runID     string
	bootID    string
	profile   string
	sequence  uint64
	started   time.Time
	file      *os.File
	fileBytes int64
	fileDay   string
	ordinal   int
	failures  uint64
}

func UUID() (string, error) {
	var value [16]byte
	if _, err := rand.Read(value[:]); err != nil {
		return "", err
	}
	value[6] = value[6]&0x0f | 0x40
	value[8] = value[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", value[:4], value[4:6], value[6:8], value[8:10], value[10:]), nil
}

func ProfileRef(root string) string {
	clean := filepath.Clean(root)
	if runtime.GOOS == "windows" {
		clean = strings.Map(func(char rune) rune {
			if char >= 'A' && char <= 'Z' {
				return char + ('a' - 'A')
			}
			return char
		}, clean)
	}
	sum := sha256.Sum256([]byte(clean))
	return hex.EncodeToString(sum[:])
}

func New(root, runID string) (*Logger, error) {
	bootID, err := UUID()
	if err != nil {
		return nil, err
	}
	if !filepath.IsAbs(root) || !uuidPattern.MatchString(runID) {
		return nil, errors.New("diagnostic root must be absolute")
	}
	logger := &Logger{root: root, runID: runID, bootID: bootID, started: time.Now()}
	if err := pruneHost(root, runID); err != nil {
		logger.failures++
	}
	return logger, nil
}

func (l *Logger) SetProfile(root string) {
	l.mu.Lock()
	l.profile = ProfileRef(root)
	l.mu.Unlock()
}

func (l *Logger) RunID() string { return l.runID }

func (l *Logger) open() error {
	dir := filepath.Join(l.root, l.runID+"-"+l.bootID)
	for current := dir; ; current = filepath.Dir(current) {
		info, err := os.Lstat(current)
		if err == nil && info.Mode()&os.ModeSymlink != 0 {
			return fs.ErrPermission
		}
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		if filepath.Dir(current) == current {
			break
		}
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	if l.ordinal >= 4 {
		old := filepath.Join(dir, fmt.Sprintf("%d.jsonl", l.ordinal-4))
		info, err := os.Lstat(old)
		if err == nil {
			if !info.Mode().IsRegular() || info.Mode()&os.ModeSymlink != 0 {
				return fs.ErrPermission
			}
			if err := os.Remove(old); err != nil {
				return err
			}
		} else if !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	file, err := os.OpenFile(filepath.Join(dir, fmt.Sprintf("%d.jsonl", l.ordinal)), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	l.file = file
	l.fileBytes = 0
	l.ordinal++
	return nil
}

func ErrorCode(err error) string {
	var jsonType *json.UnmarshalTypeError
	var jsonSyntax *json.SyntaxError
	switch {
	case err == nil:
		return "none"
	case errors.As(err, &jsonType):
		return "rpc-json-type"
	case errors.As(err, &jsonSyntax):
		return "rpc-json-syntax"
	case errors.Is(err, fs.ErrNotExist):
		return "ENOENT"
	case errors.Is(err, fs.ErrPermission):
		return "EACCES"
	case errors.Is(err, fs.ErrExist):
		return "EEXIST"
	case errors.Is(err, syscall.ENOSPC) || runtime.GOOS == "windows" && errors.Is(err, syscall.Errno(112)):
		return "ENOSPC"
	case errors.Is(err, syscall.EBUSY) || runtime.GOOS == "windows" && errors.Is(err, syscall.Errno(32)):
		return "EBUSY"
	case errors.Is(err, syscall.EIO) || runtime.GOOS == "windows" && errors.Is(err, syscall.Errno(1117)):
		return "EIO"
	default:
		return "exception"
	}
}

func safeDetails(details map[string]any) map[string]any {
	clean := make(map[string]any)
	for key, value := range details {
		switch key {
		case "stage", "kind", "source", "method", "reason", "systemCode", "operation", "phase", "fromPhase", "toPhase", "check", "packageId", "characterId", "errorCode", "trigger", "command", "channel", "event", "result", "transactionId", "requestId", "part", "pose":
			if text, ok := value.(string); ok && labelPattern.MatchString(text) {
				clean[key] = text
			}
		case "version", "packageVersion":
			if text, ok := value.(string); ok && versionPattern.MatchString(text) {
				clean[key] = text
			}
		case "runtimeHash":
			if text, ok := value.(string); ok && hashPattern.MatchString(text) {
				clean[key] = text
			}
		case "resourceType":
			if text, ok := value.(string); ok {
				switch text {
				case "image", "script", "link", "audio", "video", "source", "other":
					clean[key] = text
				}
			}
		case "resourceScheme":
			if text, ok := value.(string); ok {
				switch text {
				case "character", "content", "file", "http", "https", "data", "blob", "other":
					clean[key] = text
				}
			}
		case "resource":
			if text, ok := value.(string); ok && len(utf16.Encode([]rune(text))) <= 240 && (strings.HasPrefix(text, "payload/") || strings.HasPrefix(text, "dist/renderer/")) && !strings.ContainsAny(text, "\\:?#") && !strings.ContainsFunc(text, unicode.IsControl) {
				valid := true
				for _, part := range strings.Split(text, "/") {
					if part == "" || part == "." || part == ".." {
						valid = false
					}
				}
				if valid {
					clean[key] = text
				}
			}
		case "windowId", "count", "durationMs", "sourceEpochMs", "bytes", "revision", "generation", "attempt", "timeoutMs", "queueDepth", "expectedBytes", "actualBytes", "neededBytes", "freeBytes", "capacity", "activeCount", "droppedCount", "writeFailureCount", "evictedCount", "exitCode", "hungerBefore", "hungerAfter", "energyBefore", "energyAfter", "cleanlinessBefore", "cleanlinessAfter":
			switch number := value.(type) {
			case int:
				if number >= 0 {
					clean[key] = number
				}
			case int64:
				if number >= 0 {
					clean[key] = number
				}
			case float64:
				if validNumber(number) {
					clean[key] = number
				}
			}
		case "duplicate", "existing", "writable", "released", "saved", "recovered", "complete", "cancelled", "applied", "carePaused":
			if flag, ok := value.(bool); ok {
				clean[key] = flag
			}
		}
	}
	return clean
}

func (l *Logger) Event(code, module, level, status, category string, details map[string]any, scope map[string]string, err error) {
	if l == nil {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	l.sequence++
	now := time.Now().UTC()
	day := now.Format(time.DateOnly)
	row := map[string]any{
		"format": "desket-diagnostics", "schemaVersion": 2, "eventId": "", "utcTime": now.Format("2006-01-02T15:04:05.000Z"),
		"runId": l.runID, "processBootId": l.bootID, "process": "host", "processId": os.Getpid(), "sequence": l.sequence,
		"monotonicMs": float64(time.Since(l.started).Microseconds()) / 1000, "module": module, "code": code, "level": level,
		"status": status, "category": category, "details": safeDetails(details), "redactedFields": 0,
	}
	if l.profile != "" {
		row["profileRef"] = l.profile
	}
	for _, key := range []string{"traceId", "spanId", "parentSpanId", "instanceId"} {
		if value := scope[key]; uuidPattern.MatchString(value) {
			row[key] = value
		}
	}
	if err != nil {
		row["error"] = map[string]string{"code": ErrorCode(err)}
	}
	eventID, idErr := UUID()
	if idErr != nil {
		l.failures++
		return
	}
	row["eventId"] = eventID
	line, marshalErr := json.Marshal(row)
	if marshalErr != nil || len(line) > 16*1024 {
		l.failures++
		return
	}
	line = append(line, '\n')
	if l.file != nil && (l.fileDay != day || l.fileBytes+int64(len(line)) > 5*1024*1024) {
		_ = l.file.Close()
		l.file = nil
	}
	if l.file == nil {
		if openErr := l.open(); openErr != nil {
			l.failures++
			return
		}
		l.fileDay = day
	}
	count, writeErr := l.file.Write(line)
	l.fileBytes += int64(count)
	if writeErr != nil || count != len(line) {
		l.failures++
		_ = l.file.Close()
		l.file = nil
	}
	if l.file != nil && (level == "fatal" || level == "error") {
		if syncErr := l.file.Sync(); syncErr != nil {
			l.failures++
		}
	}
}

func (l *Logger) Close() error {
	if l == nil {
		return nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.file == nil {
		return nil
	}
	err := l.file.Close()
	l.file = nil
	return err
}
