package diagnostics

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestRetentionPreservesLiveAndUnownedFiles(t *testing.T) {
	root := t.TempDir()
	makeSession := func(dead bool) string {
		runID, _ := UUID()
		logger, err := New(root, runID)
		if err != nil {
			t.Fatal(err)
		}
		logger.Event("host.started", "host", "info", "started", "system", nil, nil, nil)
		_ = logger.Close()
		files, _ := filepath.Glob(filepath.Join(root, runID+"-*", "0.jsonl"))
		if len(files) != 1 {
			t.Fatal("expected one session file")
		}
		if dead {
			data, err := os.ReadFile(files[0])
			if err != nil {
				t.Fatal(err)
			}
			var row map[string]any
			if err := json.Unmarshal(data, &row); err != nil {
				t.Fatal(err)
			}
			row["processId"] = 2147483647
			data, _ = json.Marshal(row)
			if err := os.WriteFile(files[0], append(data, '\n'), 0600); err != nil {
				t.Fatal(err)
			}
		}
		old := time.Now().Add(-15 * 24 * time.Hour)
		if err := os.Chtimes(files[0], old, old); err != nil {
			t.Fatal(err)
		}
		return files[0]
	}
	live := makeSession(false)
	dead := makeSession(true)
	foreign := filepath.Join(root, "foreign")
	if err := os.Mkdir(foreign, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(foreign, "keep.txt"), []byte("keep"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := pruneHost(root, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(live); err != nil {
		t.Fatalf("live session was removed: %v", err)
	}
	if _, err := os.Stat(dead); !os.IsNotExist(err) {
		t.Fatalf("expired session was retained: %v", err)
	}
	if _, err := os.Stat(filepath.Join(foreign, "keep.txt")); err != nil {
		t.Fatalf("unowned file was removed: %v", err)
	}
}
