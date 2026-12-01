//go:build !windows

package desktop

import (
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
)

func processTable() ([]memoryProcess, error) {
	out, err := exec.Command("ps", "-axo", "pid=,ppid=,rss=,comm=").Output()
	if err != nil {
		return nil, err
	}
	var rows []memoryProcess
	for _, line := range strings.Split(string(out), "\n") {
		fields := strings.Fields(line)
		if len(fields) < 4 {
			continue
		}
		pid, pidErr := strconv.Atoi(fields[0])
		parent, parentErr := strconv.Atoi(fields[1])
		rss, rssErr := strconv.ParseUint(fields[2], 10, 64)
		if pidErr == nil && parentErr == nil && rssErr == nil {
			bytes := rss * 1024
			rows = append(rows, memoryProcess{PID: pid, ParentPID: parent, Name: filepath.Base(strings.Join(fields[3:], " ")), WorkingBytes: &bytes})
		}
	}
	return rows, nil
}

func measureProcess(*memoryProcess) {}
