package diagnostics

import (
	"archive/zip"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestExportReadsMatchingProfileAndSanitizesRecords(t *testing.T) {
	root := t.TempDir()
	profile := filepath.Join(root, "profile")
	hostRoot := filepath.Join(root, "host")
	runID, _ := UUID()
	bootID, _ := UUID()
	eventID, _ := UUID()
	instanceID, _ := UUID()
	buildID, _ := UUID()
	dir := filepath.Join(profile, "appdata", "Desket", "platform-diagnostics", runID+"-"+bootID)
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	fingerprint := strings.Repeat("a", 64)
	row := map[string]any{"format": "desket-diagnostics", "schemaVersion": 2, "eventId": eventID, "utcTime": time.Now().UTC().Format(time.RFC3339Nano), "runId": runID, "processBootId": bootID, "buildId": buildID, "code": "instance.start.failed", "module": "instance", "level": "error", "status": "failed", "category": "error", "instanceId": instanceID, "sequence": map[string]string{"password": "private-sequence"}, "details": map[string]any{"resource": "payload/body.png", "resourceType": "image", "resourceScheme": "character", "runtimeHash": fingerprint, "password": "private-content"}, "error": map[string]any{"type": "ReferenceError", "reference": "missingFunction", "fileHash": fingerprint, "message": "private-message"}}
	raw, _ := json.Marshal(row)
	if err := os.WriteFile(filepath.Join(dir, "0.jsonl"), append(raw, '\n'), 0600); err != nil {
		t.Fatal(err)
	}
	for _, profileRoot := range []string{profile, filepath.Join(root, "other-profile")} {
		hostRun, _ := UUID()
		logger, err := New(hostRoot, hostRun)
		if err != nil {
			t.Fatal(err)
		}
		logger.SetProfile(profileRoot)
		logger.Event("host.started", "host", "info", "started", "system", nil, nil, nil)
		_ = logger.Close()
	}
	destination := filepath.Join(root, "report.zip")
	if err := Export(profile, hostRoot, destination, "", ""); err != nil {
		t.Fatal(err)
	}
	if err := Export(profile, hostRoot, destination, "", ""); !os.IsExist(err) {
		t.Fatalf("expected an existing destination error, got %v", err)
	}
	archive, err := zip.OpenReader(destination)
	if err != nil {
		t.Fatal(err)
	}
	defer archive.Close()
	var content string
	for _, file := range archive.File {
		if file.Name != "events.jsonl" {
			continue
		}
		reader, err := file.Open()
		if err != nil {
			t.Fatal(err)
		}
		data, err := io.ReadAll(reader)
		_ = reader.Close()
		if err != nil {
			t.Fatal(err)
		}
		content = string(data)
	}
	if strings.Contains(content, "private") || strings.Contains(content, instanceID) || strings.Contains(content, "profileRef") {
		t.Fatalf("private data appeared in export: %s", content)
	}
	if !strings.Contains(content, `"instanceId":"instance-1"`) || !strings.Contains(content, `"resource":"payload/body.png"`) {
		t.Fatalf("expected sanitized event: %s", content)
	}
	for _, expected := range []string{`"resourceType":"image"`, `"resourceScheme":"character"`, `"runtimeHash":"` + fingerprint + `"`, `"reference":"missingFunction"`, `"fileHash":"` + fingerprint + `"`, `"buildId":"` + buildID + `"`} {
		if !strings.Contains(content, expected) {
			t.Fatalf("expected %s in export: %s", expected, content)
		}
	}
	if strings.Count(content, `"code":"host.started"`) != 1 {
		t.Fatalf("expected one matching host session: %s", content)
	}
}

func TestDiagnosticResourceDetailsRejectUnsafeValues(t *testing.T) {
	for _, resource := range []string{"payload/../private.png", "dist/renderer/../../private.png", "dist/renderer/a.png?token=private", "C:/private.png"} {
		if _, ok := safeDetails(map[string]any{"resource": resource})["resource"]; ok {
			t.Fatalf("unsafe resource was retained: %q", resource)
		}
	}
	clean := safeDetails(map[string]any{"resource": "dist/renderer/platform/app.js", "resourceType": "script", "resourceScheme": "file", "runtimeHash": "private-value", "sourceEpochMs": int64(1700000000000)})
	if clean["resource"] != "dist/renderer/platform/app.js" || clean["resourceType"] != "script" || clean["resourceScheme"] != "file" || clean["runtimeHash"] != nil || clean["sourceEpochMs"] != int64(1700000000000) {
		t.Fatalf("unexpected diagnostic details: %#v", clean)
	}
	resource := "payload/" + strings.Repeat("角色", 50) + ".png"
	if safeDetails(map[string]any{"resource": resource})["resource"] != resource {
		t.Fatal("expected the same Unicode resource length limit as the runtime")
	}
}
