package diagnostics

import (
	"errors"
	"os"
	"sort"
	"time"
)

type oldSource struct {
	exportSource
	bytes int64
	mtime time.Time
	pid   int
}

func pruneHost(root, currentRun string) error {
	rows, err := sources(root, true)
	if err != nil {
		return err
	}
	var total int64
	var candidates []oldSource
	for _, row := range rows {
		item := oldSource{exportSource: row}
		for _, file := range row.files {
			stat, err := os.Lstat(file)
			if err != nil || !stat.Mode().IsRegular() {
				continue
			}
			item.bytes += stat.Size()
			if stat.ModTime().After(item.mtime) {
				item.mtime = stat.ModTime()
			}
		}
		total += item.bytes
		if row.runID == currentRun || len(row.files) == 0 {
			continue
		}
		valid := false
		_, err := readRows(row.files[0], func(record map[string]any) {
			if valid || stringField(record, "format") != "desket-diagnostics" || stringField(record, "runId") != row.runID || stringField(record, "processBootId") != row.bootID || !uuidPattern.MatchString(stringField(record, "eventId")) || stringField(record, "process") != "host" {
				return
			}
			pid, ok := record["processId"].(float64)
			if ok && validNumber(pid) && pid >= 1 && pid <= 2147483647 {
				item.pid, valid = int(pid), true
			}
		})
		if err == nil && valid {
			candidates = append(candidates, item)
		}
	}
	sort.Slice(candidates, func(left, right int) bool { return candidates[left].mtime.Before(candidates[right].mtime) })
	var failure error
	for _, item := range candidates {
		if time.Since(item.mtime) <= 14*24*time.Hour && total <= 10*1024*1024 || processAlive(item.pid) {
			continue
		}
		for _, file := range item.files {
			stat, err := os.Lstat(file)
			if err != nil || !stat.Mode().IsRegular() {
				failure = errors.New("diagnostic retention failed")
				continue
			}
			if err := os.Remove(file); err != nil {
				failure = err
			} else {
				total -= stat.Size()
			}
		}
		_ = os.Remove(item.dir)
	}
	return failure
}
