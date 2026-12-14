package diagnostics

import (
	"archive/zip"
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

var logFilePattern = regexp.MustCompile(`^[0-9]+\.jsonl$`)
var eventPattern = regexp.MustCompile(`^[a-z][a-z0-9.-]{1,119}$`)
var incidentPattern = regexp.MustCompile(`^DSK-[A-Z0-9]{8}$`)
var stackPattern = regexp.MustCompile(`^<APP>/(dist|src)/(runtime|host|desktop|renderer)/[A-Za-z0-9_./-]+\.(cjs|js|cts|ts|tsx):[0-9]+:[0-9]+$`)

type exportSource struct {
	dir    string
	runID  string
	bootID string
	host   bool
	files  []string
}

func sources(root string, host bool) ([]exportSource, error) {
	if root == "" {
		return nil, nil
	}
	info, err := os.Lstat(root)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return nil, errors.New("invalid diagnostic source")
	}
	entries, err := os.ReadDir(root)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var result []exportSource
	for _, entry := range entries {
		name := entry.Name()
		if !entry.IsDir() || entry.Type()&os.ModeSymlink != 0 || len(name) != 73 || name[36] != '-' || !uuidPattern.MatchString(name[:36]) || !uuidPattern.MatchString(name[37:]) {
			continue
		}
		dir := filepath.Join(root, name)
		children, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		source := exportSource{dir: dir, runID: name[:36], bootID: name[37:], host: host}
		for _, child := range children {
			if child.Type().IsRegular() && logFilePattern.MatchString(child.Name()) {
				file := filepath.Join(dir, child.Name())
				info, err := os.Lstat(file)
				if err == nil && info.Mode().IsRegular() && info.Size() <= 16*1024*1024 {
					source.files = append(source.files, file)
				}
			}
		}
		if len(source.files) != 0 {
			result = append(result, source)
		}
	}
	return result, nil
}

func readRows(file string, accept func(map[string]any)) (int, error) {
	input, err := os.Open(file)
	if err != nil {
		return 0, err
	}
	defer input.Close()
	scanner := bufio.NewScanner(io.LimitReader(input, 16*1024*1024+1))
	scanner.Buffer(make([]byte, 4096), 65536)
	invalid := 0
	for scanner.Scan() {
		var row map[string]any
		if json.Unmarshal(scanner.Bytes(), &row) == nil {
			accept(row)
		} else {
			invalid++
		}
	}
	return invalid, scanner.Err()
}

func stringField(row map[string]any, key string) string {
	value, _ := row[key].(string)
	return value
}

func safeExportRow(row map[string]any, runID, bootID string, identities map[string]map[string]string) map[string]any {
	format := stringField(row, "format")
	version, versionOK := row["schemaVersion"].(float64)
	if !versionOK || format == "desket-diagnostics" && version != 2 || format == "pet-platform-diagnostics" && version != 1 || format != "desket-diagnostics" && format != "pet-platform-diagnostics" || stringField(row, "runId") != runID || !uuidPattern.MatchString(stringField(row, "eventId")) || stringField(row, "processBootId") != bootID || !eventPattern.MatchString(stringField(row, "code")) {
		return nil
	}
	if _, err := time.Parse(time.RFC3339Nano, stringField(row, "utcTime")); err != nil {
		return nil
	}
	clean := make(map[string]any)
	for _, key := range []string{"format", "eventId", "utcTime", "runId", "processBootId"} {
		clean[key] = stringField(row, key)
	}
	clean["schemaVersion"] = version
	for _, key := range []string{"sequence", "producerSequence", "receiverSequence", "monotonicMs", "epoch", "redactedFields"} {
		if value, ok := row[key].(float64); ok && validNumber(value) {
			clean[key] = value
		}
	}
	for _, key := range []string{"module", "code", "level", "status", "category", "process"} {
		if value := stringField(row, key); labelPattern.MatchString(value) {
			clean[key] = value
		}
	}
	if format == "pet-platform-diagnostics" {
		switch reason := stringField(row, "reasonCode"); reason {
		case "none", "user-request", "scope-stopped", "validation", "io", "timeout", "exception":
			clean["reasonCode"] = reason
		}
	}
	for _, key := range []string{"traceId", "spanId", "parentSpanId", "worldId", "buildId"} {
		if value := stringField(row, key); uuidPattern.MatchString(value) {
			clean[key] = value
		}
	}
	for _, key := range []string{"instanceId", "profileId"} {
		value := stringField(row, key)
		if uuidPattern.MatchString(value) {
			if identities[key][value] == "" {
				identities[key][value] = fmt.Sprintf("%s-%d", strings.TrimSuffix(key, "Id"), len(identities[key])+1)
			}
			clean[key] = identities[key][value]
		}
	}
	for _, key := range []string{"characterId", "packageId", "pluginId"} {
		if value := stringField(row, key); labelPattern.MatchString(value) {
			clean[key] = value
		}
	}
	if value := stringField(row, "packageVersion"); versionPattern.MatchString(value) {
		clean["packageVersion"] = value
	}
	if value := stringField(row, "incidentId"); incidentPattern.MatchString(value) {
		clean["incidentId"] = value
	}
	if details, ok := row["details"].(map[string]any); ok {
		clean["details"] = safeDetails(details)
	} else {
		clean["details"] = map[string]any{}
	}
	if source, ok := row["error"].(map[string]any); ok {
		failure := map[string]any{}
		for _, key := range []string{"code", "type"} {
			if value := stringField(source, key); labelPattern.MatchString(value) {
				failure[key] = value
			}
		}
		if value := stringField(source, "fileHash"); hashPattern.MatchString(value) {
			failure["fileHash"] = value
		}
		if value := stringField(source, "reference"); stringField(source, "type") == "ReferenceError" && referencePattern.MatchString(value) {
			failure["reference"] = value
		}
		if stack, ok := source["stack"].([]any); ok {
			var frames []string
			for _, frame := range stack {
				if value, ok := frame.(string); ok && stackPattern.MatchString(value) && len(frames) < 20 {
					frames = append(frames, value)
				}
			}
			if len(frames) != 0 {
				failure["stack"] = frames
			}
		}
		if len(failure) != 0 {
			clean["error"] = failure
		}
	}
	return clean
}

func Export(profileRoot, hostRoot, destination, selectedRun, currentRun string) error {
	if !filepath.IsAbs(profileRoot) || !filepath.IsAbs(destination) || selectedRun != "" && !uuidPattern.MatchString(selectedRun) {
		return errors.New("invalid diagnostic export arguments")
	}
	profileSources, err := sources(filepath.Join(profileRoot, "appdata", "Desket", "platform-diagnostics"), false)
	if err != nil {
		return err
	}
	hostSources, err := sources(hostRoot, true)
	if err != nil {
		return err
	}
	output, err := os.OpenFile(destination, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	defer output.Close()
	archive := zip.NewWriter(output)
	events, err := archive.Create("events.jsonl")
	if err != nil {
		return err
	}
	identities := map[string]map[string]string{"instanceId": {}, "profileId": {}}
	profileRef := ProfileRef(profileRoot)
	count, skipped := 0, 0
	var writeErr error
	for _, source := range append(profileSources, hostSources...) {
		if source.runID == currentRun || selectedRun != "" && source.runID != selectedRun {
			continue
		}
		if source.host {
			owned := false
			for _, file := range source.files {
				_, _ = readRows(file, func(row map[string]any) { owned = owned || stringField(row, "profileRef") == profileRef })
			}
			if !owned {
				continue
			}
		}
		for _, file := range source.files {
			invalid, readErr := readRows(file, func(row map[string]any) {
				if writeErr != nil || count >= 100000 {
					return
				}
				clean := safeExportRow(row, source.runID, source.bootID, identities)
				if clean == nil {
					skipped++
					return
				}
				raw, err := json.Marshal(clean)
				if err != nil {
					skipped++
					return
				}
				_, writeErr = events.Write(append(raw, '\n'))
				count++
			})
			skipped += invalid
			if readErr != nil {
				skipped++
			}
			if writeErr != nil {
				return writeErr
			}
		}
	}
	if count >= 100000 {
		skipped++
	}
	for name, value := range map[string]any{
		"summary.txt":      fmt.Sprintf("Desket diagnostics\nEvents: %d\nSkipped or truncated: %d\n", count, skipped),
		"environment.json": map[string]string{"platform": runtime.GOOS, "architecture": runtime.GOARCH},
		"manifest.json":    map[string]any{"format": "desket-diagnostics-export", "version": 1, "createdAt": time.Now().UTC().Format(time.RFC3339), "eventCount": count, "skipped": skipped, "truncated": count >= 100000},
	} {
		writer, err := archive.Create(name)
		if err != nil {
			return err
		}
		if text, ok := value.(string); ok {
			_, err = io.WriteString(writer, text)
		} else {
			err = json.NewEncoder(writer).Encode(value)
		}
		if err != nil {
			return err
		}
	}
	if err := archive.Close(); err != nil {
		return err
	}
	return output.Sync()
}

func validNumber(value float64) bool {
	return !math.IsNaN(value) && !math.IsInf(value, 0) && value >= 0 && value <= 9007199254740991
}
