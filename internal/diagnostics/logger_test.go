package diagnostics

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

func TestLoggerRotatesAcrossDays(t *testing.T) {
	runID, err := UUID()
	if err != nil {
		t.Fatal(err)
	}
	logger, err := New(t.TempDir(), runID)
	if err != nil {
		t.Fatal(err)
	}
	defer logger.Close()
	write := func() { logger.Event("host.started", "host", "info", "started", "state", nil, nil, nil) }
	write()
	logger.fileDay = "2000-01-01"
	write()
	if logger.ordinal != 2 || logger.failures != 0 {
		t.Fatalf("rotation: files=%d failures=%d", logger.ordinal, logger.failures)
	}
}

func TestLoggerWritesStructuredAndFilteredEvidence(t *testing.T) {
	runID, err := UUID()
	if err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	logger, err := New(root, runID)
	if err != nil {
		t.Fatal(err)
	}
	logger.SetProfile(filepath.Join(root, "profile"))
	instance, _ := UUID()
	logger.Event("native.render.failed", "render", "error", "failed", "error", map[string]any{
		"resource": "payload/images/body.png", "reason": "image-decode", "password": "private-secret",
	}, map[string]string{"instanceId": instance, "traceId": "private-secret"}, errors.New("private error message"))
	if err := logger.Close(); err != nil {
		t.Fatal(err)
	}
	files, err := filepath.Glob(filepath.Join(root, "*", "0.jsonl"))
	if err != nil || len(files) != 1 {
		t.Fatalf("expected one log file, got %v: %v", files, err)
	}
	data, err := os.ReadFile(files[0])
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(data), "private") {
		t.Fatal("private value appeared in log")
	}
	var row struct {
		RunID      string            `json:"runId"`
		InstanceID string            `json:"instanceId"`
		ProfileRef string            `json:"profileRef"`
		Details    map[string]string `json:"details"`
	}
	if err := json.Unmarshal(data, &row); err != nil {
		t.Fatal(err)
	}
	if row.RunID != runID || row.InstanceID != instance || row.ProfileRef == "" || row.Details["resource"] != "payload/images/body.png" {
		t.Fatalf("unexpected diagnostic event: %+v", row)
	}
}

func TestErrorCodeKeepsSystemFailureCategory(t *testing.T) {
	if got := ErrorCode(&os.PathError{Op: "write", Path: "private", Err: syscall.ENOSPC}); got != "ENOSPC" {
		t.Fatalf("expected disk-full category, got %q", got)
	}
}
